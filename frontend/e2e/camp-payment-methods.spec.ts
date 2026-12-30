import { test, expect, type Page } from "@playwright/test";
import type { CampDetailDto, CampPaymentOptions, UpdateCampRequest } from "@/lib/api/camps";
import { API_URL, loginViaStorage, mockAllDashboardApis, mockApi } from "./helpers";

// Betaalmethodes per kamp: de beheerder kiest zoals bij een lessenreeks wat er aangeboden wordt (online via Mollie
// en/of overschrijving), en de betaalpagina van de deelnemer volgt die keuze.

const CAMP_ID = "77777777-7777-7777-7777-777777777777";

function campDetail(overrides: Partial<CampDetailDto> = {}): CampDetailDto {
  return {
    id: CAMP_ID, name: "Zomerkamp", description: null, tennisClubId: "33333333-3333-3333-3333-333333333333",
    tennisClubName: "TC De Aces", level: null, price: 120, startDate: "2099-07-01", endDate: "2099-07-05",
    registrationDeadline: "2099-06-20T00:00:00Z", maxParticipants: null, participantCount: 0, isActive: true,
    days: [], prices: [], isCancelled: false, cancellationReason: null,
    acceptOnlinePayment: true, acceptManualPayment: true, showParticipantCount: true,
    ...overrides,
  };
}

async function arrange(page: Page, camp: CampDetailDto, mollieConnected: boolean) {
  await loginViaStorage(page);
  // Vangnet eerst (latere mocks winnen): een niet-gemockte call zou een 401 geven en naar /login sturen.
  await page.route(`${API_URL}/**`, (route) => route.fulfill({ json: [] }));
  await mockAllDashboardApis(page);
  await mockApi(page, "GET", "/mollie-connect/status", {
    connected: mollieConnected, mollieOrganizationName: mollieConnected ? "TC De Aces" : null, connectedAt: null,
  });
  await mockApi(page, "GET", `/camps/${CAMP_ID}`, camp);
  await mockApi(page, "GET", `/camps/${CAMP_ID}/enrollments`, []);
  await mockApi(page, "GET", `/camps/${CAMP_ID}/form`, null);

  const saved: { body?: UpdateCampRequest } = {};
  await page.route(`${API_URL}/camps/${CAMP_ID}`, (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    saved.body = route.request().postDataJSON() as UpdateCampRequest;
    return route.fulfill({ status: 204 });
  });
  return saved;
}

async function openEditForm(page: Page) {
  await page.goto(`/dashboard/camps/${CAMP_ID}`);
  await page.getByRole("button", { name: "Bewerken" }).first().click();
}

const online = (page: Page) => page.getByRole("checkbox", { name: "Online betalen (Mollie)" });
const manual = (page: Page) => page.getByRole("checkbox", { name: "Overschrijving" });
const save = (page: Page) => page.getByRole("button", { name: "Opslaan", exact: true });

