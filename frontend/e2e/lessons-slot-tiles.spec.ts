import { test, expect, type Page } from "@playwright/test";
import type { LessonDto, LessonSeriesDto, WeeklyTemplateEntryDto } from "@/lib/api/lessonSeries";
import { TEST_SERIES, TEST_TRAINERS, loginViaStorage, mockAllDashboardApis, mockApi } from "./helpers";

// Lesmomenten op de detailpagina: dezelfde tegel als in de planning (leeftijdsband, tijd, baan · trainer),
// maar zonder status en zonder ingeplande personen.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const KIDS_ENTRY = "bbbbbbbb-0000-0000-0000-000000000001";
const ADULT_ENTRY = "bbbbbbbb-0000-0000-0000-000000000002";
const OPEN_ENTRY = "bbbbbbbb-0000-0000-0000-000000000003";

const entry = (id: string, dayOfWeek: number, extra: Partial<WeeklyTemplateEntryDto> = {}): WeeklyTemplateEntryDto => ({
  id, dayOfWeek, startTime: "17:00", endTime: "18:00", trainerId: TEST_TRAINERS[0].id, courtName: "Baan 1", maxStudents: 8, ...extra,
});
const lesson = (id: string, date: string, entryId: string, extra: Partial<LessonDto> = {}): LessonDto => ({
  id, lessonSeriesId: SERIES_ID, trainerId: TEST_TRAINERS[0].id, date, startTime: "17:00", endTime: "18:00",
  courtName: "Baan 1", maxStudents: 8, isCancelled: false, weeklyTemplateEntryId: entryId, ...extra,
});

const series: LessonSeriesDto = {
  ...TEST_SERIES[0],
  weeklyTemplate: [
    entry(KIDS_ENTRY, 0, { minAge: 3, maxAge: 6 }),
    entry(ADULT_ENTRY, 1, { minAge: 16 }),
    entry(OPEN_ENTRY, 2),
  ],
  lessons: [
    lesson("c1000000-0000-0000-0000-000000000001", "2026-04-06", KIDS_ENTRY),
    lesson("c1000000-0000-0000-0000-000000000002", "2026-04-07", ADULT_ENTRY),
    lesson("c1000000-0000-0000-0000-000000000003", "2026-04-08", OPEN_ENTRY, { isCancelled: true }),
  ],
};

// Mobiele lijst en desktop-kalender staan allebei in de DOM; enkel de zichtbare telt.
const visibleBands = (page: Page) => page.locator('[data-testid="slot-age-band"]:visible');

test.describe("Lesreeks: lesmomenten", () => {
  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, series);
    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  });

  test("toont per les een tegel met leeftijdsband, zonder status of spelers", async ({ page }) => {
    const bands = visibleBands(page);
    await expect(bands).toHaveCount(3);
    await expect(bands.nth(0)).toContainText("3–6 jaar");
    await expect(bands.nth(1)).toContainText("16+ jaar");
    await expect(bands.nth(2)).toContainText("Iedereen");

    // Geen planning-status en geen spelers op een lesmoment.
    for (const status of ["Concept", "Aangeboden", "Bevestigd", "Leeg"]) {
      await expect(bands.filter({ hasText: status })).toHaveCount(0);
    }
    await expect(page.getByTestId("slot-person")).toHaveCount(0);
    await expect(page.getByText("Nog niemand toegewezen")).toHaveCount(0);
    await expect(page.getByText("max 8").locator("visible=true").first()).toBeVisible();
  });

  test("een geannuleerde les staat als zodanig in de band", async ({ page }) => {
    await expect(visibleBands(page).nth(2)).toContainText("Geannuleerd");
  });

  test("de legenda toont de leeftijdsgroepen maar geen status", async ({ page }) => {
    await expect(page.getByText("Jeugd", { exact: true })).toBeVisible();
    await expect(page.getByText("Volwassenen", { exact: true })).toBeVisible();
    await expect(page.getByText("Aangeboden", { exact: true })).toHaveCount(0);
  });

  test("zonder leeftijdsgrenzen in de reeks toont de pagina geen legenda", async ({ page }) => {
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, {
      ...series,
      weeklyTemplate: series.weeklyTemplate.map((e) => ({ ...e, minAge: null, maxAge: null })),
    });
    await page.reload();
    await expect(visibleBands(page).first()).toContainText("Iedereen");
    await expect(page.getByText("Jeugd", { exact: true })).toHaveCount(0);
  });
});
