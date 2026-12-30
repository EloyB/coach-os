import { test, expect, type Page } from "@playwright/test";
import type { AgeGroupDto } from "@/lib/api/ageGroups";
import type { LessonDto, LessonSeriesDto, WeeklyTemplateEntryDto } from "@/lib/api/lessonSeries";
import { API_URL, TEST_SERIES, TEST_TRAINERS, loginViaStorage, mockAllDashboardApis, mockApi } from "./helpers";
import { fillStep1AndAdvance } from "./wizard-helpers";

// Leeftijdsgroepen van de organisatie (Instellingen): een admin legt eigen groepen vast met een naam,
// een leeftijdsbereik en een kleur. Ze bepalen de sjablonen in de wizard en de kleur van een slot.

const KLEUTERS: AgeGroupDto = { name: "Kleuters", minAge: 4, maxAge: 6, color: "violet" };
const VOLWASSENEN: AgeGroupDto = { name: "Volwassenen", minAge: 18, maxAge: null, color: "teal" };

/** Een stateful mock van /organization/age-groups: GET geeft de lijst, PUT vervangt ze. */
async function mockAgeGroups(page: Page, initial: AgeGroupDto[]) {
  const state = { groups: initial, puts: [] as AgeGroupDto[][] };
  await page.route(`${API_URL}/organization/age-groups`, async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { groups: AgeGroupDto[] };
      state.puts.push(body.groups);
      state.groups = [...body.groups].sort((a, b) => (a.minAge ?? -1) - (b.minAge ?? -1));
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ groups: state.groups }) });
  });
  return state;
}

