import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import {
  API_URL,
  RUN_ID,
  apiLogin,
  authHeaders,
  createTestSeries,
  futureDate,
  gotoPublic,
  loginUi,
} from "./live-helpers";

/**
 * Opgemaakte omschrijving van een lessenreeks, de hele weg tegen de echte backend.
 *
 * Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot voor de pull request.
 */
const SHOTS = path.join(__dirname, "../../../pr-screenshots/rich-text-omschrijving");

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await target.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

test("de beheerder maakt de omschrijving op en de speler ziet ze", async ({ page, request }) => {
  const auth = await apiLogin(request);
  const { id } = await createTestSeries(request, auth, "Tennis voor beginners");

  await loginUi(page, auth);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto(`/dashboard/lessons/${id}`);
  await page.getByRole("button", { name: "Bewerken" }).first().click();

  const editor = page.getByRole("textbox", { name: "Omschrijving" });
  const form = page.locator("form").filter({ has: editor });
  const button = (name: string) => form.getByRole("button", { name, exact: true });
  await expect(editor).toHaveText("Aangemaakt door de live E2E-suite");
  await shot(form, "1-editor-bestaande-tekst");

  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Training voor ");
  await button("Vet").click();
  await page.keyboard.type("beginners");
  await button("Vet").click();
  await page.keyboard.type(", met ");
  await button("Cursief").click();
  await page.keyboard.type("veel");
  await button("Cursief").click();
  await page.keyboard.type(" spelplezier.");
  await page.keyboard.press("Enter");
  await button("Opsomming").click();
  await page.keyboard.type("Racket meebrengen");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Sportschoenen");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await button("Genummerde lijst").click();
  await page.keyboard.type("Inschrijven");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Beschikbaarheid doorgeven");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await button("Link").click();
  await form.getByRole("textbox", { name: "Adres van de link" }).fill("example.com/info");
  await button("Toepassen").click();
  await expect(editor.locator("a")).toHaveAttribute("href", "https://example.com/info");
  await shot(form, "2-editor-met-opmaak");

  await button("Opslaan").click();
  await expect(form).toBeHidden();

  const expectFormatted = async (view: Locator) => {
    await expect(view.locator("strong")).toHaveText("beginners");
    await expect(view.locator("em")).toHaveText("veel");
    await expect(view.locator("ul li")).toHaveText(["Racket meebrengen", "Sportschoenen"]);
    await expect(view.locator("ol li")).toHaveText(["Inschrijven", "Beschikbaarheid doorgeven"]);
    await expect(view.locator("a")).toHaveAttribute("href", "https://example.com/info");
    // Geen lege alinea achteraan (die zet de editor na een lijst).
    await expect(view.locator("> p:last-child")).toHaveText("example.com/info");
  };

  // Herladen: wat er staat komt uit de database, niet uit de editor.
  await page.reload();
  const view = page.locator(".ProseMirror");
  await expectFormatted(view);
  await shot(page, "3-detailpagina");

  await gotoPublic(page, `/enroll/${id}`);
  await expectFormatted(view);
  await shot(page, "4-publieke-inschrijfpagina");
});

/** Typt "Let op: <vet>racket</vet>" in een editor en een opsomming eronder. */
async function typeFormatted(page: Page, box: Locator): Promise<void> {
  const editor = box.getByRole("textbox", { name: /Uitleg|Omschrijving|Beschrijving/ });
  const button = (name: string) => box.getByRole("button", { name, exact: true });
  await editor.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Meebrengen: ");
  await button("Vet").click();
  await page.keyboard.type("racket");
  await button("Vet").click();
  await page.keyboard.press("Enter");
  await button("Opsomming").click();
  await page.keyboard.type("Sportschoenen");
}

async function expectTyped(view: Locator): Promise<void> {
  await expect(view.locator("strong")).toHaveText("racket");
  await expect(view.locator("ul li")).toHaveText(["Sportschoenen"]);
}

