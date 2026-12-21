import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import path from "node:path";
import messages from "../../messages/nl.json";
import { API_URL, RUN_ID, authHeaders, loginUi, type LoginResult } from "./live-helpers";

/**
 * Eerstejaarsactie Match tegen de echte backend (fake-Mollie): afrekenen online en per
 * overschrijving, met de bevestigingsmail in Mailpit. Elke run registreert twee eigen clubs, zodat
 * de geseede clubs geen abonnement krijgen. Met PR_SCREENSHOTS=1 bewaart elke stap een
 * screenshot; met WEBSITE_URL (bv. http://localhost:5318) ook de prijzenpagina.
 */
const SHOTS = path.join(__dirname, "../../../pr-screenshots/match-eerste-jaar");
const MAILPIT = "http://localhost:3001";
const billing = messages.billing;

test.use({ locale: "nl-BE", viewport: { width: 1280, height: 900 } });

// Na de actieperiode (SubscriptionPlanCatalog.FirstYearOfferLastDay) is er niets meer te tonen.
test.skip(Date.now() >= Date.parse("2027-07-01T00:00:00+02:00"), "de eerstejaarsactie is afgelopen");

/** `tall`: het dashboard scrolt in een eigen container, dus een hoger venster i.p.v. fullPage. */
async function shot(page: Page, name: string, tall = false): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  const viewport = page.viewportSize()!;
  if (tall) await page.setViewportSize({ width: viewport.width, height: 1750 });
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
  if (tall) await page.setViewportSize(viewport);
}

/** Nieuwe club in proef, met facturatiegegevens. */
async function newClub(request: APIRequestContext, name: string, slug: string): Promise<LoginResult> {
  const email = `${slug}.${RUN_ID}@example.com`;
  const registered = await request.post(`${API_URL}/auth/register`, {
    data: {
      organizationName: name,
      firstName: "Test",
      lastName: "Beheerder",
      email,
      password: "Demo1234!",
      acceptTerms: true,
      acceptDataProcessingAgreement: true,
    },
  });
  expect(registered.ok(), `registratie: ${registered.status()} ${await registered.text()}`).toBeTruthy();
  const auth = (await registered.json()) as LoginResult;

  const profile = await request.put(`${API_URL}/billing/profile`, {
    headers: authHeaders(auth),
    data: {
      name: `${name} vzw`,
      street: "Voorbeeldstraat 1",
      postalCode: "2000",
      city: "Antwerpen",
      country: "BE",
      invoiceEmail: email,
      vatNumber: null,
    },
  });
  expect(profile.ok(), `facturatiegegevens: ${profile.status()}`).toBeTruthy();
  return auth;
}

/** Opent de abonnementspagina, kiest Match (jaarlijks) en controleert de getoonde bedragen. */
async function chooseMatch(page: Page, auth: LoginResult) {
  await loginUi(page, auth);
  await page.goto("/dashboard/settings/subscription");
  const match = page.getByRole("radio", { name: /Match/ });
  await match.click();
  await expect(match).toContainText(/€\s?800,00\s*eerste jaar/);
  await expect(match).toContainText(/€\s?968,00 incl\. btw/);
  await expect(match).toContainText(/Daarna €\s?890,00 per jaar excl\. btw \(€\s?1\.076,90 incl\. btw\)/);
  return match;
}

async function openStartedMail(page: Page, to: string): Promise<void> {
  let id = "";
  await expect
    .poll(async () => {
      const query = encodeURIComponent(`to:${to} subject:"Match-abonnement is actief"`);
      const found = await page.request.get(`${MAILPIT}/api/v1/search?query=${query}`);
      id = ((await found.json()) as { messages: { ID: string }[] }).messages[0]?.ID ?? "";
      return id;
    }, { timeout: 30_000 })
    .not.toBe("");

  const mail = (await (await page.request.get(`${MAILPIT}/api/v1/message/${id}`)).json()) as { Text: string };
  const text = mail.Text.replace(/\s+/g, " ");
  expect(text).toContain("€ 968,00 (incl. btw)");
  expect(text).toContain("Vanaf de verlenging betaal je € 1.076,90 (incl. btw) per jaar");

  await page.goto(`${MAILPIT}/view/${id}`);
  await expect(page.frameLocator("iframe").getByText(/Vanaf de verlenging/)).toBeVisible();
}

test("een nieuwe club betaalt Match het eerste jaar €800 en daarna €890", async ({ page, request }) => {
  const online = await newClub(request, "TC Voorbeeld Online", "online");
  await chooseMatch(page, online);
  await shot(page, "1-match-kiezen");

  await page.getByRole("button", { name: billing.checkoutMollie, exact: true }).click();
  await page.getByRole("button", { name: billing.fakePaid }).click();
  await expect(page.getByText(/Verlenging: €\s?890,00 excl\. btw · €\s?1\.076,90 incl\. btw/)).toBeVisible();
  await expect(page.getByText(/€\s?968,00/).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "2-online-betaald", true);

  await openStartedMail(page, online.email);
  await shot(page, "3-mail-online");

  const transfer = await newClub(request, "TC Voorbeeld Factuur", "factuur");
  await chooseMatch(page, transfer);
  await page.getByRole("radio", { name: billing.methodBankTransfer }).check();
  await shot(page, "4-overschrijving-kiezen");
  await page.getByRole("button", { name: billing.checkoutBankTransfer, exact: true }).click();
  await expect(page.getByText(/Verlenging: €\s?890,00 excl\. btw/)).toBeVisible();
  await expect(page.getByText(/€\s?968,00/).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "5-factuur-afgesloten", true);

  await openStartedMail(page, transfer.email);
  await shot(page, "6-mail-factuur");
});

test("de prijzenpagina vermeldt de eerstejaarsactie", async ({ page }) => {
  test.skip(!process.env.WEBSITE_URL, "zet WEBSITE_URL om de website mee te controleren");
  await page.goto(`${process.env.WEBSITE_URL}/prijzen`);
  const offer = page.getByText(/Eerste jaar €800, daarna €890 per jaar/);
  await expect(offer).toBeVisible();
  await page.locator("#prijzen").scrollIntoViewIfNeeded();
  await page.locator("#prijzen").evaluate((el) => el.scrollIntoView());
  await shot(page, "7-website-prijzen");
});
