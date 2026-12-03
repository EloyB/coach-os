import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import { apiLogin, createTestSeries, gotoPublic, loginUi } from "./live-helpers";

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
