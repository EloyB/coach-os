import { expect, type Page } from "@playwright/test";

// ─── Wizard helpers ─────────────────────────────────────────────────────────

/** Select a date in the custom date-picker. */
async function selectDate(
  page: Page,
  pickerIndex: number,
  accessibleName: string
): Promise<void> {
  await page.getByRole("button", { name: "Kies een datum" }).nth(pickerIndex).click();
  const popover = page.locator('[data-radix-popper-content-wrapper]').last();
  await popover.locator("select").nth(0).selectOption("3"); // April
  await popover.locator("select").nth(1).selectOption("2026");
  await popover.getByRole("button", { name: accessibleName }).click();
}

/** Fill step 1 fields and click "Volgende" to advance to step 2 */
export async function fillStep1AndAdvance(page: Page): Promise<void> {
  await page.getByPlaceholder("Voorjaarslessen 2026").fill("Zomerlessen 2026");

  // Price
  await page.locator('input[name="price"]').fill("150");

  // Max registrations
  await page.locator('input[name="maxRegistrations"]').fill("12");

  // Select club
  await page.locator("button").filter({ hasText: "Kies een tennisclub" }).click();
  await page.getByRole("option", { name: "TC De Aces" }).click();

  // Dates
  await selectDate(page, 0, "dinsdag 21 april 2026");
  await selectDate(page, 0, "donderdag 30 april 2026");
  await selectDate(page, 0, "dinsdag 14 april 2026");

  await page.getByRole("button", { name: "Volgende" }).click();
}

/**
 * Click on the calendar grid to add a 1-hour slot on a given day.
 * The calendar uses click-to-add: clicking an empty cell creates a slot
 * with default values at the snapped time position.
 * @param dayIndex 0 = Monday, 1 = Tuesday, ... 6 = Sunday
 */
export async function addSlotOnDay(page: Page, dayIndex: number): Promise<void> {
  // The calendar grid body uses inline gridTemplateColumns: "60px repeat(7, 1fr)"
  // Children: [0] = time axis, [1–7] = day columns (Mon–Sun)
  const gridBody = page.locator('[style*="60px repeat(7, 1fr)"]').last();
  const dayColumn = gridBody.locator("> div").nth(dayIndex + 1);

  // Click in the middle of the column to create a slot
  await dayColumn.click({ position: { x: 50, y: 312 } });

  // Wait for the slot to appear
  await expect(page.locator("div[data-slot-id]").first()).toBeVisible();
}
