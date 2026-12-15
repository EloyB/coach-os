import { test, expect } from "@playwright/test";
import type { EnrollmentFormDto } from "@/lib/api/enrollments";
import { loginViaStorage, mockAllDashboardApis, mockApi, TEST_SERIES } from "./helpers";

// Het venster "Manueel toevoegen" moet scrollen als er veel vragen in staan, met de knoppen altijd in beeld.
// Zonder scrollgebied viel de rest van het formulier (en de knop Inschrijven) buiten het scherm.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const VIEWPORT_HEIGHT = 620;

const FORM: EnrollmentFormDto = {
  id: "bbbbbbbb-0000-0000-0000-0000000000d1",
  lessonSeriesId: SERIES_ID,
  fields: Array.from({ length: 10 }, (_, i) => ({
    id: `aaaaaaaa-0000-0000-0000-${String(i).padStart(12, "0")}`,
    label: `Vraag ${i + 1}`, type: 1, isRequired: i === 0, scope: 0, order: i, options: null,
  })),
};

test("manueel toevoegen: veel vragen scrollen binnen het venster en de knop blijft zichtbaar", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: VIEWPORT_HEIGHT });
  await loginViaStorage(page);
  await page.route("http://localhost:5142/api/**", (route) => route.fulfill({ json: [] }));
  await mockAllDashboardApis(page);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/prices`, []);
  await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}/form`, FORM);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/enrollments`, []);

  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByRole("button", { name: "Manueel toevoegen" }).first().click();

  const dialog = page.getByRole("dialog");
  const lastQuestion = dialog.getByText("Vraag 10");
  await expect(lastQuestion).toBeAttached();

  // Het venster past in het scherm en de knop onderaan is bereikbaar.
  const box = await dialog.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(VIEWPORT_HEIGHT);
  const submit = dialog.getByRole("button", { name: "Inschrijven" });
  await expect(submit).toBeInViewport();

  // De laatste vraag is te bereiken door in het venster te scrollen.
  await lastQuestion.scrollIntoViewIfNeeded();
  await expect(lastQuestion).toBeInViewport();
  await expect(submit).toBeInViewport();
});
