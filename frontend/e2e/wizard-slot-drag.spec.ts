import { test, expect } from "@playwright/test";
import { loginViaStorage, mockAllDashboardApis } from "./helpers";
import { addSlotOnDay, fillStep1AndAdvance } from "./wizard-helpers";

// Wizard stap 2: terwijl je een slot sleept, ziet het spoor eruit als de slotkaart (leeftijdsband, tint, tijd).

test("het sleepspoor is een slotkaart met de leeftijd en het nieuwe tijdstip", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await loginViaStorage(page);
  await mockAllDashboardApis(page);
  await page.goto("/dashboard/lessons/new");
  await fillStep1AndAdvance(page);

  await page.getByTestId("age-preset-white").click();
  await addSlotOnDay(page, 1);

  const slot = page.locator("div[data-slot-id]").first();
  const box = (await slot.boundingBox())!;
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 100, startY + 60, { steps: 8 });
  await page.mouse.move(startX + 280, startY + 120, { steps: 8 });

  const ghost = page.getByTestId("slot-drag-ghost");
  await expect(ghost).toBeVisible();
  await expect(ghost.getByTestId("slot-age-band")).toContainText("3–5 jaar");
  await expect(ghost).toContainText("max 4");

  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  await expect(page.locator("div[data-slot-id]")).toHaveCount(1);
});
