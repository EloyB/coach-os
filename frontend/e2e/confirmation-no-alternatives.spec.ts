import { test, expect } from "@playwright/test";
import type { AssignmentDetailsDto } from "@/lib/api/confirmation";

const TOKEN = "test-token";

const details: AssignmentDetailsDto = {
  assignmentId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  seriesName: "Zomerlessen",
  dayOfWeek: 5,
  startTime: "09:00",
  endTime: "10:00",
  courtName: "Baan 1",
  studentName: "Test Kind",
  pricePerPerson: 10,
  totalPrice: 10,
  isGroup: false,
  groupMemberNames: [],
  status: "Pending",
  expiresAt: "2099-01-01T00:00:00Z",
  acceptOnlinePayment: false,
  acceptManualPayment: true,
};

test.describe("Bevestiging: alternatief tijdslot", () => {
  test("zonder passend alternatief toont de pagina een uitleg", async ({ page }) => {
    await page.route(`**/public/confirmation/${TOKEN}**`, (route) => {
      const isDecline = route.request().method() === "POST" && route.request().url().includes("/decline");
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(isDecline ? { availableSlots: [] } : details),
      });
    });

    await page.goto(`/confirmation/${TOKEN}`);
    await page.getByRole("button", { name: "Afwijzen" }).first().click();

    await expect(page.getByRole("status").filter({ hasText: "Er is geen tijdslot vrij dat bij jou past" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Tijdslot kiezen" })).toBeDisabled();
  });
});
