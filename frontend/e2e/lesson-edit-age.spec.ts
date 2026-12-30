import { test, expect } from "@playwright/test";
import type { LessonDto, LessonSeriesDto, WeeklyTemplateEntryDto } from "@/lib/api/lessonSeries";
import { API_URL, TEST_SERIES, TEST_TRAINERS, loginViaStorage, mockAllDashboardApis, mockApi } from "./helpers";

// "Lesmoment bewerken": de leeftijd hoort bij het weekslot, dus een admin past die hier aan voor het hele slot.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const ENTRY = "bbbbbbbb-0000-0000-0000-000000000001";
const LESSON = "c1000000-0000-0000-0000-000000000001";

const entry: WeeklyTemplateEntryDto = {
  id: ENTRY, dayOfWeek: 0, startTime: "17:00", endTime: "18:00", trainerId: TEST_TRAINERS[0].id,
  courtName: "Baan 1", maxStudents: 8, minAge: 3, maxAge: 5,
};
const lesson: LessonDto = {
  id: LESSON, lessonSeriesId: SERIES_ID, trainerId: TEST_TRAINERS[0].id, date: "2026-04-06", startTime: "17:00",
  endTime: "18:00", courtName: "Baan 1", maxStudents: 8, isCancelled: false, weeklyTemplateEntryId: ENTRY,
};
const series: LessonSeriesDto = { ...TEST_SERIES[0], weeklyTemplate: [entry], lessons: [lesson] };

test.describe("Lesmoment bewerken: leeftijd van het weekslot", () => {
  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, series);
    await page.setViewportSize({ width: 1500, height: 1000 });
    await page.goto(`/dashboard/lessons/${SERIES_ID}`);
    await page.locator('[data-testid="slot-age-band"]:visible').first().click();
  });

  test("toont de leeftijd van het slot, met de groepen als snelkeuze", async ({ page }) => {
    const dialog = page.getByRole("dialog", { name: "Lesmoment bewerken" });
    await expect(dialog.getByLabel("Vanaf (jaar)")).toHaveValue("3");
    await expect(dialog.getByLabel("Tot en met (jaar)")).toHaveValue("5");
    await expect(dialog.getByTestId("lesson-slot-age-preset-white")).toHaveAttribute("aria-pressed", "true");
  });

  test("een andere leeftijd wordt voor het hele weekslot opgeslagen, zonder scope-vraag", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    await page.route(`${API_URL}/lessonseries/${SERIES_ID}/lessons/${LESSON}`, (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(lesson) });
    });

    const dialog = page.getByRole("dialog", { name: "Lesmoment bewerken" });
    await dialog.getByTestId("lesson-slot-age-preset-blue").click();
    await expect(dialog.getByRole("status")).toContainText("De leeftijd geldt voor het hele weekslot");
    await dialog.getByRole("button", { name: "Opslaan" }).click();

    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({ applyTo: "slot", slotAge: { minAge: 5, maxAge: 7 } });
  });

  test("zonder wijziging van de leeftijd gaat er geen leeftijd mee", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    await page.route(`${API_URL}/lessonseries/${SERIES_ID}/lessons/${LESSON}`, (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(lesson) });
    });

    const dialog = page.getByRole("dialog", { name: "Lesmoment bewerken" });
    await dialog.getByPlaceholder("Baan 1").fill("Baan 2");
    await dialog.getByRole("button", { name: "Opslaan" }).click();
    // De bekende vraag naar de reikwijdte verschijnt nog steeds.
    await page.getByRole("button", { name: "Enkel dit weekslot" }).click();

    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).not.toHaveProperty("slotAge");
    expect(bodies[0]).toMatchObject({ applyTo: "lesson" });
  });

  test("een ongeldige leeftijd blokkeert het opslaan", async ({ page }) => {
    const dialog = page.getByRole("dialog", { name: "Lesmoment bewerken" });
    await dialog.getByLabel("Vanaf (jaar)").fill("9");
    await dialog.getByLabel("Tot en met (jaar)").fill("5");
    await expect(dialog.getByRole("alert")).toContainText("minimumleeftijd");
    await expect(dialog.getByRole("button", { name: "Opslaan" })).toBeDisabled();
  });
});
