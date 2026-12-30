import { test, expect, type Page } from "@playwright/test";
import type { CampDetailDto, CreateCampRequest, PublicCampDto, UpdateCampRequest } from "@/lib/api/camps";
import type { PublicLessonSeriesDto } from "@/lib/api/enrollments";
import type { CreateLessonSeriesWizardRequest, UpdateLessonSeriesRequest } from "@/lib/api/lessonSeries";
import { API_URL, loginViaStorage, mockAllDashboardApis, mockApi, TEST_CLUBS, TEST_PUBLIC_SERIES, TEST_SERIES } from "./helpers";
import { addSlotOnDay, fillStep1AndAdvance } from "./wizard-helpers";

// Per lessenreeks en per kamp kiest de club of de publieke pagina het aantal deelnemers toont. Verborgen = geen aantal,
// geen maximum en geen vrije plekken; enkel "Volzet" als er geen plaats meer is. Het beheer ziet het aantal altijd.
// Met PR_SHOTS=1 worden de schermen ook bewaard in pr-screenshots/aantal-verbergen/.

const CAMP_ID = "77777777-7777-7777-7777-777777777777";
const SERIES = TEST_SERIES[0];
/** Alles waaruit een bezoeker het aantal zou kunnen halen. */
const ANY_COUNT = /ingeschreven|plek(ken)? vrij/i;

async function shot(page: Page, name: string) {
  if (process.env.PR_SHOTS) await page.screenshot({ path: `../pr-screenshots/aantal-verbergen/${name}.png` });
}

/** Vangnet eerst (latere mocks winnen): een niet-gemockte call zou een 401 geven en naar /login sturen. */
const catchAll = (page: Page) => page.route(`${API_URL}/**`, (route) => route.fulfill({ json: [] }));

const VISIBLE = { count: 9, max: 12, isFull: false };
const HIDDEN = { count: null, max: null, isFull: false };
const HIDDEN_FULL = { count: null, max: null, isFull: true };
type Occupancy = { count: number | null; max: number | null; isFull: boolean };

async function openPublicSeries(page: Page, { count, max, isFull }: Occupancy) {
  const series: PublicLessonSeriesDto = { ...TEST_PUBLIC_SERIES, enrollmentCount: count, maxRegistrations: max, isFull };
  await catchAll(page);
  await mockApi(page, "GET", `/public/lessonseries/${series.id}/form`, null);
  await page.route(`${API_URL}/public/lessonseries/${series.id}`, (route) => route.fulfill({ json: series }));
  await page.goto(`/enroll/${series.id}`);
  await expect(page.getByRole("heading", { name: series.name })).toBeVisible();
}

async function openPublicCamp(page: Page, { count, max, isFull }: Occupancy) {
  const camp: PublicCampDto = {
    id: CAMP_ID, name: "Zomerkamp", description: "Een week tennis en spel.", level: 1, price: 120,
    startDate: "2099-07-01", endDate: "2099-07-05", registrationDeadline: "2099-06-20T00:00:00Z",
    tennisClubName: "TC De Aces", maxParticipants: max, participantCount: count, isFull,
    days: [], prices: [], isCancelled: false,
  };
  await catchAll(page);
  await mockApi(page, "GET", `/public/camps/${CAMP_ID}/form`, null);
  await page.route(`${API_URL}/public/camps/${CAMP_ID}`, (route) => route.fulfill({ json: camp }));
  await page.goto(`/camp/${CAMP_ID}`);
  await expect(page.getByRole("heading", { name: camp.name })).toBeVisible();
}

for (const { what, open, file } of [
  { what: "lessenreeks", open: openPublicSeries, file: "lessen" },
  { what: "kamp", open: openPublicCamp, file: "kamp" },
]) {
  test.describe(`Publieke pagina van een ${what}`, () => {
    test("zichtbaar: aantal, maximum en vrije plekken", async ({ page }) => {
      await open(page, VISIBLE);
      await expect(page.getByText("9 van 12 ingeschreven")).toBeVisible();
      await expect(page.getByText("Nog 3 plekken vrij")).toBeVisible();
      await shot(page, `${file}-zichtbaar`);
    });

    test("verborgen: niets over de bezetting", async ({ page }) => {
      await open(page, HIDDEN);
      await expect(page.getByText(ANY_COUNT)).toHaveCount(0);
      await expect(page.getByText("Volzet")).toHaveCount(0);
      await shot(page, `${file}-verborgen`);
    });

    test("verborgen en vol: enkel Volzet", async ({ page }) => {
      await open(page, HIDDEN_FULL);
      await expect(page.getByText("Volzet", { exact: true })).toBeVisible();
      await expect(page.getByText(ANY_COUNT)).toHaveCount(0);
      await shot(page, `${file}-volzet`);
    });
  });
}

const showSeriesCount = (page: Page) =>
  page.getByRole("checkbox", { name: "Toon het aantal inschrijvingen op de inschrijfpagina" });
const showCampCount = (page: Page) =>
  page.getByRole("checkbox", { name: "Toon het aantal deelnemers op de inschrijfpagina" });

