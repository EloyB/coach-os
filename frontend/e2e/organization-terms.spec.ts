import { test, expect, type Page } from "@playwright/test";
import type { PublicCampDto, SubmitCampEnrollmentRequest } from "@/lib/api/camps";
import type { SubmitEnrollmentRequest } from "@/lib/api/enrollments";
import type { OrganizationTermsDto, PublicTermsDto, SaveOrganizationTermsRequest } from "@/lib/api/organizationTerms";
import { API_URL, TEST_PUBLIC_SERIES, answerNotTogether, loginViaStorage, mockAllDashboardApis, mockApi } from "./helpers";

// Eigen algemene voorwaarden van de club: instellen en verplicht aanvaarden bij inschrijven (#419).

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const CAMP_ID = "77777777-7777-7777-7777-777777777777";

const TEXT_TERMS: PublicTermsDto = {
  versionId: "cccccccc-0000-0000-0000-000000000001",
  organizationName: "TC De Aces",
  type: "text",
  url: null,
  content: '<p>Annuleren kan tot 7 dagen op voorhand.</p><img src="x" onerror="window.__xss = true">',
};

const LINK_TERMS: PublicTermsDto = {
  versionId: "cccccccc-0000-0000-0000-000000000002",
  organizationName: "TC De Aces",
  type: "link",
  url: "https://deaces.be/voorwaarden",
  content: null,
};

const checkbox = (page: Page) => page.getByRole("checkbox", { name: /Ik ga akkoord met de algemene voorwaarden/ });
const submit = (page: Page) => page.getByRole("button", { name: "Inschrijven", exact: true });
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

test.describe("Voorwaarden bij een lessenreeks", () => {
  async function arrange(page: Page, status = 200) {
    const state: { terms: PublicTermsDto; body?: SubmitEnrollmentRequest } = { terms: TEXT_TERMS };
    await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}`, (route) =>
      route.fulfill(json({ ...TEST_PUBLIC_SERIES, terms: state.terms })));
    await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}/form`, null);
    await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}/timeslots`, (route) => route.fulfill(json([])));
    await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}/enroll`, (route) => {
      state.body = route.request().postDataJSON() as SubmitEnrollmentRequest;
      return route.fulfill(json(status === 200 ? "enrollment-id" : ["De voorwaarden zijn gewijzigd."], status));
    });

    await page.goto(`/enroll/${SERIES_ID}`);
    const inputs = page.locator('input[type="text"]');
    await inputs.nth(0).fill("Els");
    await inputs.nth(1).fill("Peeters");
    await page.locator('input[type="email"]').fill("els@example.com");
    await page.locator('input[type="tel"]').fill("0470 12 34 56");
    await page.getByLabel(/geboortedatum/i).first().fill("1985-01-01");
    await answerNotTogether(page);
    return state;
  }

  test("zonder akkoord wordt niets verstuurd; met akkoord gaat de versie mee", async ({ page }) => {
    const state = await arrange(page);

    await submit(page).click();
    await expect(page.getByText("Ga akkoord met de algemene voorwaarden om je in te schrijven.")).toBeVisible();
    expect(state.body).toBeUndefined();

    await checkbox(page).check();
    await submit(page).click();
    await expect.poll(() => state.body?.acceptedTermsVersionId).toBe(TEXT_TERMS.versionId);
  });

  test("de tekst is leesbaar in een venster, zonder onveilige HTML", async ({ page }) => {
    await arrange(page);

    await page.getByRole("button", { name: "algemene voorwaarden" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Annuleren kan tot 7 dagen op voorhand.")).toBeVisible();
    await expect(dialog.locator("img[onerror]")).toHaveCount(0);
    expect(await page.evaluate(() => "__xss" in window)).toBe(false);
  });

  test("bij een groep zegt de tekst dat de leider voor iedereen aanvaardt", async ({ page }) => {
    await arrange(page);
    await page.getByRole("button", { name: "Nog iemand inschrijven" }).click();

    await expect(page.getByText("Ik doe dit ook namens alle groepsleden.")).toBeVisible();
  });

  test("gewijzigde voorwaarden zetten het vinkje weer uit", async ({ page }) => {
    const state = await arrange(page, 409);
    await checkbox(page).check();
    state.terms = LINK_TERMS;

    await submit(page).click();

    await expect(page.getByRole("link", { name: "algemene voorwaarden" })).toHaveAttribute("href", LINK_TERMS.url!);
    await expect(checkbox(page)).not.toBeChecked();
  });
});