test("opgemaakte uitleg bij een prijsoptie van een lessenreeks", async ({ page, request }) => {
  const auth = await apiLogin(request);
  const { id } = await createTestSeries(request, auth, "Tennis met tarieven");

  await loginUi(page, auth);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto(`/dashboard/lessons/${id}`);
  await page.getByRole("button", { name: "Optie toevoegen" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("bv. Standaardtarief, Jeugd, Duo").fill("Jeugdtarief");
  await dialog.locator('input[type="number"]').fill("90");
  await typeFormatted(page, dialog);
  await shot(dialog, "5-prijsoptie-reeks-editor");
  await dialog.getByRole("button", { name: /Toevoegen|Opslaan/ }).click();
  await expect(dialog).toBeHidden();

  await gotoPublic(page, `/enroll/${id}`);
  const option = page.locator("label").filter({ hasText: "Jeugdtarief" });
  await expectTyped(option);
  await option.scrollIntoViewIfNeeded();
  await shot(option, "6-prijsoptie-reeks-publiek");
});

test("opgemaakte omschrijving en prijsuitleg bij een kamp", async ({ page, request }) => {
  const auth = await apiLogin(request);
  const headers = authHeaders(auth);
  const clubs = (await (await request.get(`${API_URL}/tennisclubs`, { headers })).json()) as { id: string }[];
  const created = await request.post(`${API_URL}/camps`, {
    headers,
    data: {
      name: `Zomerkamp ${RUN_ID}`,
      description: "Eerste regel\nTweede regel",
      tennisClubId: clubs[0].id,
      level: 1,
      price: 100,
      startDate: futureDate(30),
      endDate: futureDate(30),
      registrationDeadline: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString(),
      maxParticipants: 20,
      days: [{ date: futureDate(30), startTime: "10:00", endTime: "12:00", trainers: [] }],
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const id = (await created.json()) as string;

  await loginUi(page, auth);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto(`/dashboard/camps/${id}`);
  await page.getByRole("button", { name: "Bewerken" }).first().click();
  const form = page.locator("form").filter({ has: page.getByRole("textbox", { name: "Omschrijving" }) });
  await expect(form.getByRole("textbox", { name: "Omschrijving" }).locator("p")).toHaveText(["Eerste regel", "Tweede regel"]);
  await typeFormatted(page, form);
  await shot(form, "7-kamp-editor");
  await form.getByRole("button", { name: "Opslaan", exact: true }).click();
  await expect(form).toBeHidden();

  await page.getByRole("button", { name: /Optie toevoegen|Prijsoptie toevoegen|Tarief toevoegen/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="text"]').first().fill("Halve dag");
  await dialog.locator('input[type="number"]').fill("60");
  await typeFormatted(page, dialog);
  await shot(dialog, "8-kamp-prijsoptie-editor");
  await dialog.getByRole("button", { name: "Opslaan", exact: true }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await expectTyped(page.locator(".ProseMirror").first());
  await shot(page, "9-kamp-detailpagina");

  // De prijstegel is een knop: daar staat de uitleg als platte tekst.
  const tile = page.getByRole("button", { name: /Halve dag/ });
  await expect(tile).toContainText("Meebrengen: racket Sportschoenen");
  await tile.scrollIntoViewIfNeeded();
  await shot(tile, "11-kamp-prijstegel");

  await gotoPublic(page, `/camp/${id}`);
  await expectTyped(page.locator(".ProseMirror").first());
  await expectTyped(page.locator("li").filter({ hasText: "Halve dag" }));
  await shot(page, "10-kamp-publiek");
});

test("kampwizard: een verplaatste prijsoptie houdt haar eigen uitleg", async ({ page, request }) => {
  await loginUi(page, await apiLogin(request));
  await page.goto("/dashboard/camps/new");
  const add = page.getByRole("button", { name: "Prijsoptie toevoegen" });
  const editors = page.getByRole("textbox", { name: "Uitleg" });
  const names = page.getByRole("textbox", { name: "Naam van de prijsoptie" });
  await add.click();
  // Eerst de naam: anders verschuift de foutmelding de knop onder de tweede klik weg.
  await names.nth(0).fill("Leden");
  await editors.nth(0).fill("eerste");
  await add.click();
  await names.nth(1).fill("Jeugd");
  await editors.nth(1).fill("tweede");

  await page.getByRole("button", { name: /omhoog/i }).nth(1).click();
  await expect(editors).toHaveText(["tweede", "eerste"]);
  await editors.nth(0).fill("tweede, aangepast");

  // Terugschuiven toont wat in het formulier staat, niet enkel wat in de editor staat.
  await page.getByRole("button", { name: /omlaag/i }).nth(0).click();
  await expect(editors).toHaveText(["eerste", "tweede, aangepast"]);
});
