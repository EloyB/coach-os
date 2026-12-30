import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { answerNotTogether } from "../helpers";
import {
  API_URL,
  RUN_ID,
  apiLogin,
  authHeaders,
  futureDate,
  gotoPublic,
  loginUi,
  publicRequest,
  uniqueCourt,
  type LoginResult,
} from "./live-helpers";

/**
 * Live UI-tests voor de leeftijdsgrenzen per weekslot (#418): klikken door de echte interface tegen de echte
 * backend, op elke plek waar een leeftijdsgrens wordt ingesteld of gebruikt (planning, weekslot toevoegen en
 * aanpassen, handmatig inplannen, publiek formulier, lesmomenten, wizard en mobiel).
 */
test.describe.configure({ mode: "serial" });

const bands = (page: Page) => page.locator('[data-testid="slot-age-band"]:visible');

/** Datum over N dagen als Date (lokaal), voor de datumkiezer van de wizard. */
function inDays(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}

/** "dinsdag 12 januari 2027": de toegankelijke naam van een dag in de datumkiezer. */
function dutchDateName(d: Date): string {
  return d.toLocaleDateString("nl-BE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

/** Geboortedatum van iemand die op de startdatum van de reeks `age` jaar is. */
function birthDateForAge(age: number, seriesStart: string): string {
  const start = new Date(`${seriesStart}T00:00:00`);
  start.setFullYear(start.getFullYear() - age);
  start.setDate(start.getDate() - 40);
  return start.toISOString().slice(0, 10);
}

/** Alle datums van een weekdag (0 = maandag) in de komende vier weken, voor de lessen van een weekslot. */
function lessonDates(dayOfWeek: number, from: number): string[] {
  const out: string[] = [];
  for (let i = from; i < from + 28; i++) {
    const d = new Date(futureDate(i));
    const mondayBased = (d.getUTCDay() + 6) % 7;
    if (mondayBased === dayOfWeek) out.push(futureDate(i));
  }
  return out;
}

interface SeriesFixture {
  id: string;
  startDate: string;
  kidsSlot: string;
  adultSlot: string;
  openSlot: string;
  kidName: string;
  adultName: string;
}

async function createAgeSeries(request: APIRequestContext, auth: LoginResult): Promise<SeriesFixture> {
  const clubs = (await (await request.get(`${API_URL}/tennisclubs`, { headers: authHeaders(auth) })).json()) as { id: string }[];
  const startDate = futureDate(14);
  const slot = (day: number, start: string, end: string, label: string, minAge?: number, maxAge?: number) => ({
    dayOfWeek: day, startTime: start, endTime: end, trainerId: null, courtName: uniqueCourt(label), maxStudents: 8, minAge: minAge ?? null, maxAge: maxAge ?? null,
  });
  const weeklyTemplate = [slot(5, "09:00", "10:00", "Kids", 3, 6), slot(6, "10:00", "11:00", "Adult", 16), slot(6, "12:00", "13:00", "Open")];
  const lessons = weeklyTemplate.flatMap((t) =>
    lessonDates(t.dayOfWeek, 14).map((date) => ({
      date, startTime: t.startTime, endTime: t.endTime, courtName: t.courtName, maxStudents: t.maxStudents, trainerId: null,
    })),
  );

  const response = await request.post(`${API_URL}/lessonseries`, {
    headers: authHeaders(auth),
    data: {
      name: `E2E Leeftijd ${RUN_ID}`, description: "Live E2E leeftijdsgrenzen", level: 1, price: 90,
      startDate, endDate: futureDate(60), registrationDeadline: new Date(Date.now() + 90 * 864e5).toISOString(),
      maxRegistrations: 200, minAge: 3, maxAge: 99, minimumAvailableSlots: 1, tennisClubId: clubs[0].id,
      allowSoloEnrollment: true, allowGroupEnrollment: true, acceptOnlinePayment: false, acceptManualPayment: true,
      weeklyTemplate, lessons,
    },
  });
  expect(response.ok(), `Reeks aanmaken faalde: ${await response.text()}`).toBeTruthy();
  const id = (await response.json()) as string;

  const timeslots = (await (await publicRequest(request, "get", `/public/lessonseries/${id}/timeslots`)).json()) as {
    id: string; courtName: string;
  }[];
  const byCourt = (label: string) => timeslots.find((t) => t.courtName === uniqueCourt(label))!.id;
  return { id, startDate, kidsSlot: byCourt("Kids"), adultSlot: byCourt("Adult"), openSlot: byCourt("Open"), kidName: "Kleuter Demo", adultName: "Volwassene Demo" };
}

async function enrollApi(
  request: APIRequestContext,
  fx: SeriesFixture,
  firstName: string,
  lastName: string,
  age: number,
  slotIds: string[],
): Promise<void> {
  const response = await publicRequest(request, "post", `/public/lessonseries/${fx.id}/enroll`, {
    data: {
      studentName: `${firstName} ${lastName}`, studentEmail: `${firstName.toLowerCase()}.${RUN_ID}@e2e.test`, studentPhone: "0470123456",
      dateOfBirth: birthDateForAge(age, fx.startDate), enrollmentType: "solo", maxGroupSize: 4,
      timeSlotPreferences: slotIds.map((id) => ({ weeklyTemplateEntryId: id, preference: 1 })), responses: [],
    },
  });
  expect(response.ok(), `Inschrijven ${firstName} faalde: ${await response.text()}`).toBeTruthy();
}

async function planning(request: APIRequestContext, auth: LoginResult, id: string) {
  const response = await request.get(`${API_URL}/lessonseries/${id}/planning`, { headers: authHeaders(auth) });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as {
    timeSlots: { id: string; minAge?: number | null; maxAge?: number | null; courtName: string | null }[];
    enrollments: { id: string; studentName: string; age?: number | null }[];
    assignments: { id: string; timeSlotId: string; enrollmentId: string | null; groupId: string | null; status: string }[];
    conflicts?: { type: string; message: string }[];
  };
}

/** Alleen de tegel van een slot (op baannaam), voor assertions op de inhoud van dat ene slot. */
const tileOf = (page: Page, courtLabel: string) =>
  page.locator('[data-testid="slot-age-band"]').locator("xpath=ancestor::div[contains(@class,'absolute')][1]").filter({ hasText: uniqueCourt(courtLabel) });

test.describe("Live UI: leeftijdsgrenzen per weekslot", () => {
  let auth: LoginResult;
  let fx: SeriesFixture;

  test.beforeAll(async ({ request }) => {
    auth = await apiLogin(request);
    fx = await createAgeSeries(request, auth);
    await enrollApi(request, fx, "Kleuter", "Demo", 5, [fx.kidsSlot, fx.openSlot]);
    await enrollApi(request, fx, "Volwassene", "Demo", 35, [fx.adultSlot, fx.openSlot]);
    const generated = await request.post(`${API_URL}/lessonseries/${fx.id}/planning/generate?force=true`, { headers: authHeaders(auth), data: {} });
    expect(generated.ok(), "Planning genereren faalde").toBeTruthy();
  });

  test.beforeEach(async ({ page }) => {
    await loginUi(page, auth);
    await page.setViewportSize({ width: 1500, height: 1100 });
  });

  test("de planner zet elke deelnemer op een slot dat bij de leeftijd past", async ({ request }) => {
    const pl = await planning(request, auth, fx.id);
    const slotOf = (name: string) => {
      const enrollment = pl.enrollments.find((e) => e.studentName === name)!;
      return pl.assignments.find((a) => a.enrollmentId === enrollment.id)?.timeSlotId;
    };
    expect(slotOf(fx.kidName)).toBeDefined();
    expect([fx.kidsSlot, fx.openSlot]).toContain(slotOf(fx.kidName));
    expect([fx.adultSlot, fx.openSlot]).toContain(slotOf(fx.adultName));
    expect(pl.conflicts ?? []).toHaveLength(0);
  });

  test("planning: de band, de tint en de legenda tonen de leeftijdsgroepen", async ({ page }) => {
    await page.goto(`/dashboard/lessons/${fx.id}/planning`);
    await expect(bands(page).filter({ hasText: "3–6 jaar" })).toHaveCount(1);
    await expect(bands(page).filter({ hasText: "16+ jaar" })).toHaveCount(1);
    await expect(bands(page).filter({ hasText: "Iedereen" })).toHaveCount(1);
    for (const label of ["Andere leeftijd", "Iedereen"]) await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    // Het kind staat op een slot met de band 3–6 of Iedereen, nooit op het volwassenenslot.
    await expect(tileOf(page, "Adult")).not.toContainText("Kleuter D.");
  });

  test("lesmomenten op de detailpagina tonen dezelfde tegel met de leeftijdsband", async ({ page }) => {
    await page.goto(`/dashboard/lessons/${fx.id}`);
    // Week 1 heeft enkel de zondag (de reeks start op een zondag): het volwassenenslot en het open slot.
    await expect(bands(page).filter({ hasText: "16+ jaar" }).first()).toBeVisible();
    await expect(bands(page).filter({ hasText: "Iedereen" }).first()).toBeVisible();
    await expect(page.getByText("Andere leeftijd", { exact: true })).toBeVisible();
    // Week 2 heeft ook de zaterdag met het jeugdslot.
    await page.locator("button:has(svg.lucide-chevron-right)").first().click();
    await expect(bands(page).filter({ hasText: "3–6 jaar" }).first()).toBeVisible();
    await expect(page.getByText("Andere leeftijd", { exact: true })).toBeVisible();
    // Geen planningstatus en geen spelers op een lesmoment.
    await expect(page.locator('[data-testid="slot-person"]:visible')).toHaveCount(0);
  });

  test("weekslot toevoegen: ongeldige leeftijd wordt geweigerd en een geldige komt op het slot", async ({ page, request }) => {
    await page.goto(`/dashboard/lessons/${fx.id}/planning`);
    await page.getByRole("button", { name: "Weekslot toevoegen" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Weekslot toevoegen" });
    await dialog.getByPlaceholder("Baan 1").fill(uniqueCourt("Tieners"));

    // Minimum boven maximum.
    await dialog.locator("#week-slot-age-min").fill("9");
    await dialog.locator("#week-slot-age-max").fill("5");
    await expect(dialog.getByRole("alert")).toContainText("minimumleeftijd");
    await expect(dialog.getByRole("button", { name: "Toevoegen" })).toBeDisabled();

    // Maximum boven de leeftijdsgrens van de reeks (3 tot 99).
    await dialog.locator("#week-slot-age-min").fill("10");
    await dialog.locator("#week-slot-age-max").fill("120");
    await expect(dialog.getByRole("alert")).toContainText("hoogstens 99");

    // Geldig: 10 tot en met 17.
    await dialog.locator("#week-slot-age-max").fill("17");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Toevoegen" }).click();
    await expect(dialog).toBeHidden();

    await expect(bands(page).filter({ hasText: "10–17 jaar" })).toHaveCount(1);
    const pl = await planning(request, auth, fx.id);
    const added = pl.timeSlots.find((t) => t.courtName === uniqueCourt("Tieners"));
    expect(added).toMatchObject({ minAge: 10, maxAge: 17 });
  });

  test("inplannen: een slot buiten de leeftijd is niet kiesbaar en een passend slot wel", async ({ page, request }) => {
    await enrollApi(request, fx, "Tiener", "Demo", 15, [fx.openSlot]);
    await page.goto(`/dashboard/lessons/${fx.id}/planning`);

    await page.getByRole("button", { name: "Inplannen" }).first().click();
    await expect(page.getByText("Kies een tijdslot voor Tiener Demo")).toBeVisible();
    // 3–6 jaar en 16+ passen niet voor een tiener van 15: niet klikbaar en gedimd.
    await expect(tileOf(page, "Kids")).toHaveClass(/cursor-not-allowed/);
    await expect(tileOf(page, "Adult")).toHaveClass(/cursor-not-allowed/);
    await expect(tileOf(page, "Open")).toHaveClass(/cursor-pointer/);

    // Via de API is een verkeerd slot ook een harde 400 met uitleg, mét "toch inplannen".
    const pl = await planning(request, auth, fx.id);
    const teenId = pl.enrollments.find((e) => e.studentName === "Tiener Demo")!.id;
    const wrong = await request.post(`${API_URL}/lessonseries/${fx.id}/planning/assignments`, {
      headers: authHeaders(auth),
      data: { enrollmentId: teenId, weeklyTemplateEntryId: fx.kidsSlot, acknowledgeExceedsMaxGroupSize: true },
    });
    expect(wrong.status()).toBe(400);
    expect(await wrong.text()).toContain("past niet bij dit tijdslot");

    // Het passende slot kiezen plant de tiener in.
    await tileOf(page, "Open").click();
    await expect(tileOf(page, "Open")).toContainText("Tiener D.");
  });

  test("een slot aanpassen zodat iemand niet meer past geeft een melding bovenaan", async ({ page, request }) => {
    await page.goto(`/dashboard/lessons/${fx.id}/planning`);
    await tileOf(page, "Adult").click();
    await page.getByRole("button", { name: "Weekslot aanpassen" }).click();
    const dialog = page.getByRole("dialog", { name: "Weekslot aanpassen" });
    await dialog.locator("#week-slot-age-min").fill("3");
    await dialog.locator("#week-slot-age-max").fill("12");
    await dialog.getByRole("button", { name: "Opslaan" }).click();
    // Er staat iemand op dit slot: eerst bevestigen.
    await page.getByRole("button", { name: "Ja, aanpassen" }).click();

    const banner = page.getByRole("alert").filter({ hasText: "staat op een tijdslot waar de leeftijd niet bij past" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Volwassene Demo (35 jaar) staat op een tijdslot voor 3 tot 12 jaar.");
    const pl = await planning(request, auth, fx.id);
    expect((pl.conflicts ?? []).some((c) => c.type === "age_outside_slot")).toBeTruthy();

    // Terugzetten: de melding verdwijnt weer.
    await tileOf(page, "Adult").click();
    await page.getByRole("button", { name: "Weekslot aanpassen" }).click();
    const again = page.getByRole("dialog", { name: "Weekslot aanpassen" });
    await again.locator("#week-slot-age-min").fill("16");
    await again.locator("#week-slot-age-max").fill("");
    await again.getByRole("button", { name: "Opslaan" }).click();
    await page.getByRole("button", { name: "Ja, aanpassen" }).click();
    await expect(banner).toBeHidden();
  });

  test("publiek formulier: tijdvakken buiten je leeftijd staan grijs en een passende keuze schrijft in", async ({ page, request }) => {
    await gotoPublic(page, `/enroll/${fx.id}`);
    const inputs = page.locator('input[type="text"]');
    await inputs.nth(0).fill("Publiek");
    await inputs.nth(1).fill("Kind");
    await page.locator('input[type="email"]').fill(`publiek.${RUN_ID}@e2e.test`);
    await page.locator('input[type="tel"]').fill("0470 12 34 56");
    const dob = page.getByLabel(/geboortedatum/i).first();
    await dob.fill(birthDateForAge(8, fx.startDate));
    await answerNotTogether(page);

    // Een kind van 8: 16+, 3–6 en het tienerslot 10–17 (eerder toegevoegd) zijn grijs, het open slot niet.
    const notForAge = page.getByTestId("slot-not-for-age");
    await expect(notForAge).toHaveCount(3);
    await expect(notForAge.filter({ hasText: "16+ jaar" })).toHaveCount(1);
    await expect(notForAge.filter({ hasText: "3–6 jaar" })).toHaveCount(1);
    await expect(notForAge.filter({ hasText: "10–17 jaar" })).toHaveCount(1);

    // Als iemand van 35 zijn het jeugd- en het tienerslot grijs en het volwassenenslot kiesbaar.
    await dob.fill(birthDateForAge(35, fx.startDate));
    await expect(notForAge).toHaveCount(2);
    await expect(notForAge.filter({ hasText: "16+ jaar" })).toHaveCount(0);
    await expect(page.getByRole("radio", { name: /Beschikbaar — Zondag 10:00/ }).first()).toBeAttached();

    // Terug naar een volwassene die het open slot kiest en zich inschrijft.
    await page.getByRole("radio", { name: /Beschikbaar — Zondag 12:00/ }).first().check({ force: true });
    await page.getByRole("button", { name: "Inschrijven", exact: true }).click();
    await expect.poll(async () => {
      const response = await request.get(`${API_URL}/lessonseries/${fx.id}/enrollments`, { headers: authHeaders(auth) });
      const list = (await response.json()) as { studentName: string }[];
      return list.some((e) => e.studentName === "Publiek Kind");
    }, { timeout: 30_000 }).toBeTruthy();
  });

  test("mobiel: de planning toont kaarten met de leeftijdsband zonder horizontale scroll", async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 900 });
    await page.goto(`/dashboard/lessons/${fx.id}/planning`);
    await expect(bands(page).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("een geboortedatum aanpassen zodat iemand niet meer op zijn slot past geeft een melding", async ({ page, request }) => {
    // Zet de kleuter eerst op het jeugdslot (3–6 jaar).
    const before = await planning(request, auth, fx.id);
    const kid = before.enrollments.find((e) => e.studentName === fx.kidName)!;
    const placement = before.assignments.find((a) => a.enrollmentId === kid.id)!;
    const move = await request.put(`${API_URL}/lessonseries/${fx.id}/planning/assignments/${placement.id}`, {
      headers: authHeaders(auth), data: { weeklyTemplateEntryId: fx.kidsSlot },
    });
    expect(move.ok(), `Verplaatsen faalde: ${await move.text()}`).toBeTruthy();

    // Admin past de geboortedatum aan naar iemand van 40.
    await page.goto(`/dashboard/lessons/${fx.id}`);
    await page.getByRole("button", { name: `Acties voor inschrijving van ${fx.kidName}` }).click();
    await page.getByRole("button", { name: "Inschrijving aanpassen", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Inschrijving aanpassen" });
    await dialog.locator('input[type="date"]').fill(birthDateForAge(40, fx.startDate));
    await dialog.getByRole("button", { name: "Opslaan" }).click();
    await expect(dialog).toBeHidden();

    await page.goto(`/dashboard/lessons/${fx.id}/planning`);
    const banner = page.getByRole("alert").filter({ hasText: "staat op een tijdslot waar de leeftijd niet bij past" });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Kleuter Demo (40 jaar) staat op een tijdslot voor 3 tot 6 jaar.");
  });

  test("een groep van ouder en kind kan enkel op een slot dat voor allebei past", async ({ request }) => {
    const group = (slotIds: string[], last: string) => ({
      studentName: `Ouder ${last}`, studentEmail: `ouder.${last.toLowerCase()}.${RUN_ID}@e2e.test`, studentPhone: "0470123456",
      dateOfBirth: birthDateForAge(38, fx.startDate), enrollmentType: "group", maxGroupSize: 2,
      groupMembers: [{ studentName: `Kind ${last}`, dateOfBirth: birthDateForAge(5, fx.startDate), responses: [] }],
      timeSlotPreferences: slotIds.map((id) => ({ weeklyTemplateEntryId: id, preference: 1 })), responses: [],
    });
    // Het jeugdslot (3–6) past voor het kind, niet voor de ouder: de hele groep wordt geweigerd.
    const wrong = await publicRequest(request, "post", `/public/lessonseries/${fx.id}/enroll`, { data: group([fx.kidsSlot, fx.openSlot], "Fout") });
    expect(wrong.status()).toBe(400);
    expect(await wrong.text()).toMatch(/jaar/);
    // Enkel het open slot: akkoord.
    const right = await publicRequest(request, "post", `/public/lessonseries/${fx.id}/enroll`, { data: group([fx.openSlot], "Goed") });
    expect(right.ok(), `Groep op het open slot faalde: ${await right.text()}`).toBeTruthy();
  });

  test("wizard: standaardleeftijd, slot aanpassen in de popover en aanmaken slaat de leeftijden op", async ({ page, request }) => {
    const name = `E2E Wizard Leeftijd ${RUN_ID}`;
    await page.goto("/dashboard/lessons/new");
    await page.getByPlaceholder("Voorjaarslessen 2026").fill(name);
    await page.locator('input[name="price"]').fill("100");
    await page.locator('input[name="maxRegistrations"]').fill("40");
    await page.locator("button").filter({ hasText: "Kies een tennisclub" }).click();
    await page.getByRole("option").first().click();

    const pick = async (date: Date) => {
      await page.getByRole("button", { name: "Kies een datum" }).nth(0).click();
      const popover = page.locator("[data-radix-popper-content-wrapper]").last();
      await popover.locator("select").nth(0).selectOption(String(date.getMonth()));
      await popover.locator("select").nth(1).selectOption(String(date.getFullYear()));
      await popover.getByRole("button", { name: dutchDateName(date) }).click();
    };
    await pick(inDays(30));
    await pick(inDays(58));
    await pick(inDays(20));
    await page.getByRole("button", { name: "Volgende" }).click();

    // Stap 2: sjabloon Wit, een slot op dinsdag; sjabloon Geel, een slot op woensdag.
    await expect(page.getByText("Nieuwe sloten")).toBeVisible();
    await page.getByTestId("age-preset-white").click();
    const grid = page.locator('[style*="60px repeat(7, 1fr)"]').last();
    await grid.locator("> div").nth(2).click({ position: { x: 50, y: 330 } });
    await page.getByTestId("age-preset-yellow").click();
    await grid.locator("> div").nth(3).click({ position: { x: 50, y: 330 } });
    const slotTiles = page.locator("div[data-slot-id]");
    await expect(slotTiles).toHaveCount(2);
    await expect(slotTiles.nth(0)).toContainText("3–5 jaar");
    await expect(slotTiles.nth(1)).toContainText("12+ jaar");

    // Het eerste slot aanpassen in de popover: 5 tot en met 8 jaar.
    await slotTiles.nth(0).click();
    await page.locator("#popover-slot-age-min").fill("5");
    await page.locator("#popover-slot-age-max").fill("8");
    await page.getByRole("button", { name: "Slot opslaan" }).click();
    await expect(slotTiles.nth(0)).toContainText("5–8 jaar");

    // Stap 3 toont dezelfde kaarten, en aanmaken slaat de leeftijden op.
    await page.getByRole("button", { name: "Volgende" }).click();
    await expect(bands(page).filter({ hasText: "5–8 jaar" }).first()).toBeVisible();
    await expect(bands(page).filter({ hasText: "12+ jaar" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Lesreeks aanmaken" }).click();
    await page.waitForURL(/\/dashboard\/lessons$/, { timeout: 30_000 });

    const list = (await (await request.get(`${API_URL}/lessonseries`, { headers: authHeaders(auth) })).json()) as { id: string; name: string }[];
    const created = list.find((x) => x.name === name);
    expect(created, "De wizard-reeks staat niet in de lijst").toBeDefined();
    const detail = (await (await request.get(`${API_URL}/lessonseries/${created!.id}`, { headers: authHeaders(auth) })).json()) as {
      weeklyTemplate: { dayOfWeek: number; minAge: number | null; maxAge: number | null }[];
    };
    const ages = detail.weeklyTemplate.map((w) => [w.minAge, w.maxAge]);
    expect(ages).toContainEqual([5, 8]);
    expect(ages).toContainEqual([16, null]);
  });
});