test.describe("Kamp bewerken: betaalmethodes", () => {
  test("toont wat het kamp nu aanbiedt", async ({ page }) => {
    await arrange(page, campDetail({ acceptOnlinePayment: false, acceptManualPayment: true }), true);
    await openEditForm(page);

    await expect(online(page)).toBeEnabled();
    await expect(online(page)).not.toBeChecked();
    await expect(manual(page)).toBeChecked();
  });

  test("een gewijzigde keuze wordt opgeslagen", async ({ page }) => {
    const saved = await arrange(page, campDetail({ acceptOnlinePayment: false, acceptManualPayment: true }), true);
    await openEditForm(page);

    await online(page).check();
    await manual(page).uncheck();
    await save(page).click();

    await expect.poll(() => saved.body).toBeDefined();
    expect(saved.body).toMatchObject({ acceptOnlinePayment: true, acceptManualPayment: false });
  });

  test("zonder Mollie kan online niet aan en volgt er een uitleg met link", async ({ page }) => {
    // Het kamp had online nog aanstaan (oude standaard), maar zonder koppeling wordt het uitgevinkt.
    const saved = await arrange(page, campDetail({ acceptOnlinePayment: true, acceptManualPayment: true }), false);
    await openEditForm(page);

    await expect(online(page)).toBeDisabled();
    await expect(online(page)).not.toBeChecked();
    await expect(page.getByRole("link", { name: "Verbind Mollie in instellingen" })).toHaveAttribute("href", "/dashboard/settings");

    await save(page).click();
    await expect.poll(() => saved.body).toBeDefined();
    expect(saved.body).toMatchObject({ acceptOnlinePayment: false, acceptManualPayment: true });
  });

  test("minstens één betaalmethode is verplicht", async ({ page }) => {
    const saved = await arrange(page, campDetail(), true);
    await openEditForm(page);

    await online(page).uncheck();
    await manual(page).uncheck();
    await save(page).click();

    await expect(page.getByText("Kies minstens één betaalmethode")).toBeVisible();
    expect(saved.body).toBeUndefined();
  });

  test("een server-fout bij het opslaan wordt getoond en niets verdwijnt", async ({ page }) => {
    await arrange(page, campDetail({ acceptOnlinePayment: false }), true);
    await page.route(`${API_URL}/camps/${CAMP_ID}`, (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      return route.fulfill({
        status: 400, contentType: "application/json",
        body: JSON.stringify(["Online betalen kan pas aangezet worden nadat de organisatie met Mollie verbonden is."]),
      });
    });
    await openEditForm(page);

    await online(page).check();
    await save(page).click();

    await expect(page.getByText("Online betalen kan pas aangezet worden").first()).toBeVisible();
    await expect(online(page)).toBeChecked();
  });

  test("de prijsopties-kaart overschrijft de gekozen betaalmethodes niet", async ({ page }) => {
    const saved = await arrange(page, campDetail({ acceptOnlinePayment: false, acceptManualPayment: true }), true);
    await page.goto(`/dashboard/camps/${CAMP_ID}`);

    await page.getByRole("button", { name: "Prijsoptie toevoegen" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder("Bv. Leden").fill("Vroegboekkorting");
    await dialog.locator('input[type="number"]').fill("99");
    await dialog.getByRole("button", { name: "Opslaan", exact: true }).click();

    await expect.poll(() => saved.body).toBeDefined();
    expect(saved.body).toMatchObject({ acceptOnlinePayment: false, acceptManualPayment: true });
  });
});

test.describe("Nieuw kamp: betaalmethodes", () => {
  test("een nieuw kamp biedt overschrijving aan, en online zodra Mollie gekoppeld is", async ({ page }) => {
    await arrange(page, campDetail(), true);
    await page.goto("/dashboard/camps/new");

    await expect(manual(page)).toBeChecked();
    await expect(online(page)).toBeEnabled();
    await expect(online(page)).toBeChecked();
  });

  test("zonder Mollie staat online uit en uitgeschakeld, overschrijving aan", async ({ page }) => {
    await arrange(page, campDetail(), false);
    await page.goto("/dashboard/camps/new");

    await expect(online(page)).toBeDisabled();
    await expect(online(page)).not.toBeChecked();
    await expect(manual(page)).toBeChecked();
  });
});

test.describe("Betaalpagina van het kamp", () => {
  async function openPaymentPage(page: Page, options: CampPaymentOptions) {
    await page.route(`${API_URL}/**`, (route) => route.fulfill({ json: [] }));
    await mockApi(page, "GET", `/public/camps/${CAMP_ID}/payment-options`, options);
    await page.goto(`/camp-enrollment/payment?campEnrollmentId=99999999-9999-9999-9999-999999999999&campId=${CAMP_ID}`);
  }

  test("online en overschrijving: beide opties", async ({ page }) => {
    await openPaymentPage(page, { price: 120, onlineAvailable: true, manualAvailable: true });

    await expect(page.getByText("Online betalen", { exact: true })).toBeVisible();
    await expect(page.getByText("Cash betalen")).toBeVisible();
  });

  test("enkel online: de overschrijving wordt niet aangeboden", async ({ page }) => {
    await openPaymentPage(page, { price: 120, onlineAvailable: true, manualAvailable: false });

    await expect(page.getByText("Online betalen", { exact: true })).toBeVisible();
    await expect(page.getByText("Cash betalen")).toHaveCount(0);
  });

  test("enkel overschrijving: geen online-optie", async ({ page }) => {
    await openPaymentPage(page, { price: 120, onlineAvailable: false, manualAvailable: true });

    await expect(page.getByText("Cash betalen")).toBeVisible();
    await expect(page.getByText("Online betalen", { exact: true })).toHaveCount(0);
  });

  test("geen enkele methode beschikbaar: een duidelijke melding in plaats van een lege pagina", async ({ page }) => {
    // Bv. enkel online aangezet, maar de Mollie-koppeling is intussen weggehaald.
    await openPaymentPage(page, { price: 120, onlineAvailable: false, manualAvailable: false });

    await expect(page.getByText("geen betaalmethode beschikbaar")).toBeVisible();
  });
});
