import { test, expect } from "@playwright/test";
import { loginViaStorage, mockAllDashboardApis } from "./helpers";
import { fillStep1AndAdvance } from "./wizard-helpers";

// Wizard stap 2: de dagen en de uren blijven in beeld terwijl je door de kalender scrolt.

test("de dagen en uren blijven zichtbaar bij het scrollen door de kalender", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginViaStorage(page);
  await mockAllDashboardApis(page);
  await page.goto("/dashboard/lessons/new");
  await fillStep1AndAdvance(page);

  const container = page.getByTestId("calendar-scroll-container");
  await expect(container).toBeVisible();
  const box = (await container.boundingBox())!;

  // Scroll flink naar beneden en naar rechts.
  await container.evaluate((el) => {
    el.scrollTop = 600;
    el.scrollLeft = 400;
  });
  await expect.poll(() => container.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  await expect.poll(() => container.evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);

  // Een dagkop staat nog bovenaan het scrollgebied...
  const dayHeader = container.getByText("Vr", { exact: true }).first();
  const dayBox = (await dayHeader.boundingBox())!;
  expect(dayBox.y).toBeGreaterThanOrEqual(box.y);
  expect(dayBox.y).toBeLessThan(box.y + 60);

  // ... en een uurlabel staat nog links, hoever je ook scrolt.
  const hourLabel = container.getByText("12", { exact: true }).first();
  const hourBox = (await hourLabel.boundingBox())!;
  expect(hourBox.x).toBeGreaterThanOrEqual(box.x);
  expect(hourBox.x).toBeLessThan(box.x + 80);
});
