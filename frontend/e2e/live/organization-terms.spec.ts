import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import { completeToLastStep } from "../helpers";
import type { CampEnrollmentDto } from "@/lib/api/camps";
import {
  API_URL,
  RUN_ID,
  SEED_SECOND_ORG_ADMIN,
  apiLogin,
  authHeaders,
  createTestSeries,
  futureDate,
  gotoPublic,
  loginUi,
  publicRequest,
  type LoginResult,
} from "./live-helpers";

/**
 * Eigen algemene voorwaarden (#419), de hele weg tegen de echte backend.
 *
 * Bewust op de TWEEDE organisatie: actieve voorwaarden maken het akkoord verplicht, en dat zou
 * de andere live specs (die parallel op de eerste organisatie inschrijven) laten falen.
 *
 * Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot voor de pull request.
 */
test.describe.configure({ mode: "serial" });

const SHOTS = path.join(__dirname, "../../../pr-screenshots/algemene-voorwaarden");

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await target.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

let auth: LoginResult;
let seriesId: string;

const checkbox = (page: Page) => page.getByRole("checkbox", { name: /Ik ga akkoord met de algemene voorwaarden/ });
const submit = (page: Page) => page.getByRole("button", { name: "Inschrijven" });
/** Het blok onder het formulier: inschrijfknop, vinkje en de melding van CoachOS. */
const footer = (page: Page) => submit(page).locator("..");

async function saveTerms(request: APIRequestContext, data: { type: string; url?: string; content?: string }) {
  const response = await request.put(`${API_URL}/organization/terms`, { headers: authHeaders(auth), data });
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function fillPerson(page: Page, firstName: string, email: string) {
  const textInputs = page.locator('input[type="text"]');
  await textInputs.nth(0).fill(firstName);
  await textInputs.nth(1).fill("Peeters");
  await page.locator('input[type="email"]').first().fill(email);
  await page.locator('input[type="tel"]').first().fill("0470 12 34 56");
  await page.locator("#dateOfBirth").fill("1988-09-09");
}

async function firstClubId(request: APIRequestContext): Promise<string> {
  const headers = authHeaders(auth);
  const clubs = (await (await request.get(`${API_URL}/tennisclubs`, { headers })).json()) as { id: string }[];
  if (clubs.length > 0) return clubs[0].id;
  const created = await request.post(`${API_URL}/tennisclubs`, {
    headers,
    data: { name: "Padel Brugge Centrum", address: "Sportlaan 1, Brugge" },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()) as string;
}

test.beforeAll(async ({ request }) => {
  auth = await apiLogin(request, SEED_SECOND_ORG_ADMIN);
  await request.delete(`${API_URL}/organization/terms`, { headers: authHeaders(auth) });
  await firstClubId(request);
  seriesId = (await createTestSeries(request, auth, "Padel voor beginners")).id;
});

test.afterAll(async ({ request }) => {
  await request.delete(`${API_URL}/organization/terms`, { headers: authHeaders(auth) });
});

test("de beheerder stelt een tekst in", async ({ page }) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });
  await loginUi(page, auth);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto("/dashboard/settings");
  const section = page.locator("div.mb-6").filter({ has: page.getByRole("heading", { name: "Algemene voorwaarden" }) });

  await section.getByLabel("Tekst in CoachOS").check();
  const editor = section.getByRole("textbox", { name: "Tekst van de voorwaarden" });
  await editor.click();
  await section.getByRole("button", { name: "Vet" }).click();
  await page.keyboard.type("Annuleren");
  await section.getByRole("button", { name: "Vet" }).click();
  await page.keyboard.press("Enter");
  await section.getByRole("button", { name: "Genummerde lijst" }).click();
  await page.keyboard.type("Kosteloos tot 7 dagen voor de eerste les.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Daarna is het lesgeld verschuldigd.");
  await section.getByRole("button", { name: "Opslaan", exact: true }).click();

  await expect(section.getByText(/Versie \d+ geldt voor nieuwe inschrijvingen/)).toBeVisible();
  await expect(page.getByText("Algemene voorwaarden opgeslagen")).toBeHidden({ timeout: 15_000 });
  await shot(section, "1-instellingen");
  expect(browserErrors).toEqual([]);
});

