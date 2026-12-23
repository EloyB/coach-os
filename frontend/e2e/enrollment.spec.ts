import { test, expect } from "@playwright/test";
import { TEST_PUBLIC_SERIES, WIZARD_TITLE, completeToLastStep, fillLeader, goNext, nextButton, submitButton, wizardTitle } from "./helpers";

const seriesId = "66666666-6666-6666-6666-666666666666";
const API_BASE = "http://localhost:5142/api";

function mockPublicApi(
  page: import("@playwright/test").Page,
  method: string,
  path: string,
  response: unknown,
  status = 200
) {
  return page.route(`${API_BASE}${path}`, (route) => {
    if (route.request().method() === method.toUpperCase()) {
      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(response),
      });
    }
    return route.continue();
  });
}

test.describe("Public Enrollment", () => {
  test.beforeEach(async ({ page }) => {
    await mockPublicApi(
      page,
      "GET",
      `/public/lessonseries/${seriesId}/timeslots`,
      []
    );
  });

  test("loads public enrollment without sending an existing auth token", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("token", "token-from-other-organization");
      localStorage.setItem(
        "auth_user",
        JSON.stringify({
          email: "steve@example.be",
          role: "Admin",
          organizationId: "99999999-9999-9999-9999-999999999999",
        })
      );
    });

    const requestsWithAuthHeader: string[] = [];
    await page.route(`**/public/lessonseries/${seriesId}**`, (route) => {
      if (route.request().headers().authorization) {
        requestsWithAuthHeader.push(route.request().url());
      }

      const url = new URL(route.request().url());
      if (url.pathname.endsWith(`/public/lessonseries/${seriesId}`)) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(TEST_PUBLIC_SERIES),
        });
      }
      if (url.pathname.endsWith(`/public/lessonseries/${seriesId}/form`)) {
        return route.fulfill({
          status: 204,
          contentType: "application/json",
          body: JSON.stringify(null),
        });
      }
      if (url.pathname.endsWith(`/public/lessonseries/${seriesId}/timeslots`)) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify([]),
        });
      }
      return route.continue();
    });

    const formResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith(`/public/lessonseries/${seriesId}/form`);
    });
    const timeslotsResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith(`/public/lessonseries/${seriesId}/timeslots`);
    });

    await page.goto(`/enroll/${seriesId}`);
    await Promise.all([formResponse, timeslotsResponse]);

    await expect(page.getByText("Voorjaarslessen Beginners")).toBeVisible();
    expect(requestsWithAuthHeader).toEqual([]);
  });

  test("shows public lesson series info", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);

    await page.goto(`/enroll/${seriesId}`);

    await expect(page.getByText("Voorjaarslessen Beginners")).toBeVisible();
    await expect(page.getByText("TC De Aces")).toBeVisible();
  });

  test("shows enrollment form fields", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);

    await page.goto(`/enroll/${seriesId}`);

    await expect(page.getByText("Voornaam")).toBeVisible();
    await expect(page.getByText("Achternaam")).toBeVisible();
    await expect(page.getByText("E-mailadres")).toBeVisible();
    // Stap 1: nog geen verzendknop, die staat op de laatste stap.
    await expect(nextButton(page)).toBeVisible();
    await expect(submitButton(page)).toHaveCount(0);

    await fillLeader(page);
    await completeToLastStep(page);
    await expect(submitButton(page)).toBeVisible();
  });

  test("links to the player terms and privacy statement under the submit button", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);

    await page.goto(`/enroll/${seriesId}`);

    // De juridische links staan bij de verzendknop: pas op de laatste stap.
    await expect(page.getByRole("link", { name: "privacyverklaring" })).toHaveCount(0);
    await fillLeader(page);
    await completeToLastStep(page);

    await expect(
      page.getByRole("link", { name: "voorwaarden voor inschrijving" })
    ).toHaveAttribute("href", /\/spelersvoorwaarden$/);
    await expect(page.getByRole("link", { name: "privacyverklaring" })).toHaveAttribute(
      "href",
      /\/privacy$/
    );
  });

  test("submits enrollment successfully", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);
    await mockPublicApi(page, "POST", `/public/lessonseries/${seriesId}/enroll`, "enrollment-id-123");

    await page.goto(`/enroll/${seriesId}`);

    await fillLeader(page, { firstName: "Sophie", lastName: "De Vries", email: "sophie@example.be", dateOfBirth: "1990-05-12" });
    await completeToLastStep(page);
    await submitButton(page).click();

    await expect(page.getByText("Ingeschreven!")).toBeVisible();
  });

  test("shows error on failed enrollment", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);
    await mockPublicApi(page, "POST", `/public/lessonseries/${seriesId}/enroll`, "Inschrijving mislukt", 400);

    await page.goto(`/enroll/${seriesId}`);

    await fillLeader(page, { firstName: "Sophie", lastName: "De Vries", email: "sophie@example.be", dateOfBirth: "1990-05-12" });
    await completeToLastStep(page);
    await submitButton(page).click();

    await expect(page.getByText("Inschrijven mislukt.")).toBeVisible();
  });

  test("submits a group member without own email as studentEmail null", async ({
    page,
  }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);

    // Capture the enrollment POST body so we can assert on groupMembers.
    let postBody: Record<string, unknown> | null = null;
    await page.route(`${API_BASE}/public/lessonseries/${seriesId}/enroll`, (route) => {
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ enrollmentId: "11111111-1111-1111-1111-111111111111" }),
        });
      }
      return route.continue();
    });

    await page.goto(`/enroll/${seriesId}`);

    // Leader (group leader) — labels aren't associated via htmlFor, so use
    // input locators like the other tests. DOB has an associated label.
    await fillLeader(page, { email: "ouder@example.com" });
    await goNext(page);
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.people);

    // Add a group member (the enrollment type follows from the people) and fill it,
    // leaving "eigen e-mailadres" unchecked.
    await page.getByRole("button", { name: "Nog iemand inschrijven" }).click();
    await page.getByPlaceholder("Naam").fill("Lotte Peeters");
    await page.getByLabel(/geboortedatum 1/i).fill("2015-03-04");

    // Without an own email, the UI routes all communication via the leader.
    await expect(
      page.getByText("Alle communicatie loopt via ouder@example.com")
    ).toBeVisible();

    await completeToLastStep(page);
    await submitButton(page).click();

    await expect
      .poll(() => postBody?.groupMembers)
      .toEqual([
        expect.objectContaining({
          studentName: "Lotte Peeters",
          studentEmail: null,
        }),
      ]);
  });

  test("collapses parallel courts into one hour and expands the preference on submit", async ({
    page,
  }) => {
    // Drie parallelle banen op maandag 10:00–11:00 + één losse rij erna.
    const parallelSlots = [
      { id: "aaaaaaaa-0000-0000-0000-000000000001", dayOfWeek: 0, startTime: "10:00", endTime: "11:00", courtName: "Court A", maxStudents: 4 },
      { id: "aaaaaaaa-0000-0000-0000-000000000002", dayOfWeek: 0, startTime: "10:00", endTime: "11:00", courtName: "Court B", maxStudents: 4 },
      { id: "aaaaaaaa-0000-0000-0000-000000000003", dayOfWeek: 0, startTime: "10:00", endTime: "11:00", courtName: "Court C", maxStudents: 4 },
      { id: "bbbbbbbb-0000-0000-0000-000000000001", dayOfWeek: 0, startTime: "11:00", endTime: "12:00", courtName: "Court A", maxStudents: 4 },
    ];

    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/timeslots`, parallelSlots);

    let postBody: Record<string, unknown> | null = null;
    await page.route(`${API_BASE}/public/lessonseries/${seriesId}/enroll`, (route) => {
      if (route.request().method() === "POST") {
        postBody = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify("enrollment-id-123"),
        });
      }
      return route.continue();
    });

    await page.goto(`/enroll/${seriesId}`);
    await fillLeader(page, { firstName: "Sophie", lastName: "De Vries", email: "sophie@example.be", dateOfBirth: "1990-05-12" });
    await completeToLastStep(page);
    await expect(wizardTitle(page)).toHaveText(WIZARD_TITLE.availability);

    // Het uur staat maar één keer per layout (desktop + mobiel = 2 DOM-nodes),
    // niet drie keer voor de drie banen. En de baannaam is weg voor de speler.
    await expect(page.getByText("10:00 — 11:00")).toHaveCount(2);
    await expect(page.getByText("Court A")).toHaveCount(0);

    // Kies "voorkeur" voor het 10:00-uur (eerste pref-knop in de desktop-rij).
    const hourRow = page
      .locator(".sm\\:grid")
      .filter({ hasText: "10:00 — 11:00" })
      .first();
    // Klik op het label. Geen toBeChecked: de desktop- en mobiele radio delen een naam, dus de DOM-eigenschap van de zichtbare radio klopt niet altijd met de keuze.
    await hourRow.getByRole("radio").first().locator("xpath=..").click();

    await submitButton(page).click();

    await expect(page.getByText("Ingeschreven!")).toBeVisible();

    // De ene keuze is uitgeklapt naar alle drie de parallelle banen, met
    // preference = 2 (Preferred). De 11:00-rij bleef onaangeroerd.
    await expect
      .poll(() => postBody?.timeSlotPreferences)
      .toEqual([
        { weeklyTemplateEntryId: "aaaaaaaa-0000-0000-0000-000000000001", preference: 2 },
        { weeklyTemplateEntryId: "aaaaaaaa-0000-0000-0000-000000000002", preference: 2 },
        { weeklyTemplateEntryId: "aaaaaaaa-0000-0000-0000-000000000003", preference: 2 },
      ]);
  });

  test("blocks enrollment below the series minimum of available time slots", async ({
    page,
  }) => {
    const slots = [
      { id: "cccccccc-0000-0000-0000-000000000001", dayOfWeek: 0, startTime: "10:00", endTime: "11:00", courtName: "Court A", maxStudents: 4 },
      { id: "cccccccc-0000-0000-0000-000000000002", dayOfWeek: 1, startTime: "10:00", endTime: "11:00", courtName: "Court A", maxStudents: 4 },
      { id: "cccccccc-0000-0000-0000-000000000003", dayOfWeek: 2, startTime: "10:00", endTime: "11:00", courtName: "Court A", maxStudents: 4 },
    ];

    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, {
      ...TEST_PUBLIC_SERIES,
      minimumAvailableSlots: 2,
    });
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/timeslots`, slots);

    let postCount = 0;
    await page.route(`${API_BASE}/public/lessonseries/${seriesId}/enroll`, (route) => {
      if (route.request().method() === "POST") {
        postCount += 1;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify("enrollment-id-123"),
        });
      }
      return route.continue();
    });

    await page.goto(`/enroll/${seriesId}`);
    await fillLeader(page, { firstName: "Sophie", lastName: "De Vries", email: "sophie@example.be", dateOfBirth: "1990-05-12" });
    await completeToLastStep(page);

    // Het minimum staat in de stap "Beschikbaarheid".
    await expect(page.getByText("Kies minstens 2 tijdvakken waarop je kunt.")).toBeVisible();

    // Slechts één tijdvak gekozen: geblokkeerd met foutmelding.
    const rows = page.locator(".sm\\:grid");
    // Klik op het label. Geen toBeChecked: de desktop- en mobiele radio delen een naam, dus de DOM-eigenschap van de zichtbare radio klopt niet altijd met de keuze.
    const pref = rows.filter({ hasText: "10:00 — 11:00" }).first().getByRole("radio").first();
    await pref.locator("xpath=..").click();
    await submitButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "Kies minstens 2 tijdvakken" })).toBeVisible();
    expect(postCount).toBe(0);
  });

  test("shows enrollment form with custom fields", async ({ page }) => {
    const customForm = {
      id: "form-1",
      lessonSeriesId: seriesId,
      fields: [
        {
          id: "field-1",
          label: "Geboortedatum",
          type: 1,
          isRequired: true,
          options: [],
          order: 0,
        },
        {
          id: "field-2",
          label: "Eerder les gehad?",
          type: 3,
          isRequired: false,
          options: [],
          order: 1,
        },
      ],
    };

    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, TEST_PUBLIC_SERIES);
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, customForm);

    await page.goto(`/enroll/${seriesId}`);

    await expect(page.getByLabel("Geboortedatum *")).toBeVisible();
    await expect(page.getByText("Eerder les gehad?")).toBeVisible();
  });

  test("toont de opgemaakte omschrijving zonder scripts of ongewenste tags", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, {
      ...TEST_PUBLIC_SERIES,
      description:
        '<p>Hallo <strong>spelers</strong></p><script>window.__xss=1</script><img src="x" onerror="window.__xss=1"><p><a href="javascript:window.__xss=1">klik</a></p>',
    });
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);

    await page.goto(`/enroll/${seriesId}`);

    const description = page.locator(".ProseMirror");
    await expect(description.locator("strong")).toHaveText("spelers");
    await expect(description.locator("script, img:not(.ProseMirror-separator), [onerror], a[href^='javascript']")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  });

  test("behoudt regeleinden van een platte omschrijving", async ({ page }) => {
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}`, {
      ...TEST_PUBLIC_SERIES,
      description: "Eerste regel\nA < B & C",
    });
    await mockPublicApi(page, "GET", `/public/lessonseries/${seriesId}/form`, null, 204);

    await page.goto(`/enroll/${seriesId}`);

    await expect(page.locator(".ProseMirror p")).toHaveText(["Eerste regel", "A < B & C"]);
  });
});
