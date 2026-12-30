import { test, expect } from "@playwright/test";
import type { PlanningOverviewDto } from "@/lib/api/planning";
import { TEST_SERIES, loginViaStorage, mockApi } from "./helpers";

// Een slot toont maximaal 4 pillen. Zijn er meer personen, dan is de 4de pil "+N meer" en staan er 3 namen.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const SLOT_ID = "aaaaaaaa-0000-0000-0000-000000000001";

const LONG_NAMES = [
  "Maximiliaan Vandenbroucke-Desmedt",
  "Alexandra Van der Straeten",
  "Jean-Baptiste De Wilde",
  "Marie-Charlotte Verhaegen",
  "Christophe Vermeulen",
  "Elisabeth Vanhoutte",
];

function overviewWithPeople(count: number, options: { longNames?: boolean; parallelSlot?: boolean } = {}): PlanningOverviewDto {
  const enrollments = Array.from({ length: count }, (_, i) => ({
    id: `e${i}`,
    studentName: options.longNames ? LONG_NAMES[i % LONG_NAMES.length] : `Speler ${i + 1}`,
    studentEmail: `speler${i}@example.test`,
    studentPhone: null,
    maxGroupSize: 1,
    groupId: null,
    preferences: {},
  }));
  return {
    planningStatus: "Planning",
    planningLastEditedAt: null,
    timeSlots: [
      { id: SLOT_ID, dayOfWeek: 0, startTime: "17:00", endTime: "18:00", courtName: "Baan 1", trainerId: null, trainerName: null, maxCapacity: 20 },
      // Een tweede slot op hetzelfde moment: beide tegels worden dan half zo breed.
      ...(options.parallelSlot
        ? [{ id: "aaaaaaaa-0000-0000-0000-000000000002", dayOfWeek: 0, startTime: "17:00", endTime: "18:00", courtName: "Baan 2", trainerId: null, trainerName: null, maxCapacity: 20 }]
        : []),
    ],
    enrollments,
    groups: [],
    assignments: enrollments.map((e, i) => ({
      id: `a${i}`, timeSlotId: SLOT_ID, enrollmentId: e.id, groupId: null, status: "Confirmed", isAutoMerged: false, isLocked: false,
    })),
  };
}

test.describe("Planning: veel personen op één slot", () => {
  async function open(page: import("@playwright/test").Page, count: number, options: { longNames?: boolean; parallelSlot?: boolean } = {}) {
    await loginViaStorage(page);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning`, overviewWithPeople(count, options));
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/enrollments`, []);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/prices`, []);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning/non-responders`, []);
    await mockApi(page, "GET", `/trainers`, []);
    await page.goto(`/dashboard/lessons/${SERIES_ID}/planning`);
  }

  test("20 personen: 3 met naam en een pil '+17 meer'", async ({ page }) => {
    await open(page, 20);
    await expect(page.getByTestId("slot-person")).toHaveCount(3);
    await expect(page.getByTestId("slot-more-people")).toHaveText("+17 meer");
    await expect(page.getByText("20/20").first()).toBeVisible();
  });

  test("5 personen: 3 met naam en een pil '+2 meer'", async ({ page }) => {
    await open(page, 5);
    await expect(page.getByTestId("slot-person")).toHaveCount(3);
    await expect(page.getByTestId("slot-more-people")).toHaveText("+2 meer");
  });

  test("4 personen: allemaal met naam, geen chip", async ({ page }) => {
    await open(page, 4);
    await expect(page.getByTestId("slot-person")).toHaveCount(4);
    await expect(page.getByTestId("slot-more-people")).toHaveCount(0);
  });

  // Geen pil mag buiten zijn tegel vallen: wat niet past, zit in "+N meer".
  async function expectNothingClipped(page: import("@playwright/test").Page) {
    const pills = page.locator('[data-testid="slot-person"], [data-testid="slot-more-people"]');
    const count = await pills.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const pill = pills.nth(i);
      const pillBox = (await pill.boundingBox())!;
      const tileBox = (await pill.locator("xpath=ancestor::div[contains(@class,'absolute')][1]").boundingBox())!;
      expect(pillBox.y + pillBox.height, `pil ${i} valt onder de tegel`).toBeLessThanOrEqual(tileBox.y + tileBox.height + 1);
      expect(pillBox.x + pillBox.width, `pil ${i} valt rechts buiten de tegel`).toBeLessThanOrEqual(tileBox.x + tileBox.width + 1);
    }
  }

  test("lange namen in een brede tegel: alles past, met korte namen", async ({ page }) => {
    await open(page, 4, { longNames: true });
    await expect(page.getByTestId("slot-person")).toHaveCount(4);
    await expectNothingClipped(page);
    // Korte naam in de tegel, de volledige naam in de tooltip.
    const first = page.getByTestId("slot-person").first();
    await expect(first).toContainText("Maximiliaan V.");
    await expect(first).toHaveAttribute("title", "Maximiliaan Vandenbroucke-Desmedt");
  });

  test("een smalle tegel (twee sloten tegelijk) toont minder namen en de rest als '+N meer'", async ({ page }) => {
    await open(page, 6, { longNames: true, parallelSlot: true });
    await expect(page.getByTestId("slot-person")).toHaveCount(1);
    await expect(page.getByTestId("slot-more-people")).toHaveText("+5 meer");
    await expectNothingClipped(page);
  });
});
