import { test, expect } from "@playwright/test";
import type { CampDetailDto, CampDto } from "@/lib/api/camps";
import { loginViaStorage, mockAllDashboardApis, mockApi } from "./helpers";

// Het maximum van een kamp geldt per voor- of namiddag: de bezetting toont het drukste dagdeel,
// niet het aantal deelnemers (3 deelnemers met max. 2 per dagdeel is geen "150%").

const CAMP_ID = "77777777-7777-7777-7777-777777777777";
const CLUB_ID = "33333333-3333-3333-3333-333333333333";

const listItem: CampDto = {
  id: CAMP_ID, name: "Winterkamp", tennisClubId: CLUB_ID, tennisClubName: "TC De Aces", level: null,
  dayPrice: 40, halfDayPrice: 25, allowHalfDays: true, startDate: "2099-01-11", endDate: "2099-01-13",
  maxParticipants: 2, participantCount: 3, peakPartCount: 2, dayCount: 3, isActive: true, isCancelled: false,
};

const detail: CampDetailDto = {
  id: CAMP_ID, name: "Winterkamp", description: null, tennisClubId: CLUB_ID, tennisClubName: "TC De Aces", level: null,
  dayPrice: 40, halfDayPrice: 25, allowHalfDays: true, startDate: "2099-01-11", endDate: "2099-01-13",
  registrationDeadline: "2099-01-08T00:00:00Z", maxParticipants: 2, participantCount: 3, peakPartCount: 2,
  isActive: true, days: [], isCancelled: false, cancellationReason: null, acceptOnlinePayment: false, acceptManualPayment: true,
};

test.describe("Kamp: bezetting per dagdeel", () => {
  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await mockAllDashboardApis(page);
  });

  test("de kampenlijst toont de bezetting van het drukste dagdeel, nooit meer dan 100%", async ({ page }) => {
    await mockApi(page, "GET", "/camps", [listItem]);
    await page.goto("/dashboard/camps");

    await expect(page.getByText("100%")).toBeVisible();
    await expect(page.getByText("150%")).toHaveCount(0);
  });

  test("de detailpagina noemt het aantal deelnemers en het drukste dagdeel apart", async ({ page }) => {
    await mockApi(page, "GET", `/camps/${CAMP_ID}`, detail);
    await mockApi(page, "GET", `/camps/${CAMP_ID}/enrollments`, []);
    await page.goto(`/dashboard/camps/${CAMP_ID}`);

    await expect(page.getByText("3 deelnemers · drukste dagdeel 2 / 2")).toBeVisible();
  });
});
