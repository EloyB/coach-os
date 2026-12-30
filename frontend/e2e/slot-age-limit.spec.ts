import { test, expect, type Page } from "@playwright/test";
import type { SubmitEnrollmentRequest } from "@/lib/api/enrollments";
import type { TimeSlotDto } from "@/lib/api/timeSlots";
import type { PlanningOverviewDto } from "@/lib/api/planning";
import { API_URL, TEST_PUBLIC_SERIES, TEST_SERIES, answerNotTogether, loginViaStorage, mockApi } from "./helpers";

// Leeftijdsgrenzen per weekslot (#418): op de publieke inschrijving staan tijdvakken die niet bij je leeftijd passen
// grijs, en een groep kiest enkel tijdvakken waarin elk lid past.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const KIDS = "aaaaaaaa-0000-0000-0000-000000000001";
const ADULT = "aaaaaaaa-0000-0000-0000-000000000002";
const OPEN = "aaaaaaaa-0000-0000-0000-000000000003";

const slot = (id: string, dayOfWeek: number, extra: Partial<TimeSlotDto> = {}): TimeSlotDto => ({
  id,
  dayOfWeek,
  startTime: "17:00",
  endTime: "18:00",
  courtName: "Baan 1",
  maxStudents: 4,
  ...extra,
});

async function arrange(page: Page, slots: TimeSlotDto[], minimumAvailableSlots = 1) {
  await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}/timeslots`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(slots) }));
  await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}`, {
    ...TEST_PUBLIC_SERIES, minAge: 3, maxAge: 99, minimumAvailableSlots,
  });
  await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}/form`, null, 204);

  const submitted: { body?: SubmitEnrollmentRequest } = {};
  await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}/enroll`, (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submitted.body = route.request().postDataJSON() as SubmitEnrollmentRequest;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify("enrollment-id") });
  });
  return submitted;
}

async function fillLeader(page: Page, dateOfBirth: string) {
  await page.goto(`/enroll/${SERIES_ID}`);
  const inputs = page.locator('input[type="text"]');
  await inputs.nth(0).fill("Els");
  await inputs.nth(1).fill("Peeters");
  await page.locator('input[type="email"]').fill("els@example.com");
  await page.locator('input[type="tel"]').fill("0470 12 34 56");
  await page.getByLabel(/geboortedatum/i).first().fill(dateOfBirth);
}

const available = (page: Page, day: string) =>
  page.getByRole("radio", { name: new RegExp(`Beschikbaar — ${day} 17:00`) }).first();

test.describe("Inschrijven: leeftijdsgrenzen per tijdvak", () => {
  test("een volwassene ziet het tijdvak voor 3 tot 6 jaar grijs, en kan het niet kiezen", async ({ page }) => {
    const submitted = await arrange(page, [
      slot(KIDS, 0, { minAge: 3, maxAge: 6 }),
      slot(OPEN, 2),
    ]);
    await fillLeader(page, "1985-01-01");
    await answerNotTogether(page);

    const notForAge = page.getByTestId("slot-not-for-age");
    await expect(notForAge).toHaveCount(1);
    await expect(notForAge).toContainText("Niet voor jouw leeftijd");
    await expect(notForAge).toContainText("3–6 jaar");
    await expect(notForAge.getByRole("radio")).toHaveCount(0);

    // Het open tijdvak blijft kiesbaar en volstaat voor de eis van 1 tijdvak.
    await available(page, "Woensdag").check({ force: true });
    await page.getByRole("button", { name: "Inschrijven", exact: true }).click();
    await expect.poll(() => submitted.body).toBeDefined();
    expect(submitted.body?.timeSlotPreferences?.map((p) => p.weeklyTemplateEntryId)).toEqual([OPEN]);
  });

  test("een kind kan met 1 kiesbaar tijdvak inschrijven terwijl de reeks er 2 vraagt", async ({ page }) => {
    const submitted = await arrange(page, [
      slot(KIDS, 0, { minAge: 3, maxAge: 6 }),
      slot(ADULT, 1, { minAge: 16 }),
    ], 2);
    await fillLeader(page, "2021-06-01");
    await answerNotTogether(page);

    await expect(page.getByTestId("slot-not-for-age")).toHaveCount(1);
    await expect(page.getByTestId("slot-not-for-age")).toContainText("16+ jaar");
    // De hint vraagt niet meer dan er te kiezen valt.
    await expect(page.getByText("Kies minstens 1 tijdvak waarop je kunt.")).toBeVisible();

    await available(page, "Maandag").check({ force: true });
    await page.getByRole("button", { name: "Inschrijven", exact: true }).click();
    await expect.poll(() => submitted.body).toBeDefined();
    expect(submitted.body?.timeSlotPreferences?.map((p) => p.weeklyTemplateEntryId)).toEqual([KIDS]);
  });

  test("zonder tijdvak voor jouw leeftijd kun je je toch inschrijven, met een uitleg", async ({ page }) => {
    const submitted = await arrange(page, [slot(KIDS, 0, { minAge: 3, maxAge: 6 })]);
    await fillLeader(page, "1985-01-01");
    await answerNotTogether(page);

    await expect(page.getByRole("status").filter({ hasText: "Er is nog geen tijdvak voor jouw leeftijd" })).toBeVisible();
    await page.getByRole("button", { name: "Inschrijven", exact: true }).click();
    await expect.poll(() => submitted.body).toBeDefined();
    expect(submitted.body?.timeSlotPreferences).toBeUndefined();
  });

  test("tijdvakken zonder grenzen gedragen zich zoals voorheen", async ({ page }) => {
    await arrange(page, [slot(OPEN, 0), slot(OPEN.replace("3", "4"), 1)]);
    await fillLeader(page, "1985-01-01");
    await expect(page.getByTestId("slot-not-for-age")).toHaveCount(0);
  });
});

