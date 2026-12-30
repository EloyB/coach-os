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

  test("een leeftijdssjabloon vult de leeftijd in en het voorbeeld en een nieuw slot volgen", async ({ page }) => {
    const preview = page.getByTestId("slot-defaults-preview");
    await expect(preview.getByTestId("slot-age-band")).toContainText("Iedereen");

    await page.getByTestId("age-preset-yellow").click();
    await expect(page.getByTestId("age-preset-yellow")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#default-slot-age-min")).toHaveValue("12");
    await expect(page.locator("#default-slot-age-max")).toHaveValue("");
    await expect(preview.getByTestId("slot-age-band")).toContainText("12+ jaar");

    await addSlotOnDay(page, 1);
    await expect(page.getByTestId("slot-age-band").filter({ hasText: "12+ jaar" })).toHaveCount(2); // voorbeeld + slot

    // Een ander sjabloon wisselt de leeftijd weer.
    await page.getByTestId("age-preset-white").click();
    await expect(page.locator("#default-slot-age-max")).toHaveValue("5");
    await expect(preview.getByTestId("slot-age-band")).toContainText("3–5 jaar");
  });

  test("eigen leeftijdsgrenzen deselecteren het sjabloon, en baan en max staan in het voorbeeld", async ({ page }) => {
    await page.getByTestId("age-preset-white").click();
    await page.locator("#default-slot-age-max").fill("8");
    for (const preset of ["white", "blue", "red", "orange", "green", "yellow", "open"]) {
      await expect(page.getByTestId(`age-preset-${preset}`)).toHaveAttribute("aria-pressed", "false");
    }

    await page.locator("#default-slot-court").fill("Centercourt");
    const preview = page.getByTestId("slot-defaults-preview");
    await expect(preview).toContainText("3–8 jaar");
    await expect(preview).toContainText("Centercourt");
  });

  test("de zijbalk zegt dat wijzigingen alleen voor nieuwe sloten gelden", async ({ page }) => {
    await expect(page.getByText("Wijzigingen gelden voor sloten die je daarna toevoegt, niet voor bestaande.")).toBeVisible();
  });
});
