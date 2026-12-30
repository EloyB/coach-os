import type { AgeGroupsDto } from "@/lib/api/ageGroups";
import type { OrganizationTermsDto } from "@/lib/api/organizationTerms";
import { expect, Page, Route } from "@playwright/test";
import type { AuthResponse } from "@/lib/api/auth";
import type { DashboardSummaryDto, MyCampDayDto, MyLessonDto } from "@/lib/api/dashboard";
import type { ActiveStudentsDto } from "@/lib/api/subscription";
import type { OnboardingStateDto } from "@/lib/api/onboarding";
import type { PublicLessonSeriesDto } from "@/lib/api/enrollments";
import type { LessonSeriesDto } from "@/lib/api/lessonSeries";
import type { TennisClubDto } from "@/lib/api/tennisClubs";
import type { TrainerDto } from "@/lib/api/trainers";

export const API_URL = "http://localhost:5142/api";

// ─── Mock data ──────────────────────────────────────────────────────────────
// Typed against the DTOs in lib/api/*.ts: when the API contract changes,
// `bun run typecheck:e2e` fails here instead of a page crashing mid-test.

export const TEST_USER = {
  token: "fake-jwt-token-for-testing",
  expiresAt: "2099-01-01T00:00:00Z",
  userId: "11111111-1111-1111-1111-111111111111",
  email: "coach@test.be",
  firstName: "Jan",
  lastName: "Janssen",
  organizationId: "22222222-2222-2222-2222-222222222222",
  role: "Admin",
  memberships: [
    {
      organizationId: "22222222-2222-2222-2222-222222222222",
      organizationName: "TC De Aces",
      role: "Admin",
      isActive: true,
    },
  ],
} satisfies AuthResponse;

export const TEST_TRAINERS: TrainerDto[] = [
  {
    id: "33333333-3333-3333-3333-333333333333",
    firstName: "Jan",
    lastName: "Janssen",
    email: "coach@test.be",
    role: "Admin",
    isActive: true,
    invitePending: false,
    lessonSeriesCount: 1,
    currentWeekHoursBooked: 2,
    weeklyCapacityHours: 20,
    notes: null,
    createdAt: "2026-01-01T10:00:00Z",
    headTrainerClubIds: [],
  },
  {
    id: "44444444-4444-4444-4444-444444444444",
    firstName: "Piet",
    lastName: "Pieters",
    email: "piet@test.be",
    role: "Trainer",
    isActive: true,
    invitePending: false,
    lessonSeriesCount: 0,
    currentWeekHoursBooked: 0,
    weeklyCapacityHours: 10,
    notes: null,
    createdAt: "2026-01-02T10:00:00Z",
    headTrainerClubIds: [],
  },
];

export const TEST_CLUBS: TennisClubDto[] = [
  {
    id: "55555555-5555-5555-5555-555555555555",
    name: "TC De Aces",
    address: "Sportlaan 1, Antwerpen",
  },
];

export const TEST_SERIES: LessonSeriesDto[] = [
  {
    id: "66666666-6666-6666-6666-666666666666",
    organizationId: TEST_USER.organizationId,
    trainerId: TEST_TRAINERS[0].id,
    trainerName: "Jan Janssen",
    name: "Voorjaarslessen Beginners",
    description: "Lessen voor beginners",
    level: 1,
    price: 150,
    startDate: "2026-04-01",
    endDate: "2026-06-30",
    durationMinutes: 60,
    isActive: true,
    tennisClubId: TEST_CLUBS[0].id,
    tennisClubName: "TC De Aces",
    tennisClubAddress: "Sportlaan 1, Antwerpen",
    lessonCount: 2,
    enrolledCount: 5,
    totalCapacity: 16,
    minAge: 6,
    maxAge: 99,
    minimumAvailableSlots: 1,
  maxGroupSize: 4,
  maxGroupSizeIsOpenEnded: false,
    allowSoloEnrollment: true,
    allowGroupEnrollment: true,
    acceptOnlinePayment: false,
    acceptManualPayment: true,
    createdAt: "2026-03-15T10:00:00Z",
    weeklyTemplate: [],
    lessons: [
      {
        id: "77777777-7777-7777-7777-777777777777",
        lessonSeriesId: "66666666-6666-6666-6666-666666666666",
        date: "2026-04-07",
        startTime: "10:00",
        endTime: "11:00",
        courtName: "Baan 1",
        maxStudents: 8,
        isCancelled: false,
      },
      {
        id: "88888888-8888-8888-8888-888888888888",
        lessonSeriesId: "66666666-6666-6666-6666-666666666666",
        date: "2026-04-14",
        startTime: "10:00",
        endTime: "11:00",
        courtName: "Baan 1",
        maxStudents: 8,
        isCancelled: false,
      },
    ],
  },
];

