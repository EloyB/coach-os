import { test, expect, type Page } from "@playwright/test";
import type { EnrollmentFormDto, SubmitEnrollmentRequest } from "@/lib/api/enrollments";
import type { PublicTermsDto } from "@/lib/api/organizationTerms";
import {
  API_URL, TEST_PUBLIC_SERIES, WIZARD_TITLE, answerNotTogether, completeToLastStep, fillLeader, goNext, mockApi,
  nextButton, submitButton, wizardTitle,
} from "./helpers";

// De wizard van het publieke inschrijfformulier van een lessenreeks: stappen, validatie per stap, navigatie.

const SERIES_ID = "66666666-6666-6666-6666-666666666666";

const SLOTS = [
  { id: "aaaaaaaa-0000-0000-0000-000000000001", dayOfWeek: 0, startTime: "10:00", endTime: "11:00", courtName: "Court A", maxStudents: 4 },
  { id: "aaaaaaaa-0000-0000-0000-000000000002", dayOfWeek: 1, startTime: "10:00", endTime: "11:00", courtName: "Court A", maxStudents: 4 },
];

const GENERAL_FORM: EnrollmentFormDto = {
  id: "bbbbbbbb-0000-0000-0000-000000000009",
  lessonSeriesId: SERIES_ID,
  fields: [{ id: "aaaaaaaa-0000-0000-0000-0000000000f9", label: "Hoe heb je ons gevonden?", type: 1, isRequired: true, scope: 1, order: 0, options: null }],
};

const TERMS: PublicTermsDto = {
  versionId: "cccccccc-0000-0000-0000-000000000001",
  organizationName: "TC De Aces",
  type: "link",
  url: "https://deaces.be/voorwaarden",
  content: null,
};