test.describe("Instelling bij een lessenreeks", () => {
  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await catchAll(page);
    await mockAllDashboardApis(page);
  });

  test("bewerken: uitzetten wordt opgeslagen en het maximum blijft staan", async ({ page }) => {
    await mockApi(page, "GET", `/lessonseries/${SERIES.id}/form`, null);
    let saved: UpdateLessonSeriesRequest | undefined;
    await page.route(`${API_URL}/lessonseries/${SERIES.id}`, (route) => {
      if (route.request().method() === "PUT") saved = route.request().postDataJSON() as UpdateLessonSeriesRequest;
      return route.fulfill({ json: SERIES });
    });
    await page.goto(`/dashboard/lessons/${SERIES.id}`);
    await page.getByRole("button", { name: "Bewerken" }).first().click();

    await expect(showSeriesCount(page)).toBeChecked();
    await showSeriesCount(page).uncheck();
    await showSeriesCount(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot(page, "instelling-lessenreeks");
    await page.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved).toBeDefined();
    // Zonder maximum zou de reeks nooit "Volzet" worden.
    expect(saved).toMatchObject({ showEnrollmentCount: false, maxRegistrations: SERIES.maxRegistrations });
  });

  test("aanmaken: staat standaard aan en de keuze gaat mee", async ({ page }) => {
    let created: CreateLessonSeriesWizardRequest | undefined;
    await page.route(`${API_URL}/lessonseries`, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      created = route.request().postDataJSON() as CreateLessonSeriesWizardRequest;
      return route.fulfill({ status: 201, json: SERIES.id });
    });
    await page.goto("/dashboard/lessons/new");
    await expect(showSeriesCount(page)).toBeChecked();
    await showSeriesCount(page).uncheck();
    await fillStep1AndAdvance(page);
    await addSlotOnDay(page, 1);
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByRole("button", { name: "Lesreeks aanmaken" }).click();

    await expect.poll(() => created).toBeDefined();
    expect(created).toMatchObject({ showEnrollmentCount: false });
  });
});

test.describe("Instelling bij een kamp", () => {
  const camp: CampDetailDto = {
    id: CAMP_ID, name: "Zomerkamp", description: null, tennisClubId: TEST_CLUBS[0].id,
    tennisClubName: "TC De Aces", level: null, price: 120, startDate: "2099-07-01", endDate: "2099-07-05",
    registrationDeadline: "2099-06-20T00:00:00Z", maxParticipants: 12, participantCount: 9, isActive: true,
    days: [], prices: [], isCancelled: false, cancellationReason: null,
    acceptOnlinePayment: false, acceptManualPayment: true, showParticipantCount: true,
  };

  async function arrange(page: Page, detail: CampDetailDto) {
    await loginViaStorage(page);
    await catchAll(page);
    await mockAllDashboardApis(page);
    await mockApi(page, "GET", `/camps/${CAMP_ID}/form`, null);
    const saved: { body?: UpdateCampRequest } = {};
    await page.route(`${API_URL}/camps/${CAMP_ID}`, (route) => {
      if (route.request().method() !== "PUT") return route.fulfill({ json: detail });
      saved.body = route.request().postDataJSON() as UpdateCampRequest;
      return route.fulfill({ status: 204 });
    });
    return saved;
  }

  test("bewerken: uitzetten wordt opgeslagen", async ({ page }) => {
    const saved = await arrange(page, camp);
    await page.goto(`/dashboard/camps/${CAMP_ID}`);
    await page.getByRole("button", { name: "Bewerken" }).first().click();

    await expect(showCampCount(page)).toBeChecked();
    await showCampCount(page).uncheck();
    await showCampCount(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot(page, "instelling-kamp");
    await page.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved.body).toBeDefined();
    expect(saved.body).toMatchObject({ showParticipantCount: false, maxParticipants: 12 });
  });

  test("verborgen: het beheer toont het aantal wel, en de prijsopties-kaart laat de keuze staan", async ({ page }) => {
    const saved = await arrange(page, { ...camp, showParticipantCount: false });
    await page.goto(`/dashboard/camps/${CAMP_ID}`);
    await expect(page.getByText("9 / 12 deelnemers").first()).toBeVisible();

    await page.getByRole("button", { name: "Prijsoptie toevoegen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("Bv. Leden").fill("Leden");
    await dialog.locator('input[type="number"]').fill("99");
    await dialog.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved.body).toBeDefined();
    expect(saved.body).toMatchObject({ showParticipantCount: false });
  });

  test("aanmaken: staat standaard aan en de keuze gaat mee", async ({ page }) => {
    await arrange(page, camp);
    let created: CreateCampRequest | undefined;
    await page.route(`${API_URL}/camps`, (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      created = route.request().postDataJSON() as CreateCampRequest;
      return route.fulfill({ status: 201, json: CAMP_ID });
    });
    await page.goto("/dashboard/camps/new");
    await expect(showCampCount(page)).toBeChecked();
    await showCampCount(page).uncheck();
    await page.locator('input[name="name"]').fill("Herfstkamp");
    await page.getByRole("combobox").first().click();
    await page.getByRole("option", { name: "TC De Aces" }).click();
    // Startdatum, einddatum en deadline: telkens de eerste kiesbare dag, dus alle drie dezelfde.
    for (let i = 0; i < 3; i++) {
      await page.getByRole("button", { name: "Kies een datum" }).first().click();
      await page.locator("[data-radix-popper-content-wrapper]").last().locator("[role=gridcell] button:enabled").first().click();
    }
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByRole("button", { name: "Volgende" }).click();
    await page.getByRole("button", { name: "Kamp aanmaken" }).click();

    await expect.poll(() => created).toBeDefined();
    expect(created).toMatchObject({ showParticipantCount: false });
  });
});
