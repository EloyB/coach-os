import { test, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import type { LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";
import type { LessonSeriePriceDto } from "@/lib/api/lessonSeriePrices";
import {
  API_URL,
  RUN_ID,
  apiLogin,
  authHeaders,
  futureDate,
  gotoPublic,
  loginUi,
  priceOption,
  publicRequest,
  type LoginResult,
} from "./live-helpers";

/**
 * Niet-publieke prijsoptie, de hele weg tegen de echte backend: instellen, publiek niet zichtbaar,
 * handmatig toekennen, alleen inplannen, bevestigen en betalen aan het afwijkende tarief.
 *
 * Eigen reeks per run, enkel fictieve gegevens. Het inplannen en het versturen van het voorstel
 * gaan via de API. Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot voor de pull request.
 */
const SHOTS = path.join(__dirname, "../../../pr-screenshots/verborgen-prijsoptie");
const MAILPIT = process.env.MAILPIT_BASE ?? "http://localhost:3001";
const SERIES_NAME = `Padel in groep ${RUN_ID}`;
const PLAYER = "Pieter Privé";
const EMAIL = "pieter.prive@example.test";
const ADMIN_ONLY = "Alleen voor beheerder (niet zichtbaar bij het inschrijven)";

test.use({ locale: "nl-BE" });

const jpeg = (name: string) =>
  ({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" }) as const;

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await target.screenshot(jpeg(name));
}

/** Enkel het bericht: de voettekst met het supportadres blijft buiten beeld. */
async function mailShot(page: Page, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  const footer = await page.getByText("Verstuurd door CoachOS").boundingBox();
  const width = page.viewportSize()!.width;
  await page.screenshot({ ...jpeg(name), clip: { x: 0, y: 0, width, height: footer!.y - 20 } });
}

let auth: LoginResult;
let seriesId: string;

async function api<T>(request: APIRequestContext, method: "get" | "post" | "put", url: string, data?: unknown): Promise<T> {
  const response = await request[method](`${API_URL}${url}`, { headers: authHeaders(auth), data });
  expect(response.ok(), `${method} ${url}: ${response.status()} ${await response.text()}`).toBeTruthy();
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** De HTML-weergave van de mail met dit onderwerp voor deze reeks, zodra ze er is. */
async function mailUrl(request: APIRequestContext, subject: string): Promise<string> {
  let id = "";
  await expect
    .poll(async () => {
      const found = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${EMAIL}`)}`);
      const { messages } = (await found.json()) as { messages: { ID: string; Subject: string }[] };
      id = messages.find((m) => m.Subject === `${subject}: ${SERIES_NAME}`)?.ID ?? "";
      return id;
    }, { timeout: 30_000 })
    .not.toBe("");
  return `${MAILPIT}/view/${id}.html`;
}

test.beforeAll(async ({ request }) => {
  // Een volledig rate-limitvenster wachten: de tests hiervoor hebben het net opgebruikt.
  await new Promise((resolve) => setTimeout(resolve, 61_000));
  auth = await apiLogin(request);
  const clubs = await api<{ id: string }[]>(request, "get", "/tennisclubs");
  const court = `Baan ${RUN_ID}`;
  seriesId = await api<string>(request, "post", "/lessonseries", {
    name: SERIES_NAME,
    description: "Lessen in groep van 3 of 4.",
    level: 1,
    price: 180,
    startDate: futureDate(1),
    endDate: futureDate(90),
    registrationDeadline: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
    maxRegistrations: 20,
    tennisClubId: clubs[0].id,
    // Solo staat publiek uit: de beheerder plant toch iemand alleen in.
    allowSoloEnrollment: false,
    allowGroupEnrollment: true,
    acceptOnlinePayment: false,
    acceptManualPayment: true,
    weeklyTemplate: [{ dayOfWeek: 2, startTime: "10:30", endTime: "12:00", courtName: court, maxStudents: 4 }],
    lessons: [{ date: futureDate(7), startTime: "10:30", endTime: "12:00", courtName: court, maxStudents: 4 }],
  });
  await api(request, "put", `/lessonseries/${seriesId}/prices`, { prices: [priceOption("Groep", 180, 0)] });
});

test("een niet-publiek tarief van instellen tot betalen", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await loginUi(page, auth);

  // 1-2. De beheerder voegt een tarief toe dat alleen voor de beheerder is.
  await page.goto(`/dashboard/lessons/${seriesId}`);
  await page.getByRole("button", { name: "Optie toevoegen" }).click();
  const addDialog = page.getByRole("dialog", { name: "Prijsoptie toevoegen" });
  await addDialog.locator('input:not([type="number"]):not([type="checkbox"])').fill("Privéles");
  await addDialog.locator('input[type="number"]').fill("420");
  await addDialog.getByLabel(ADMIN_ONLY).check();
  await shot(addDialog, "01-tarief-toevoegen-alleen-beheerder");
  await addDialog.getByRole("button", { name: "Toevoegen", exact: true }).click();
  await expect(page.getByText("Prijsopties opgeslagen")).toBeVisible();

  const section = page.locator("div.rounded-xl").filter({ has: page.getByRole("heading", { name: "Prijsopties" }) }).last();
  await expect(section.getByLabel(ADMIN_ONLY)).toHaveCount(2);
  await expect(section.getByLabel(ADMIN_ONLY).nth(0)).not.toBeChecked();
  await expect(section.getByLabel(ADMIN_ONLY).nth(1)).toBeChecked();
  await shot(section, "02-prijsopties-van-de-reeks");

  // 3. Publiek bestaat enkel het groepstarief; de server weigert het andere ook rechtstreeks.
  const prices = await api<LessonSeriePriceDto[]>(request, "get", `/lessonseries/${seriesId}/prices`);
  const hidden = prices.find((p) => !p.isPublic)!;
  await gotoPublic(page, `/enroll/${seriesId}`);
  await expect(page.getByRole("radio", { name: /Groep/ })).toBeVisible();
  await expect(page.getByText("Privéles")).toHaveCount(0);
  await shot(page, "03-publiek-formulier-zonder-privetarief");
  const slots = await api<{ weeklyTemplate: { id: string }[] }>(request, "get", `/lessonseries/${seriesId}`);
  const smuggled = await publicRequest(request, "post", `/public/lessonseries/${seriesId}/enroll`, {
    data: {
      studentName: "Emma Claes",
      studentEmail: "emma.claes@example.test",
      studentPhone: "0470 00 00 00",
      dateOfBirth: "1990-01-01",
      enrollmentType: "group",
      groupMembers: [{ studentName: "Noah Willems", dateOfBirth: "1990-01-01", responses: [] }],
      selectedPriceOptionId: hidden.id,
      timeSlotPreferences: [{ weeklyTemplateEntryId: slots.weeklyTemplate[0].id, preference: 1 }],
      responses: [],
    },
  });
  expect(smuggled.status()).toBe(400);
  expect(await smuggled.text()).toContain("prijsoptie is niet geldig");

  // 4. Handmatige inschrijving op het niet-publieke tarief.
  await page.goto(`/dashboard/lessons/${seriesId}`);
  await page.getByRole("button", { name: "Manueel toevoegen" }).first().click();
  const manual = page.getByRole("dialog");
  await manual.getByLabel("Naam deelnemer").fill(PLAYER);
  await manual.getByLabel("E-mailadres").fill(EMAIL);
  await manual.getByLabel("Telefoonnummer").fill("0470 55 66 77");
  await manual.getByLabel("Geboortedatum").fill("1988-04-12");
  await manual.getByLabel("Prijsoptie").selectOption(hidden.id);
  await expect(manual.getByLabel("Prijsoptie").locator("option:checked")).toHaveText("Privéles — €420 (niet publiek)");
  await shot(manual, "04-handmatige-inschrijving-met-privetarief");
  await manual.getByRole("button", { name: "Inschrijven" }).click();
  await expect(manual).toBeHidden();

  // 5. Bij de bestaande inschrijving is het tarief nog aanpasbaar, ook al is ze al "Confirmed".
  const openEdit = async () => {
    await page.getByRole("button", { name: `Acties voor inschrijving van ${PLAYER}` }).click();
    await page.getByRole("button", { name: "Inschrijving aanpassen", exact: true }).click();
    return page.getByRole("dialog");
  };
  const edit = await openEdit();
  await expect(edit.locator("select")).toHaveValue(hidden.id);
  await shot(edit, "05-bestaande-inschrijving-tarief-aanpasbaar");
  await edit.getByRole("button", { name: "Annuleren" }).click();

  // 6. Alleen in een tijdslot (via de API), als groep van 1.
  const enrollments = await api<LessonSeriesEnrollmentDto[]>(request, "get", `/lessonseries/${seriesId}/enrollments`);
  const player = enrollments.find((e) => e.studentName === PLAYER)!;
  expect(player.selectedPriceOptionId).toBe(hidden.id);
  await api(request, "post", `/lessonseries/${seriesId}/planning/generate?force=true`, {});
  await api(request, "post", `/lessonseries/${seriesId}/planning/assignments`, {
    enrollmentId: player.id,
    weeklyTemplateEntryId: slots.weeklyTemplate[0].id,
  });
  await page.setViewportSize({ width: 1900, height: 1000 });
  await page.goto(`/dashboard/lessons/${seriesId}/planning`);
  await page.getByRole("button", { name: /^Toegewezen/ }).click();
  await expect(page.getByText(PLAYER).first()).toBeVisible();
  await expect(page.getByText("1/4", { exact: true })).toHaveCount(2); // kalender en zijpaneel
  await shot(page, "06-alleen-ingepland");

  // 7. Het voorstel gaat de deur uit; de speler ziet het afwijkende bedrag.
  await api(request, "post", `/lessonseries/${seriesId}/planning/confirm`, {});
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(await mailUrl(request, "Bevestig je lesmoment"));
  const link = await page.locator('a[href*="/confirmation/"]').first().getAttribute("href");
  await mailShot(page, "07-voorstelmail");
  await page.setViewportSize({ width: 600, height: 900 });
  await gotoPublic(page, new URL(link!).pathname);
  await expect(page.getByText("€420.00")).toBeVisible();
  await shot(page, "08-bevestigingspagina-420-euro");

  // 8. Bevestigen met betaling aan de club.
  await page.getByRole("button", { name: "Bevestigen ✓" }).click();
  await page.getByRole("button", { name: /Cash/ }).click();
  await shot(page, "09-betaalmethode");
  await page.getByRole("button", { name: "Plek bevestigen ✓" }).click();
  await expect(page.getByRole("heading", { name: "Bedankt!" })).toBeVisible();
  await shot(page, "10-bevestigd");

  // 9. De mail na bevestigen vraagt hetzelfde bedrag.
  await page.goto(await mailUrl(request, "Plek gereserveerd"));
  await expect(page.getByText(/€\s?420,00/).first()).toBeVisible();
  await mailShot(page, "11-betaalmail-420-euro");

  // 10. Met een openstaande betaling ligt het tarief vast.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`/dashboard/lessons/${seriesId}`);
  const locked = await openEdit();
  await expect(locked.getByText(/Vergrendeld: er loopt een betaling/)).toBeVisible();
  await expect(locked.locator("select")).toHaveCount(0);
  await shot(locked, "12-tarief-vergrendeld");
});