test("de speler moet akkoord gaan, leest de voorwaarden en schrijft in", async ({ page, request }) => {
  await gotoPublic(page, `/enroll/${seriesId}`);
  await fillPerson(page, "Lotte", `lotte-${RUN_ID}@example.com`);
  // De verzendknop en het vinkje staan op de laatste stap van de wizard.
  await completeToLastStep(page);

  await submit(page).click();
  await expect(page.getByText("Ga akkoord met de algemene voorwaarden om je in te schrijven.")).toBeVisible();
  await shot(footer(page), "2-vinkje-verplicht");

  await page.getByRole("button", { name: "algemene voorwaarden" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Daarna is het lesgeld verschuldigd.")).toBeVisible();
  await shot(dialog, "3-leesvenster");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // De beheerder wijzigt de tekst terwijl het formulier openstaat.
  await checkbox(page).check();
  await saveTerms(request, { type: "text", content: "<p>Annuleren kan kosteloos tot 14 dagen vooraf.</p>" });
  await submit(page).click();
  await expect(page.getByText(/De algemene voorwaarden zijn intussen gewijzigd/)).toBeVisible();
  await expect(checkbox(page)).not.toBeChecked();
  await shot(page, "4-gewijzigd-tijdens-invullen");
  // Foutmeldingen blijven staan tot ze gesloten worden.
  await page.getByRole("button", { name: "Close toast" }).click();

  await checkbox(page).check();
  await submit(page).click();
  await expect(page.getByText("Ingeschreven!")).toBeVisible();
  await shot(page, "5-ingeschreven");
});

test("de beheerder ziet welke versie aanvaard is", async ({ page }) => {
  await loginUi(page, auth);
  await page.goto(`/dashboard/lessons/${seriesId}`);

  await page.getByRole("button", { name: "Acties voor inschrijving van Lotte Peeters" }).click();
  await page.getByRole("button", { name: "Details bekijken", exact: true }).click();

  const details = page.getByRole("dialog");
  await expect(details.getByText(/Versie \d+ \(tekst\), aanvaard op/)).toBeVisible();
  await shot(details, "6-inschrijving-bij-beheerder");
});

test("een link bij een kamp: de groepsleider aanvaardt voor iedereen", async ({ page, request }) => {
  const url = "https://example.com/algemene-voorwaarden";
  await saveTerms(request, { type: "link", url });
  const camp = await request.post(`${API_URL}/camps`, {
    headers: authHeaders(auth),
    data: {
      name: `Padelkamp ${RUN_ID}`,
      description: null,
      tennisClubId: await firstClubId(request),
      level: 1,
      price: 0,
      startDate: futureDate(30),
      endDate: futureDate(30),
      registrationDeadline: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString(),
      maxParticipants: 20,
      days: [{ date: futureDate(30), startTime: "10:00", endTime: "12:00", trainers: [] }],
    },
  });
  expect(camp.ok(), await camp.text()).toBeTruthy();
  const campId = (await camp.json()) as string;

  // Server dwingt het af, los van het formulier.
  const withoutTerms = await publicRequest(request, "post", `/public/camps/${campId}/enroll`, {
    data: {
      participantName: "Zonder Akkoord",
      participantEmail: `zonder-${RUN_ID}@example.com`,
      participantPhone: "0470 12 34 56",
      dateOfBirth: "1988-09-09",
      responses: [],
    },
  });
  expect(withoutTerms.status()).toBe(400);

  await gotoPublic(page, `/camp/${campId}`);
  await fillPerson(page, "Els", `els-${RUN_ID}@example.com`);
  await page.getByText("Ik schrijf meerdere personen in").click();
  await page.getByRole("button", { name: /Lid toevoegen|Deelnemer toevoegen/ }).click();
  await page.locator('input[type="text"]').nth(2).fill("Noor Peeters");
  await page.locator('input[type="email"]').nth(1).fill(`noor-${RUN_ID}@example.com`);
  await page.locator('input[type="date"]').nth(1).fill("2015-03-04");

  await expect(page.getByRole("link", { name: "algemene voorwaarden" })).toHaveAttribute("href", url);
  await expect(page.getByText("Ik doe dit ook namens alle groepsleden.")).toBeVisible();
  await checkbox(page).check();
  await shot(footer(page), "7-kamp-groep-met-link");
  await submit(page).click();

  // Elke deelnemer van de groep draagt het bewijs.
  await expect
    .poll(async () => {
      const list = await request.get(`${API_URL}/camps/${campId}/enrollments`, { headers: authHeaders(auth) });
      return ((await list.json()) as CampEnrollmentDto[]).map((e) => e.acceptedTerms?.url);
    })
    .toEqual([url, url]);
});
