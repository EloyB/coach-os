import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import {
  apiLogin,
  authHeaders,
  firstSeries,
  gotoPublic,
  API_URL,
  RUN_ID,
  SEED_ADMIN,
} from "./live-helpers";

/**
 * Antwoorden op spelersmails komen bij de club aan: inschrijven op een geseede reeks en de mail
 * in Mailpit nakijken. Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot.
 */
const SHOTS = path.join(__dirname, "../../../pr-screenshots/reply-to");
const MAILPIT = "http://localhost:3001";
const CONTACT = `Antwoord gewoon op deze mail, dan komt je bericht bij je club (${SEED_ADMIN.email})`;

async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

/** Opent de eerste mail die aan de zoekopdracht voldoet en controleert Reply-To en tekst. */
async function openMail(page: Page, query: string): Promise<void> {
  let id = "";
  await expect
    .poll(async () => {
      const found = await page.request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(query)}`);
      id = ((await found.json()) as { messages: { ID: string }[] }).messages[0]?.ID ?? "";
      return id;
    }, { timeout: 30_000 })
    .not.toBe("");

  const mail = (await (await page.request.get(`${MAILPIT}/api/v1/message/${id}`)).json()) as {
    ReplyTo: { Address: string }[];
    Text: string;
  };
  expect(mail.ReplyTo.map((a) => a.Address)).toEqual([SEED_ADMIN.email]);
  expect(mail.Text.replace(/\s+/g, " ")).toContain(CONTACT);
  expect(mail.Text).not.toContain("info@coach-os.be");

  await page.goto(`${MAILPIT}/view/${id}`);
  await expect(page.frameLocator("iframe").getByText("Antwoord gewoon op deze mail")).toBeVisible();
}

test("inschrijfmails van een reeks en een kamp kunnen beantwoord worden aan de club", async ({ page, request }) => {
  const auth = await apiLogin(request);
  const list = await request.get(`${API_URL}/lessonseries`, { headers: authHeaders(auth) });
  const series =
    ((await list.json()) as { id: string; name: string }[]).find((s) => s.name.startsWith("Zomerlessen")) ??
    (await firstSeries(request, auth));
  const email = `noor.peeters.${RUN_ID}@example.com`;

  await page.setViewportSize({ width: 1000, height: 900 });
  await gotoPublic(page, `/enroll/${series.id}`);
  const textInputs = page.locator('input[type="text"]');
  await textInputs.nth(0).fill("Noor");
  await textInputs.nth(1).fill("Peeters");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="tel"]').fill("0470 00 00 00");
  await page.getByLabel("Geboortedatum").fill("1988-09-09");
  await page.getByRole("radio", { name: /^Voorkeur/ }).first().check({ force: true });
  await shot(page, "1-inschrijven");
  await page.getByRole("button", { name: "Inschrijven", exact: true }).click();
  await expect(page.getByText("Ingeschreven!")).toBeVisible();
  await shot(page, "2-ingeschreven");

  await openMail(page, `to:${email}`);
  await shot(page, "3-mail-reeks");

  // De seed schrijft al in op een gratis kamp; dat was het voorbeeld uit de melding.
  await openMail(page, 'subject:"Gratis Padel Proefkamp"');
  await shot(page, "4-mail-kamp");
});
