import { test, expect } from "@playwright/test";
import { loginViaStorage, mockAllDashboardApis } from "./helpers";
import { addSlotOnDay, fillStep1AndAdvance } from "./wizard-helpers";

// Wizard stap 2: bij de standaardwaarden stel je de leeftijdsgrenzen in die elk nieuw slot meekrijgt,
// en een slot ziet er in de kalender uit als in de planning (leeftijdsband en tint).

test.describe("Wizard: leeftijd bij de standaardwaarden", () => {
  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
    await page.goto("/dashboard/lessons/new");
    await fillStep1AndAdvance(page);
  });

  test("een nieuw slot krijgt de leeftijdsgrenzen van de standaardwaarden", async ({ page }) => {
    await page.locator("#default-slot-age-min").fill("3");
    await page.locator("#default-slot-age-max").fill("6");
    await addSlotOnDay(page, 1);

    const band = page.getByTestId("slot-age-band").first();
    await expect(band).toContainText("3–6 jaar");
  });

  test("zonder standaardleeftijd staat het slot open voor iedereen", async ({ page }) => {
    await addSlotOnDay(page, 1);
    await expect(page.getByTestId("slot-age-band").first()).toContainText("Iedereen");
  });

  test("een standaard-maximum boven de leeftijdsgrens van de reeks wordt gemeld", async ({ page }) => {
    await page.locator("#default-slot-age-max").fill("150");
    await expect(page.getByRole("alert").filter({ hasText: "hoogstens" })).toBeVisible();
  });
});
