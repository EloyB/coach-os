import { test, expect } from "@playwright/test";
import type { PlanningOverviewDto } from "@/lib/api/planning";
import { TEST_SERIES, loginViaStorage, mockApi } from "./helpers";

// Een slot met veel ingeplande personen toont er maximaal 4 met naam; de rest wordt "+N meer".

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const SLOT_ID = "aaaaaaaa-0000-0000-0000-000000000001";

function overviewWithPeople(count: number): PlanningOverviewDto {
  const enrollments = Array.from({ length: count }, (_, i) => ({
    id: `e${i}`,
    studentName: `Speler ${i + 1}`,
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
    ],
    enrollments,
    groups: [],
    assignments: enrollments.map((e, i) => ({
      id: `a${i}`, timeSlotId: SLOT_ID, enrollmentId: e.id, groupId: null, status: "Confirmed", isAutoMerged: false, isLocked: false,
    })),
  };
}

test.describe("Planning: veel personen op één slot", () => {
  async function open(page: import("@playwright/test").Page, count: number) {
    await loginViaStorage(page);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning`, overviewWithPeople(count));
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/enrollments`, []);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning/non-responders`, []);
    await mockApi(page, "GET", `/trainers`, []);
    await page.goto(`/dashboard/lessons/${SERIES_ID}/planning`);
  }

  test("20 personen: 4 met naam en een chip '+16 meer'", async ({ page }) => {
    await open(page, 20);
    await expect(page.getByTestId("slot-person")).toHaveCount(4);
    await expect(page.getByTestId("slot-more-people")).toHaveText("+16 meer");
    await expect(page.getByText("20/20").first()).toBeVisible();
  });

  test("4 personen: allemaal met naam, geen chip", async ({ page }) => {
    await open(page, 4);
    await expect(page.getByTestId("slot-person")).toHaveCount(4);
    await expect(page.getByTestId("slot-more-people")).toHaveCount(0);
  });
});
