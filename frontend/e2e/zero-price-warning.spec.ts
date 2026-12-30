import { test, expect, type Page } from "@playwright/test";
import { loginViaStorage, mockAllDashboardApis, mockApi, TEST_SERIES } from "./helpers";
import type { AssignmentDetailsDto, AvailableSlotDto } from "@/lib/api/confirmation";
import type { LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";
import type { LessonSeriePriceDto } from "@/lib/api/lessonSeriePrices";
import type { PlanningAssignmentDto, PlanningEnrollmentDto, PlanningOverviewDto } from "@/lib/api/planning";

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const SLOT_ID = "slot-1";

const prices: LessonSeriePriceDto[] = [
  { id: "p-private", label: "Privéles", description: null, totalPrice: 0, sortOrder: 0, reusableKey: null, isPublic: true },
  { id: "p-duo", label: "Duoles", description: null, totalPrice: 0, sortOrder: 1, reusableKey: null, isPublic: true },
  { id: "p-hidden", label: "Privéles trainer A", description: null, totalPrice: 350, sortOrder: 2, reusableKey: null, isPublic: false },
];

function person(id: string, name: string, optionId: string | null, groupId: string | null = null): LessonSeriesEnrollmentDto {
  return {
    id, studentName: name, studentEmail: null, studentPhone: null, contactEmail: `${id}@example.test`, hasOwnEmail: false,
    status: "Pending", enrolledAt: "2026-03-20T10:00:00Z", notes: null, dateOfBirth: "2000-01-01", category: 1, categoryLabel: null,
    enrollmentGroupId: groupId, isGroupLeader: id === "duo-1", maxGroupSize: 2, selectedPriceOptionId: optionId,
    paymentMethod: null, paymentStatus: null, paymentAmount: null, paidAt: null, molliePaymentId: null,
    isAwaitingConfirmation: false, formResponses: [],
  };
}

const enrollments = [
  person("solo-zero", "Lars Peeters", "p-private"),
  person("solo-priced", "Mira Claes", "p-hidden"),
  person("solo-offered", "Noor Wouters", "p-private"),
  person("duo-1", "Finn Maes", "p-duo", "group-1"),
  person("duo-2", "Jade Maes", "p-duo", "group-1"),
];

function assignment(id: string, target: { enrollmentId?: string; groupId?: string }, status = "Proposed"): PlanningAssignmentDto {
  return { id, timeSlotId: SLOT_ID, enrollmentId: target.enrollmentId ?? null, groupId: target.groupId ?? null, status, isAutoMerged: false, isLocked: false };
}

const overview: PlanningOverviewDto = {
  planningStatus: "Planning",
  planningLastEditedAt: null,
  timeSlots: [
    { id: SLOT_ID, dayOfWeek: 0, startTime: "18:00", endTime: "19:00", courtName: "Baan 1", trainerId: null, trainerName: null, maxCapacity: 8 },
  ],
  enrollments: enrollments.map((e): PlanningEnrollmentDto => ({
    id: e.id, studentName: e.studentName, studentEmail: e.contactEmail, studentPhone: null, maxGroupSize: 2,
    groupId: e.enrollmentGroupId, preferences: { [SLOT_ID]: "Preferred" },
  })),
  groups: [{ id: "group-1", name: "Groep Finn", leaderEnrollmentId: "duo-1", memberEnrollmentIds: ["duo-1", "duo-2"] }],
  assignments: [
    assignment("a-zero", { enrollmentId: "solo-zero" }),
    assignment("a-priced", { enrollmentId: "solo-priced" }),
    assignment("a-offered", { enrollmentId: "solo-offered" }, "AwaitingConfirmation"),
    assignment("a-duo", { groupId: "group-1" }),
  ],
};

async function openPlanning(page: Page, priceOptions = prices) {
  await loginViaStorage(page);
  // Vangnet eerst (latere mocks winnen): een niet-gemockte call zou een 401 geven en naar /login sturen.
  await page.route("http://localhost:5142/api/**", (route) => route.fulfill({ json: [] }));
  await mockAllDashboardApis(page);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, { ...TEST_SERIES[0], price: 0 });
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning`, overview);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning/non-responders`, []);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/enrollments`, enrollments);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/prices`, priceOptions);
  await page.goto(`/dashboard/lessons/${SERIES_ID}/planning`);
}