export const TEST_PUBLIC_SERIES: PublicLessonSeriesDto = {
  id: "66666666-6666-6666-6666-666666666666",
  name: "Voorjaarslessen Beginners",
  description: "Lessen voor beginners",
  level: 1,
  price: 150,
  startDate: "2026-04-01",
  endDate: "2026-06-30",
  durationMinutes: 60,
  tennisClubName: "TC De Aces",
  trainerName: "Jan Janssen",
  enrollmentCount: 3,
  maxRegistrations: 12,
  minAge: 6,
  maxAge: 99,
  minimumAvailableSlots: 1,
  maxGroupSize: 4,
  maxGroupSizeIsOpenEnded: false,
  allowSoloEnrollment: true,
  allowGroupEnrollment: true,
  priceOptions: [],
  lessons: [
    {
      id: "77777777-7777-7777-7777-777777777777",
      lessonSeriesId: "66666666-6666-6666-6666-666666666666",
      date: "2026-04-07",
      startTime: "10:00",
      endTime: "11:00",
      courtName: "Baan 1",
      maxStudents: 8,
      isCancelled: false,
    },
  ],
};

// ─── Auth helpers ───────────────────────────────────────────────────────────

export async function loginViaStorage(page: Page): Promise<void> {
  await page.goto("/login");
  await page.evaluate(
    ({ token, user }) => {
      localStorage.setItem("token", token);
      localStorage.setItem("auth_user", JSON.stringify(user));
      document.cookie = "has_token=1; path=/; SameSite=Lax";
    },
    {
      token: TEST_USER.token,
      user: {
        userId: TEST_USER.userId,
        email: TEST_USER.email,
        firstName: TEST_USER.firstName,
        lastName: TEST_USER.lastName,
        organizationId: TEST_USER.organizationId,
        role: TEST_USER.role,
      },
    }
  );
}

/**
 * Beantwoordt de verplichte vraag "Samen met andere spelers?" op het inschrijfformulier van een lessenreeks met
 * "Liever niet". Doet niets als de vraag er niet staat (de stap "Met hoeveel?" is niet open of de reeks laat maar
 * één persoon toe) of als er al een keuze is gemaakt.
 */
export async function answerNotTogether(page: Page): Promise<void> {
  const question = page.getByRole("radiogroup", { name: "Samen met andere spelers?" });
  if ((await question.count()) === 0) return;
  if ((await question.getByRole("radio", { checked: true }).count()) > 0) return;
  await question.getByText("Liever niet").click();
}

// ─── Inschrijfwizard (publiek formulier van een lessenreeks) ───────────────

export const WIZARD_TITLE = {
  you: "Gegevens",
  people: "Mede-spelers",
  together: "Met hoeveel personen in de les?",
  availability: "Beschikbaarheid",
} as const;

/** De titel van de huidige stap (`<h3 id="wizard-title">`). */
export function wizardTitle(page: Page) {
  return page.locator("#wizard-title");
}

export function nextButton(page: Page) {
  return page.getByRole("button", { name: "Volgende", exact: true });
}

export function submitButton(page: Page) {
  return page.getByRole("button", { name: "Inschrijven", exact: true });
}

/** Vult de gegevens van de leider op stap 1 in (de vragen van de club vul je zelf in). */
export async function fillLeader(
  page: Page,
  o: { firstName?: string; lastName?: string; email?: string; phone?: string; dateOfBirth?: string } = {}
): Promise<void> {
  const inputs = page.locator('input[type="text"]');
  await inputs.nth(0).fill(o.firstName ?? "Els");
  await inputs.nth(1).fill(o.lastName ?? "Peeters");
  await page.locator('input[type="email"]').fill(o.email ?? "els@example.com");
  await page.locator('input[type="tel"]').fill(o.phone ?? "0470 12 34 56");
  await page.locator("#dateOfBirth").fill(o.dateOfBirth ?? "1985-01-01");
}

/** Klikt "Volgende" en wacht tot de titel van de nieuwe stap er staat. Faalt als de stap niet doorging. */
export async function goNext(page: Page): Promise<void> {
  const title = wizardTitle(page);
  const before = ((await title.textContent()) ?? "").trim();
  await nextButton(page).click();
  await expect(title).not.toHaveText(before);
}

/**
 * Klikt vanaf de huidige stap door tot de laatste stap (waar "Inschrijven" staat). Op "Met hoeveel?" kiest hij
 * "Liever niet" tenzij er al een keuze is; op "Beschikbaarheid" kiest hij `pickSlots` uren (voorkeur, de eerste rijen).
 * `onStep` draait op elke stap voor hij verder klikt (ook op de laatste), bv. om een stap-specifieke vraag in te vullen.
 */