async function arrange(
  page: Page,
  o: { series?: Record<string, unknown>; slots?: unknown[]; form?: EnrollmentFormDto | null } = {}
) {
  await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}`, { ...TEST_PUBLIC_SERIES, ...o.series });
  if (o.form) await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}/form`, o.form);
  else await mockApi(page, "GET", `/public/lessonseries/${SERIES_ID}/form`, null, 204);
  await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}/timeslots`, (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(o.slots ?? []) }));

  const submitted: { bodies: SubmitEnrollmentRequest[] } = { bodies: [] };
  await page.route(`${API_URL}/public/lessonseries/${SERIES_ID}/enroll`, (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submitted.bodies.push(route.request().postDataJSON() as SubmitEnrollmentRequest);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify("enrollment-id") });
  });
  await page.goto(`/enroll/${SERIES_ID}`);
  await expect(wizardTitle(page)).toBeVisible();
  return submitted;
}

const stepBar = (page: Page) => page.getByRole("navigation", { name: "Voortgang van de inschrijving" }).getByRole("listitem");

test.describe("Inschrijfwizard: stappen", () => {
  test("toont alle stappen als er groepen, een keuze en tijdsloten zijn", async ({ page }) => {
    await arrange(page, { slots: SLOTS });

    await expect(stepBar(page)).toHaveText(["1. Gegevens", "2. Mede-spelers", "3. Met hoeveel?", "4. Beschikbaarheid"]);
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.you);
  });

  test("zonder tijdsloten valt 'Beschikbaarheid' weg", async ({ page }) => {
    await arrange(page);

    await expect(stepBar(page)).toHaveText(["1. Gegevens", "2. Mede-spelers", "3. Met hoeveel?"]);
  });

  test("een reeks zonder groepen heeft geen 'Mede-spelers'", async ({ page }) => {
    await arrange(page, { series: { allowGroupEnrollment: false }, slots: SLOTS });

    await expect(stepBar(page)).toHaveText(["1. Gegevens", "2. Met hoeveel?", "3. Beschikbaarheid"]);
  });

  test("een reeks met maximum 1 zonder algemene vragen heeft geen 'Met hoeveel?'", async ({ page }) => {
    await arrange(page, { series: { maxGroupSize: 1 }, slots: SLOTS });

    await expect(stepBar(page)).toHaveText(["1. Gegevens", "2. Mede-spelers", "3. Beschikbaarheid"]);
  });

  test("algemene vragen houden 'Met hoeveel?' open, ook bij maximum 1 (zonder de keuze zelf)", async ({ page }) => {
    await arrange(page, { series: { maxGroupSize: 1 }, form: GENERAL_FORM });

    await expect(stepBar(page)).toHaveText(["1. Gegevens", "2. Mede-spelers", "3. Met hoeveel?"]);
    await fillLeader(page);
    await goNext(page);
    await goNext(page);
    await expect(page.getByRole("heading", { name: "Over deze inschrijving" })).toBeVisible();
    await expect(page.getByText("Samen met andere spelers?")).toHaveCount(0);
  });

  // App-bug (zie ook de test hieronder): de algemene vraag is hier verplicht, zodat "Volgende" naar de laatste stap
  // niet vanzelf versturen kan.
  test("een reeks met één stap heeft meteen 'Inschrijven' en geen 'Volgende'", async ({ page }) => {
    await arrange(page, { series: { allowGroupEnrollment: false, maxGroupSize: 1 } });

    await expect(stepBar(page)).toHaveText(["1. Gegevens"]);
    await expect(submitButton(page)).toBeVisible();
    await expect(nextButton(page)).toHaveCount(0);
  });
});

test.describe("Inschrijfwizard: navigatie en validatie", () => {
  test("'Volgende' met lege verplichte velden blijft op stap 1 en verstuurt niets", async ({ page }) => {
    const submitted = await arrange(page);
    const posts: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST") posts.push(request.url());
    });

    await nextButton(page).click();

    await expect(page.getByText("Voornaam is verplicht")).toBeVisible();
    await expect(page.getByText("Achternaam is verplicht")).toBeVisible();
    await expect(page.getByText("E-mailadres is verplicht")).toBeVisible();
    await expect(page.getByText("Telefoonnummer is verplicht")).toBeVisible();
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.you);
    expect(posts).toEqual([]);
    expect(submitted.bodies).toEqual([]);
  });

  test("'Volgende' valideert enkel de huidige stap: een fout in een latere stap hindert niet", async ({ page }) => {
    await arrange(page);
    await fillLeader(page);
    await goNext(page);
    await page.getByRole("button", { name: "Nog iemand inschrijven" }).click();

    // De extra persoon is leeg: stap 2 blokkeert, met de fout van die stap.
    await nextButton(page).click();
    await expect(page.getByText("Naam is verplicht")).toBeVisible();
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.people);
  });

  test("terug en vooruit behoudt de ingevulde gegevens", async ({ page }) => {
    await arrange(page);
    await fillLeader(page, { firstName: "Els", lastName: "Peeters" });
    await goNext(page);
    await page.getByRole("button", { name: "Nog iemand inschrijven" }).click();
    await page.getByPlaceholder("Naam").fill("Lotte Peeters");
    await page.getByLabel(/geboortedatum 1/i).fill("2015-03-04");
    await goNext(page);
    await page.getByRole("radiogroup", { name: "Samen met andere spelers?" }).getByText("Tot 3 personen").click();

    const back = page.getByRole("button", { name: "Terug", exact: true });
    await back.click();
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.people);
    await expect(page.getByPlaceholder("Naam")).toHaveValue("Lotte Peeters");
    await expect(page.getByLabel(/geboortedatum 1/i)).toHaveValue("2015-03-04");
    await back.click();
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.you);
    await expect(page.locator('input[type="text"]').first()).toHaveValue("Els");
    await expect(page.locator('input[type="email"]')).toHaveValue("els@example.com");

    // De gekozen keuze telt nog: de samenvattende zin op stap 2 noemt het maximum.
    await goNext(page);
    await expect(page.locator("p[aria-live='polite']")).toHaveText("Je schrijft 2 personen in. In jullie les mogen er maximaal 3 zitten.");
  });

  test("een afgeronde stap in de balk aanklikken gaat terug", async ({ page }) => {
    await arrange(page);
    await fillLeader(page);
    await goNext(page);
    await goNext(page);
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.together);

    // Enkel afgeronde stappen zijn knoppen; de huidige en komende niet.
    await expect(page.getByRole("button", { name: "Terug naar stap 3, Met hoeveel?" })).toHaveCount(0);
    await page.getByRole("button", { name: "Terug naar stap 1, Gegevens" }).click();

    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.you);
    await expect(page.locator('input[type="email"]')).toHaveValue("els@example.com");
    await expect(page.getByRole("button", { name: /^Terug naar stap/ })).toHaveCount(0);
  });

  // App-bug: "Volgende" naar de laatste stap verstuurt de inschrijving meteen als alles al geldig is. Dezelfde <button>
  // wisselt in de render van type="button" naar type="submit" nog voor de klik zijn standaardactie uitvoert.
  test("'Volgende' naar de laatste stap verstuurt niets", async ({ page }) => {
    const submitted = await arrange(page, { series: { maxGroupSize: 1 } });
    await fillLeader(page);

    await nextButton(page).click();

    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.people);
    await expect(submitButton(page)).toBeVisible();
    expect(submitted.bodies).toEqual([]);
  });

  // App-bug: het formulier heeft op een tussenstap geen verzendknop, dus doet Enter in een veld niets (de browser
  // verstuurt een formulier met meerdere velden zonder submit-knop niet impliciet). Verwacht: Enter = "Volgende".
  test("Enter in een veld op stap 1 gaat naar stap 2 en verstuurt niets", async ({ page }) => {
    const submitted = await arrange(page);
    await fillLeader(page);

    await page.locator('input[type="email"]').press("Enter");

    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.people);
    expect(submitted.bodies).toEqual([]);
  });

  test("een prijsoptie niet gekozen blokkeert stap 1", async ({ page }) => {
    await arrange(page, {
      series: {
        priceOptions: [
          { id: "dddddddd-0000-0000-0000-000000000001", label: "Volwassenen", description: null, totalPrice: 150, sortOrder: 0, reusableKey: null, isPublic: true },
          { id: "dddddddd-0000-0000-0000-000000000002", label: "Jeugd", description: null, totalPrice: 100, sortOrder: 1, reusableKey: null, isPublic: true },
        ],
      },
    });
    await fillLeader(page);

    await nextButton(page).click();
    await expect(page.getByText("Kies een prijsoptie om verder te gaan.")).toBeVisible();
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.you);

    await page.getByRole("radio", { name: /Volwassenen/ }).check();
    await expect(page.getByText("Kies een prijsoptie om verder te gaan.")).toHaveCount(0);
    await goNext(page);
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.people);
  });
});

test.describe("Inschrijfwizard: laatste stap en voorwaarden", () => {
  test("'Inschrijven' en het voorwaarden-vinkje staan enkel op de laatste stap; zonder vinkje wordt niets verstuurd", async ({ page }) => {
    const submitted = await arrange(page, { series: { terms: TERMS } });
    const checkbox = page.getByRole("checkbox", { name: /Ik ga akkoord met de algemene voorwaarden/ });
    const confirmation = page.getByText("Je ontvangt een bevestiging per e-mail");

    // Tussenstappen: geen verzendknop, geen vinkje, geen bevestigingszin en geen juridische links.
    await fillLeader(page);
    for (let i = 0; i < 2; i++) {
      await expect(submitButton(page)).toHaveCount(0);
      await expect(checkbox).toHaveCount(0);
      await expect(confirmation).toHaveCount(0);
      await expect(page.getByRole("link", { name: "privacyverklaring" })).toHaveCount(0);
      await goNext(page);
    }

    // Laatste stap: alles staat er.
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.together);
    await expect(nextButton(page)).toHaveCount(0);
    await expect(submitButton(page)).toBeVisible();
    await expect(checkbox).toBeVisible();
    await expect(confirmation).toBeVisible();
    await expect(page.getByRole("link", { name: "privacyverklaring" })).toBeVisible();

    await answerNotTogether(page);
    await submitButton(page).click();
    await expect(page.getByText("Ga akkoord met de algemene voorwaarden om je in te schrijven.")).toBeVisible();
    expect(submitted.bodies).toEqual([]);

    await checkbox.check();
    await submitButton(page).click();
    await expect.poll(() => submitted.bodies.length).toBe(1);
    expect(submitted.bodies[0].acceptedTermsVersionId).toBe(TERMS.versionId);
  });
});

test.describe("Inschrijfwizard: gsm-breedte", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("toont 'Stap 1 van N' en loopt niet horizontaal", async ({ page }) => {
    await arrange(page, { slots: SLOTS });

    await expect(page.getByText("Stap 1 van 4")).toBeVisible();
    const overflows = () =>
      page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(await overflows()).toBe(false);

    await fillLeader(page);
    await completeToLastStep(page);
    await expect(page.getByText("Stap 4 van 4")).toBeVisible();
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.availability);
    expect(await overflows()).toBe(false);
  });
});