test.describe("Planning: waarschuwing bij een prijs van €0", () => {
  test("planning bevestigen noemt wie op €0 staat en blokkeert niet", async ({ page }) => {
    await openPlanning(page);
    let sent = false;
    await page.route(`**/lessonseries/${SERIES_ID}/planning/confirm`, (route) => {
      sent = true;
      return route.fulfill({ json: true });
    });

    await page.getByRole("button", { name: "Planning bevestigen" }).click();

    const dialog = page.getByRole("alertdialog");
    // Mira heeft een echte prijs; Noor kreeg haar aanbod al.
    await expect(dialog.getByRole("alert").getByRole("listitem")).toHaveText(["Lars Peeters", "Finn Maes", "Jade Maes"]);
    await dialog.getByRole("button", { name: "Bevestigen", exact: true }).click();
    await expect.poll(() => sent).toBe(true);
  });

  test("één toewijzing aanbieden waarschuwt enkel voor die deelnemer", async ({ page }) => {
    await openPlanning(page);
    await page.getByRole("button", { name: /^Toegewezen/ }).click();
    const offer = page.getByRole("button", { name: "Definitief aanbieden" });
    const dialog = page.getByRole("alertdialog");

    // Alfabetisch: Groep Finn, Lars, Mira.
    await offer.nth(1).click();
    await expect(dialog.getByRole("alert").getByRole("listitem")).toHaveText(["Lars Peeters"]);
    await dialog.getByRole("button", { name: "Annuleren" }).click();

    await offer.nth(2).click();
    await expect(dialog).toContainText("Mira Claes");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
  });

  test("aanbieden vanuit het tijdslot waarschuwt ook", async ({ page }) => {
    await openPlanning(page);
    await page.getByText("18:00", { exact: false }).locator("visible=true").first().click();
    await page.getByRole("button", { name: "Acties voor Lars Peeters" }).click();
    await page.getByRole("button", { name: "Definitief aanbieden" }).click();

    await expect(page.getByRole("alertdialog").getByRole("alert").getByRole("listitem")).toHaveText(["Lars Peeters"]);
  });

  test("zonder prijsopties telt de prijs van de reeks", async ({ page }) => {
    await openPlanning(page, []);
    await page.getByRole("button", { name: "Planning bevestigen" }).click();

    await expect(page.getByRole("alertdialog").getByRole("alert").getByRole("listitem")).toHaveText([
      "Lars Peeters", "Mira Claes", "Finn Maes", "Jade Maes",
    ]);
  });
});

test.describe("Speler: online betalen met een totaal van €0", () => {
  const TOKEN = "zero-price-token";
  const message = "Online betalen lukt nog niet omdat er geen prijs is ingesteld. Neem contact op met de club; daarna kan je deze link opnieuw gebruiken.";
  const details: AssignmentDetailsDto = {
    assignmentId: "a-zero", seriesName: "Privélessen", dayOfWeek: 0, startTime: "18:00", endTime: "19:00", courtName: "Baan 1",
    studentName: "Lars Peeters", pricePerPerson: 0, totalPrice: 0, isGroup: false, groupMemberNames: [], status: "Pending",
    expiresAt: "2099-01-01T00:00:00Z", acceptOnlinePayment: true, acceptManualPayment: false,
  };
  const slot: AvailableSlotDto = {
    weeklyTemplateEntryId: "slot-2", dayOfWeek: 1, startTime: "18:00", endTime: "19:00", courtName: "Baan 1", remainingCapacity: 3, currentCount: 1,
  };

  test.beforeEach(async ({ page }) => {
    await page.route(`**/public/confirmation/${TOKEN}**`, (route) => route.fulfill({ json: details }));
    await page.route(`**/public/confirmation/${TOKEN}/decline`, (route) => route.fulfill({ json: { availableSlots: [slot] } }));
    for (const action of ["confirm", "pick-alternative"]) {
      // Zelfde vorm als ResultExtensions.ToErrorResult: een lijst met meldingen.
      await page.route(`**/public/confirmation/${TOKEN}/${action}`, (route) => route.fulfill({ status: 400, json: [message] }));
    }
    await page.goto(`/confirmation/${TOKEN}`);
  });

  test("bevestigen toont op de pagina dat de speler de club moet contacteren", async ({ page }) => {
    await page.getByRole("button", { name: /^Bevestigen/ }).click();
    await page.getByRole("button", { name: /^Plek bevestigen/ }).click();

    await expect(page.getByRole("paragraph").filter({ hasText: message })).toBeVisible();
  });

  test("een ander tijdslot kiezen toont dezelfde melding", async ({ page }) => {
    await page.getByRole("button", { name: "Afwijzen" }).click();
    await page.getByText("Dinsdag 18:00").click();
    await page.getByRole("button", { name: "Tijdslot kiezen" }).click();

    await expect(page.getByRole("paragraph").filter({ hasText: message })).toBeVisible();
  });
});