test.describe("Instellingen: leeftijdsgroepen", () => {
  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
  });

  test("zonder eigen groepen staan de standaardgroepen er, en je kunt ze als start nemen", async ({ page }) => {
    const state = await mockAgeGroups(page, []);
    await page.goto("/dashboard/settings");

    const section = page.getByTestId("age-groups-section");
    await expect(section.getByTestId("age-groups-defaults")).toContainText("Je gebruikt nu de standaardgroepen");
    await expect(section).toContainText("Wit · 3–5 jaar");
    await expect(section).toContainText("Blauw · 5–7 jaar");
    await expect(section).toContainText("Rood · 7–9 jaar");
    await expect(section).toContainText("Oranje · 9–10 jaar");
    await expect(section).toContainText("Groen · 10–12 jaar");
    await expect(section).toContainText("Geel · 12+ jaar");

    await section.getByRole("button", { name: "Eigen groepen instellen" }).click();

    await expect(section.getByTestId("age-group-row")).toHaveCount(6);
    expect(state.puts[0]).toEqual([
      { name: "Wit", minAge: 3, maxAge: 5, color: "white" },
      { name: "Blauw", minAge: 5, maxAge: 7, color: "blue" },
      { name: "Rood", minAge: 7, maxAge: 9, color: "red" },
      { name: "Oranje", minAge: 9, maxAge: 10, color: "orange" },
      { name: "Groen", minAge: 10, maxAge: 12, color: "green" },
      { name: "Geel", minAge: 12, maxAge: null, color: "yellow" },
    ]);
  });

  test("een groep toevoegen: je ziet een voorbeeld, fouten blijven staan en dan wordt ze opgeslagen", async ({ page }) => {
    const state = await mockAgeGroups(page, [VOLWASSENEN]);
    await page.goto("/dashboard/settings");

    await page.getByRole("button", { name: "Groep toevoegen" }).click();
    const dialog = page.getByRole("dialog");
    const save = dialog.getByRole("button", { name: "Opslaan" });
    await expect(save).toBeDisabled();

    await dialog.getByLabel("Naam").fill("Kleuters");
    await dialog.getByLabel("Vanaf (jaar)").fill("9");
    await dialog.getByLabel("Tot en met (jaar)").fill("4");
    await expect(dialog.getByRole("alert")).toContainText("Vanaf mag niet hoger zijn dan tot en met.");
    await expect(save).toBeDisabled();

    await dialog.getByLabel("Vanaf (jaar)").fill("4");
    await dialog.getByLabel("Tot en met (jaar)").fill("6");
    await dialog.getByTestId("age-group-color-violet").click();
    const preview = dialog.getByTestId("age-group-preview");
    await expect(preview).toContainText("4–6 jaar");
    await expect(preview.locator("div").first()).toHaveClass(/bg-violet-100/);
    await expect(dialog.getByRole("alert")).toHaveCount(0);

    await save.click();
    await expect(dialog).toBeHidden();
    expect(state.puts[0]).toContainEqual(KLEUTERS);
    const rows = page.getByTestId("age-group-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Kleuters");
    await expect(rows.nth(0)).toContainText("4–6 jaar");
    await expect(rows.nth(1)).toContainText("Volwassenen");
  });

  test("een dubbele naam of dezelfde leeftijden worden geweigerd", async ({ page }) => {
    await mockAgeGroups(page, [KLEUTERS]);
    await page.goto("/dashboard/settings");

    await page.getByRole("button", { name: "Groep toevoegen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Naam").fill(" kleuters ");
    await dialog.getByLabel("Vanaf (jaar)").fill("7");
    await expect(dialog.getByRole("alert")).toContainText("Deze naam bestaat al.");

    await dialog.getByLabel("Naam").fill("Jeugd");
    await dialog.getByLabel("Vanaf (jaar)").fill("4");
    await dialog.getByLabel("Tot en met (jaar)").fill("6");
    await expect(dialog.getByRole("alert")).toContainText("Er bestaat al een groep met deze leeftijden.");
    await expect(dialog.getByRole("button", { name: "Opslaan" })).toBeDisabled();
  });

  test("een groep aanpassen en verwijderen", async ({ page }) => {
    const state = await mockAgeGroups(page, [KLEUTERS, VOLWASSENEN]);
    await page.goto("/dashboard/settings");

    await page.getByRole("button", { name: "Groep Kleuters aanpassen" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Naam")).toHaveValue("Kleuters");
    await dialog.getByLabel("Tot en met (jaar)").fill("7");
    await dialog.getByRole("button", { name: "Opslaan" }).click();
    expect(state.puts[0]).toContainEqual({ ...KLEUTERS, maxAge: 7 });

    await page.getByRole("button", { name: "Groep Volwassenen aanpassen" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Verwijderen" }).click();
    expect(state.puts[1].map((g) => g.name)).toEqual(["Kleuters"]);
    await expect(page.getByTestId("age-group-row")).toHaveCount(1);
  });

  test("standaardgroepen herstellen vraagt bevestiging en wist de eigen lijst", async ({ page }) => {
    const state = await mockAgeGroups(page, [KLEUTERS]);
    await page.goto("/dashboard/settings");

    await page.getByRole("button", { name: "Standaardgroepen herstellen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Ja, herstellen" }).click();

    await expect(page.getByTestId("age-groups-defaults")).toBeVisible();
    expect(state.puts[0]).toEqual([]);
  });
});

// ─── De groepen bepalen de kleur van een slot en de sjablonen in de wizard ───────────────────────

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const entry = (id: string, dayOfWeek: number, extra: Partial<WeeklyTemplateEntryDto> = {}): WeeklyTemplateEntryDto => ({
  id, dayOfWeek, startTime: "17:00", endTime: "18:00", trainerId: TEST_TRAINERS[0].id, courtName: "Baan 1", maxStudents: 8, ...extra,
});
const lesson = (id: string, date: string, entryId: string): LessonDto => ({
  id, lessonSeriesId: SERIES_ID, trainerId: TEST_TRAINERS[0].id, date, startTime: "17:00", endTime: "18:00",
  courtName: "Baan 1", maxStudents: 8, isCancelled: false, weeklyTemplateEntryId: entryId,
});

test.describe("Leeftijdsgroepen in de tegels en de legenda", () => {
  const series: LessonSeriesDto = {
    ...TEST_SERIES[0],
    weeklyTemplate: [
      entry("bbbbbbbb-0000-0000-0000-000000000001", 0, { minAge: 4, maxAge: 6 }), // = Kleuters
      entry("bbbbbbbb-0000-0000-0000-000000000002", 1, { minAge: 18 }), // = Volwassenen
      entry("bbbbbbbb-0000-0000-0000-000000000003", 2, { minAge: 7, maxAge: 12 }), // geen groep
      entry("bbbbbbbb-0000-0000-0000-000000000004", 3), // iedereen
    ],
    lessons: [
      lesson("c1000000-0000-0000-0000-000000000001", "2026-04-06", "bbbbbbbb-0000-0000-0000-000000000001"),
      lesson("c1000000-0000-0000-0000-000000000002", "2026-04-07", "bbbbbbbb-0000-0000-0000-000000000002"),
      lesson("c1000000-0000-0000-0000-000000000003", "2026-04-08", "bbbbbbbb-0000-0000-0000-000000000003"),
      lesson("c1000000-0000-0000-0000-000000000004", "2026-04-09", "bbbbbbbb-0000-0000-0000-000000000004"),
    ],
  };

  test("een slot krijgt de kleur van de groep met dezelfde leeftijden, anders grijs", async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    await mockAgeGroups(page, [KLEUTERS, VOLWASSENEN]);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, series);
    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.goto(`/dashboard/lessons/${SERIES_ID}`);

    const bands = page.locator('[data-testid="slot-age-band"]:visible');
    await expect(bands).toHaveCount(4);
    await expect(bands.nth(0)).toHaveClass(/bg-violet-100/);
    await expect(bands.nth(1)).toHaveClass(/bg-teal-100/);
    await expect(bands.nth(2)).toHaveClass(/bg-gray-100/);
    await expect(bands.nth(3)).toHaveClass(/bg-gray-100/);

    // De legenda gebruikt de namen van de groepen en meldt wat bij geen enkele groep past.
    await expect(page.getByText("Kleuters", { exact: true })).toBeVisible();
    await expect(page.getByText("Volwassenen", { exact: true })).toBeVisible();
    await expect(page.getByText("Andere leeftijd", { exact: true })).toBeVisible();
    await expect(page.getByText("Jeugd", { exact: true })).toHaveCount(0);
  });

  test("zonder eigen groepen blijven de standaardkleuren gelden", async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    const ids = series.weeklyTemplate.map((e) => e.id);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, {
      ...series,
      weeklyTemplate: [
        { ...series.weeklyTemplate[0], minAge: 5, maxAge: 7 },
        { ...series.weeklyTemplate[1], minAge: 12, maxAge: null },
        { ...series.weeklyTemplate[2], minAge: 7, maxAge: 9 },
        series.weeklyTemplate[3],
      ],
      lessons: series.lessons.map((l, i) => ({ ...l, weeklyTemplateEntryId: ids[i] })),
    });
    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.goto(`/dashboard/lessons/${SERIES_ID}`);

    const bands = page.locator('[data-testid="slot-age-band"]:visible');
    await expect(bands).toHaveCount(4);
    await expect(bands.nth(0)).toHaveClass(/bg-blue-100/); // 5–7 = blauw
    await expect(bands.nth(1)).toHaveClass(/bg-yellow-100/); // 12+ = geel
    await expect(bands.nth(2)).toHaveClass(/bg-red-100/); // 7–9 = rood
    await expect(bands.nth(3)).toHaveClass(/bg-gray-100/); // geen grenzen
  });

  test("de wizard biedt de eigen groepen aan als sjabloon, met Iedereen als laatste", async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    await mockAgeGroups(page, [KLEUTERS, VOLWASSENEN]);
    await page.goto("/dashboard/lessons/new");
    await fillStep1AndAdvance(page);

    await expect(page.getByTestId("age-preset-Kleuters")).toContainText("4–6 jaar");
    await expect(page.getByTestId("age-preset-Volwassenen")).toContainText("18+ jaar");
    await expect(page.getByTestId("age-preset-open")).toBeVisible();
    await expect(page.getByTestId("age-preset-white")).toHaveCount(0);

    await page.getByTestId("age-preset-Kleuters").click();
    await expect(page.locator("#default-slot-age-min")).toHaveValue("4");
    await expect(page.locator("#default-slot-age-max")).toHaveValue("6");
    const preview = page.getByTestId("slot-defaults-preview");
    await expect(preview.getByTestId("slot-age-band")).toHaveClass(/bg-violet-100/);
  });
});