export async function completeToLastStep(
  page: Page,
  opts: { pickSlots?: number; onStep?: (page: Page, title: string) => Promise<void> } = {}
): Promise<void> {
  const title = wizardTitle(page);
  await expect(title).toBeVisible();
  for (let i = 0; i < 6; i++) {
    const current = ((await title.textContent()) ?? "").trim();
    await opts.onStep?.(page, current);
    if (current === WIZARD_TITLE.together) await answerNotTogether(page);
    if (current === WIZARD_TITLE.availability && opts.pickSlots) {
      const rows = page.locator(".sm\\:grid").filter({ hasText: /\d\d:\d\d — \d\d:\d\d/ });
      for (let r = 0; r < opts.pickSlots; r++) {
        // Klik op het label. Geen toBeChecked: de desktop- en mobiele radio delen een naam, dus de DOM-eigenschap van de zichtbare radio klopt niet altijd met de keuze.
        const pref = rows.nth(r).getByRole("radio").first();
        await pref.locator("xpath=..").click();
      }
    }
    if ((await nextButton(page).count()) === 0) {
      await expect(submitButton(page)).toBeVisible();
      return;
    }
    await goNext(page);
  }
  throw new Error("De wizard heeft meer stappen dan verwacht");
}

// ─── API mock helpers ───────────────────────────────────────────────────────

export async function mockApi(
  page: Page,
  method: string,
  path: string,
  response: unknown,
  status = 200
): Promise<void> {
  const url = `${API_URL}${path}`;
  await page.route(`**${path}*`, (route: Route) => {
    if (
      route.request().method() === method.toUpperCase() &&
      route.request().url().includes(url)
    ) {
      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    }
    return route.continue();
  });
}

export const TEST_DASHBOARD_SUMMARY: DashboardSummaryDto = {
  activeSeriesCount: 1,
  lessonsTodayCount: 0,
  lessonsThisWeekCount: 2,
  totalEnrollmentCount: 5,
  activeTrainerCount: 2,
  tennisClubCount: 1,
  upcomingLessons: [
    {
      id: "77777777-7777-7777-7777-777777777777",
      seriesName: "Voorjaarslessen Beginners",
      date: "2026-04-07",
      startTime: "10:00",
      endTime: "11:00",
      courtName: "Baan 1",
      trainerName: "Jan Janssen",
    },
  ],
};

export const TEST_ONBOARDING_DONE: OnboardingStateDto = {
  shouldShow: false,
  allCompleted: true,
  steps: [],
  startedAt: null,
  dismissedAt: null,
};

export const TEST_ACTIVE_STUDENTS: ActiveStudentsDto = {
  count: 42,
  limit: 200,
  periodStart: "2026-01-01",
  periodEnd: "2026-12-31",
};

export async function mockAllDashboardApis(page: Page): Promise<void> {
  await mockApi(page, "GET", "/dashboard", TEST_DASHBOARD_SUMMARY);
  // Agenda op "Vandaag": leeg, zodat de pagina niet afhangt van de echte datum.
  const noLessons: MyLessonDto[] = [];
  const noCampDays: MyCampDayDto[] = [];
  await mockApi(page, "GET", "/dashboard/my-lessons", noLessons);
  await mockApi(page, "GET", "/dashboard/organization-lessons", noLessons);
  await mockApi(page, "GET", "/dashboard/my-camp-days", noCampDays);
  await mockApi(page, "GET", "/dashboard/organization-camp-days", noCampDays);
  await mockApi(page, "GET", "/onboarding/state", TEST_ONBOARDING_DONE);
  await mockApi(page, "GET", "/subscription/active-students", TEST_ACTIVE_STUDENTS);
  // De navigatie vraagt dit op voor admins; standaard geeft de admin niet zelf les.
  await mockApi(page, "GET", "/organization/settings", {
    adminsActAsTrainers: false,
    currentUserUpcomingLessonsAsTrainer: 0,
  });
  const noTerms: OrganizationTermsDto = { organizationName: "TC De Aces", activeVersionId: null, versions: [] };
  await mockApi(page, "GET", "/organization/terms", noTerms);
  // Geen eigen leeftijdsgroepen: de standaardgroepen gelden.
  const noAgeGroups: AgeGroupsDto = { groups: [] };
  await mockApi(page, "GET", "/organization/age-groups", noAgeGroups);
  await mockApi(page, "GET", "/lessonseries", TEST_SERIES);
  await mockApi(page, "GET", "/trainers", TEST_TRAINERS);
  await mockApi(page, "GET", "/tennisclubs", TEST_CLUBS);
}