test.describe("Voorwaarden bij een kamp", () => {
  test("link opent apart en het akkoord is verplicht", async ({ page }) => {
    const camp: PublicCampDto = {
      id: CAMP_ID, name: "Zomerkamp", description: null, level: null, dayPrice: 40, halfDayPrice: 25, allowHalfDays: true,
      startDate: "2099-07-01", endDate: "2099-07-05", registrationDeadline: "2099-06-20T00:00:00Z",
      tennisClubName: "TC De Aces", maxParticipants: null, participantCount: 0, isCancelled: false,
      days: [{ id: "dddddddd-0000-0000-0000-000000000001", date: "2099-07-01", morningStart: "09:00", morningEnd: "12:00", afternoonStart: "13:00", afternoonEnd: "16:00", morningFull: false, afternoonFull: false }],
      terms: LINK_TERMS,
    };
    await mockApi(page, "GET", `/public/camps/${CAMP_ID}`, camp);
    await mockApi(page, "GET", `/public/camps/${CAMP_ID}/form`, null);
    const submitted: { body?: SubmitCampEnrollmentRequest } = {};
    await page.route(`${API_URL}/public/camps/${CAMP_ID}/enroll`, (route) => {
      submitted.body = route.request().postDataJSON() as SubmitCampEnrollmentRequest;
      return route.fulfill(json({ campEnrollmentId: "99999999-9999-9999-9999-999999999999", requiresPayment: false }));
    });

    await page.goto(`/camp/${CAMP_ID}`);
    const link = page.getByRole("link", { name: "algemene voorwaarden" });
    await expect(link).toHaveAttribute("target", "_blank");
    for (const [label, value] of [["Voornaam", "Lotte"], ["Achternaam", "Peeters"], ["E-mailadres", "lotte@example.be"], ["Telefoonnummer", "0471234567"]]) {
      await page.locator("div").filter({ has: page.locator(`> label:text-is("${label} *")`) }).locator("> input").first().fill(value);
    }
    await page.getByLabel(/geboortedatum/i).first().fill("2015-03-14");
    await page.getByLabel("Ik kom heel het kamp").check();

    await submit(page).click();
    await expect(page.getByText("Ga akkoord met de algemene voorwaarden om je in te schrijven.")).toBeVisible();
    expect(submitted.body).toBeUndefined();

    await checkbox(page).check();
    await submit(page).click();
    await expect.poll(() => submitted.body?.acceptedTermsVersionId).toBe(LINK_TERMS.versionId);
  });
});

test.describe("Voorwaarden instellen", () => {
  const empty: OrganizationTermsDto = { organizationName: "TC De Aces", activeVersionId: null, versions: [] };

  async function arrange(page: Page) {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    const saved: { body?: SaveOrganizationTermsRequest } = {};
    await page.route(`${API_URL}/organization/terms`, (route) => {
      if (route.request().method() !== "PUT") return route.fulfill(json(empty));
      saved.body = route.request().postDataJSON() as SaveOrganizationTermsRequest;
      return route.fulfill(json(empty));
    });
    await page.goto("/dashboard/settings");
    return saved;
  }

  test("bewaart een link en meldt dat de inhoud niet wordt vastgelegd", async ({ page }) => {
    const saved = await arrange(page);
    await expect(page.getByText("De inhoud van een externe pagina kunnen we niet vastleggen.")).toBeVisible();

    await page.getByLabel("Link naar de voorwaarden").fill("https://deaces.be/voorwaarden");
    await page.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved.body).toEqual({ type: "link", url: "https://deaces.be/voorwaarden" });
  });

  test("een e-mailadres als link wordt een mailto-link", async ({ page }) => {
    const saved = await arrange(page);

    await page.getByLabel("Tekst in CoachOS").check();
    await page.getByRole("textbox", { name: "Tekst van de voorwaarden" }).click();
    await page.getByRole("button", { name: "Link", exact: true }).click();
    await page.getByLabel("Adres van de link").fill("info@club.be");
    await page.getByRole("button", { name: "Toepassen" }).click();
    await page.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved.body?.content).toContain('href="mailto:info@club.be"');
  });

  test("toont de versiedatum in Belgische tijd", async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    const terms: OrganizationTermsDto = {
      ...empty,
      versions: [{ id: "v1", version: 1, type: "text", url: null, content: "<p>x</p>", createdAt: "2026-12-03T23:30:00Z" }],
    };
    await page.route(`${API_URL}/organization/terms`, (route) => route.fulfill(json(terms)));
    await page.goto("/dashboard/settings");

    await expect(page.getByText("Versie 1 · 04/12/2026")).toBeVisible();
  });

  test("bewaart opgemaakte tekst uit de editor", async ({ page }) => {
    const saved = await arrange(page);

    await page.getByLabel("Tekst in CoachOS").check();
    await page.getByRole("textbox", { name: "Tekst van de voorwaarden" }).click();
    await page.getByRole("button", { name: "Vet" }).click();
    await page.keyboard.type("Reglement");
    await page.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved.body).toEqual({ type: "text", content: "<p><strong>Reglement</strong></p>" });
  });
});