test.describe("Planning: leeftijdsgrenzen per tijdslot", () => {
  const ADULT_ENROLLMENT = "e1111111-1111-1111-1111-111111111111";
  const overview: PlanningOverviewDto = {
    planningStatus: "Planning",
    planningLastEditedAt: "2026-08-05T12:00:00Z",
    timeSlots: [
      { id: KIDS, dayOfWeek: 0, startTime: "17:00", endTime: "18:00", courtName: "Baan 1", trainerId: null, trainerName: null, maxCapacity: 4, minAge: 3, maxAge: 6 },
    ],
    enrollments: [
      { id: ADULT_ENROLLMENT, studentName: "Volwassene Test", studentEmail: "v@example.test", studentPhone: null, maxGroupSize: 1, groupId: null, age: 35, preferences: {} },
    ],
    groups: [],
    assignments: [
      { id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", timeSlotId: KIDS, enrollmentId: ADULT_ENROLLMENT, groupId: null, status: "Confirmed", isAutoMerged: false, isLocked: false },
    ],
    conflicts: [
      { enrollmentId: ADULT_ENROLLMENT, type: "age_outside_slot", message: "Volwassene Test (35 jaar) staat op een tijdslot voor 3 tot 6 jaar." },
    ],
  };

  test.beforeEach(async ({ page }) => {
    await loginViaStorage(page);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning`, overview);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/enrollments`, []);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/prices`, []);
    await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/planning/non-responders`, []);
    await mockApi(page, "GET", `/trainers`, []);
  });

  test("markeert wie op een tijdslot staat waar de leeftijd niet bij past, en toont de grenzen op het slot", async ({ page }) => {
    await page.goto(`/dashboard/lessons/${SERIES_ID}/planning`);

    const banner = page.getByRole("alert").filter({ hasText: "1 deelnemer staat op een tijdslot waar de leeftijd niet bij past" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Volwassene Test (35 jaar) staat op een tijdslot voor 3 tot 6 jaar.");
    // De leeftijd staat in de band bovenaan het slot, naast de status.
    await expect(page.getByTestId("slot-age-band").first()).toContainText("3–6 jaar");
  });

  test("een weekslot toevoegen stuurt de leeftijdsgrenzen mee, en een omgekeerd bereik wordt geweigerd", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    await page.route(`${API_URL}/lessonseries/${SERIES_ID}/weekly-template`, (route) => {
      if (route.request().method() !== "POST") return route.continue();
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify("new-slot-id") });
    });
    await page.goto(`/dashboard/lessons/${SERIES_ID}/planning`);
    await page.getByRole("button", { name: "Weekslot toevoegen" }).first().click();

    const dialog = page.getByRole("dialog", { name: "Weekslot toevoegen" });
    await dialog.getByLabel("Vanaf (jaar)").fill("9");
    await dialog.getByLabel("Tot en met (jaar)").fill("5");
    await expect(dialog.getByRole("alert")).toContainText("minimumleeftijd kan niet hoger zijn");
    await expect(dialog.getByRole("button", { name: "Toevoegen" })).toBeDisabled();

    await dialog.getByLabel("Tot en met (jaar)").fill("12");
    await dialog.getByRole("button", { name: "Toevoegen" }).click();

    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({ minAge: 9, maxAge: 12 });
  });

  test("een leeftijdsgroep kiezen vult de velden in en een eigen aanpassing deselecteert ze", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    await page.route(`${API_URL}/lessonseries/${SERIES_ID}/weekly-template`, (route) => {
      if (route.request().method() !== "POST") return route.continue();
      bodies.push(route.request().postDataJSON() as Record<string, unknown>);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify("new-slot-id") });
    });
    await page.goto(`/dashboard/lessons/${SERIES_ID}/planning`);
    await page.getByRole("button", { name: "Weekslot toevoegen" }).first().click();

    const dialog = page.getByRole("dialog", { name: "Weekslot toevoegen" });
    const blue = dialog.getByTestId("week-slot-age-preset-blue");
    await expect(blue).toContainText("5–7 jaar");
    await blue.click();
    await expect(blue).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByLabel("Vanaf (jaar)")).toHaveValue("5");
    await expect(dialog.getByLabel("Tot en met (jaar)")).toHaveValue("7");

    await dialog.getByLabel("Tot en met (jaar)").fill("8");
    await expect(blue).toHaveAttribute("aria-pressed", "false");

    await dialog.getByTestId("week-slot-age-preset-open").click();
    await expect(dialog.getByLabel("Vanaf (jaar)")).toHaveValue("");

    await blue.click();
    await dialog.getByRole("button", { name: "Toevoegen" }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toMatchObject({ minAge: 5, maxAge: 7 });
  });
});
