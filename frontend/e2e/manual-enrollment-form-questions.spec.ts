import { test, expect, type Page } from "@playwright/test";
import type { CreateManualEnrollmentRequest, EnrollmentFormDto, LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";
import { loginViaStorage, mockAllDashboardApis, mockApi, TEST_SERIES } from "./helpers";

// Manueel inschrijven en een lid toevoegen: de extra vragen van het inschrijfformulier staan in het venster en hun
// antwoorden gaan mee. Zonder dit gaf een reeks met een verplichte vraag altijd een 400.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";
const GROUP_ID = "77777777-7777-7777-7777-777777777777";
const PER_PLAYER = "aaaaaaaa-0000-0000-0000-0000000000c1";
const GENERAL = "aaaaaaaa-0000-0000-0000-0000000000c2";

const FORM: EnrollmentFormDto = {
  id: "bbbbbbbb-0000-0000-0000-0000000000c1",
  lessonSeriesId: SERIES_ID,
  fields: [
    { id: PER_PLAYER, label: "Ervaring", type: 1, isRequired: true, scope: 0, order: 0, options: null },
    { id: GENERAL, label: "Hoe gevonden?", type: 1, isRequired: false, scope: 1, order: 1, options: null },
  ],
};

const LEADER: LessonSeriesEnrollmentDto = {
  id: "cccccccc-0000-0000-0000-0000000000c1", studentName: "Leider Peeters", studentEmail: null, studentPhone: "0470000000",
  contactEmail: "leider@example.test", hasOwnEmail: false, status: "Pending", enrolledAt: "2026-11-01T10:00:00Z", notes: null,
  dateOfBirth: "1985-01-01", category: 1, categoryLabel: "Volwassenen", enrollmentGroupId: GROUP_ID, isGroupLeader: true,
  isOpenToGrouping: false, selectedPriceOptionId: null, paymentMethod: null, paymentStatus: null, paymentAmount: null,
  paidAt: null, molliePaymentId: null, isAwaitingConfirmation: false, formResponses: [],
};

async function arrange(page: Page, enrollments: LessonSeriesEnrollmentDto[] = []) {
  await loginViaStorage(page);
  // Vangnet eerst (latere mocks winnen): een niet-gemockte call zou een 401 geven en naar /login sturen.
  await page.route("http://localhost:5142/api/**", (route) => route.fulfill({ json: [] }));
  await mockAllDashboardApis(page);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/prices`, []);
  await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}/form`, FORM);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/enrollments`, enrollments);

  const sent: { solo?: CreateManualEnrollmentRequest; member?: CreateManualEnrollmentRequest } = {};
  await page.route(`**/lessonseries/${SERIES_ID}/enrollments/manual`, (route) => {
    sent.solo = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: "new-id" });
  });
  await page.route(`**/lessonseries/${SERIES_ID}/enrollment-groups/${GROUP_ID}/members`, (route) => {
    sent.member = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: "new-member-id" });
  });
  return sent;
}

async function fillPerson(dialog: ReturnType<Page["getByRole"]>) {
  await dialog.getByLabel("Naam deelnemer").fill("Lars Peeters");
  await dialog.getByLabel("E-mailadres").fill("lars@example.test");
  await dialog.getByLabel("Telefoonnummer").fill("0470000000");
  await dialog.getByLabel("Geboortedatum").fill("2000-01-01");
}

test("manueel inschrijven toont de vragen van de reeks en stuurt de antwoorden mee", async ({ page }) => {
  const sent = await arrange(page);
  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByRole("button", { name: "Manueel toevoegen" }).first().click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Ervaring")).toBeVisible();
  await expect(dialog.getByText("Hoe gevonden?")).toBeVisible();
  await fillPerson(dialog);
  await dialog.getByLabel(/Ervaring/).fill("Gevorderd");
  await dialog.getByLabel(/Hoe gevonden\?/).fill("Via de club");
  await dialog.getByRole("button", { name: "Inschrijven" }).click();

  await expect.poll(() => sent.solo?.responses).toEqual([
    { formFieldId: PER_PLAYER, value: "Gevorderd" },
    { formFieldId: GENERAL, value: "Via de club" },
  ]);
});

test("een verplichte vraag moet ingevuld zijn voor het venster verstuurt", async ({ page }) => {
  const sent = await arrange(page);
  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByRole("button", { name: "Manueel toevoegen" }).first().click();

  const dialog = page.getByRole("dialog");
  await fillPerson(dialog);
  await dialog.getByRole("button", { name: "Inschrijven" }).click();

  await expect(dialog.getByLabel(/Ervaring/)).toHaveJSProperty("validity.valueMissing", true);
  expect(sent.solo).toBeUndefined();
});

test("een lege optionele vraag wordt niet meegestuurd", async ({ page }) => {
  const sent = await arrange(page);
  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByRole("button", { name: "Manueel toevoegen" }).first().click();

  const dialog = page.getByRole("dialog");
  await fillPerson(dialog);
  await dialog.getByLabel(/Ervaring/).fill("Beginner");
  await dialog.getByRole("button", { name: "Inschrijven" }).click();

  await expect.poll(() => sent.solo?.responses).toEqual([{ formFieldId: PER_PLAYER, value: "Beginner" }]);
});

test("een lid toevoegen aan een groep vraagt enkel de vragen per speler", async ({ page }) => {
  const sent = await arrange(page, [LEADER]);
  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByRole("button", { name: "Acties voor groep van Leider Peeters" }).click();
  await page.getByRole("button", { name: "Lid toevoegen" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Ervaring")).toBeVisible();
  await expect(dialog.getByText("Hoe gevonden?")).toHaveCount(0);
  await fillPerson(dialog);
  await dialog.getByLabel(/Ervaring/).fill("Beginner");
  await dialog.getByRole("button", { name: /Toevoegen|Lid toevoegen/ }).click();

  await expect.poll(() => sent.member?.responses).toEqual([{ formFieldId: PER_PLAYER, value: "Beginner" }]);
});
