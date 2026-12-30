import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import { completeToLastStep, goNext } from "../helpers";
import {
  API_URL,
  apiLogin,
  authHeaders,
  createTestSeries,
  gotoPublic,
  loginUi,
  priceOption,
} from "./live-helpers";
import type { LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";

/**
 * Prijsoptie per deelnemer in een groepsinschrijving, de hele weg tegen de echte backend.
 *
 * Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot voor de pull request.
 */
const SHOTS = path.join(__dirname, "../../../pr-screenshots/prijsoptie-per-deelnemer");

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await target.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

const NIET_LID = "Volwassene, niet lid";
const LID = "Volwassene, lid";
const JEUGD = "Jeugd, niet lid";

test("gemengde groep: eigen tarief bij inschrijven en aanpassen per lid of voor de groep", async ({ page, request }) => {
  const auth = await apiLogin(request);
  const headers = authHeaders(auth);
  const { id } = await createTestSeries(request, auth, "Groepsles gemengd");
  const saved = await request.put(`${API_URL}/lessonseries/${id}/prices`, {
    headers,
    data: { prices: [priceOption(NIET_LID, 165, 0), priceOption(LID, 125, 1), priceOption(JEUGD, 140, 2)] },
  });
  expect(saved.ok(), await saved.text()).toBeTruthy();

  const enrollments = async () =>
    (await (await request.get(`${API_URL}/lessonseries/${id}/enrollments`, { headers })).json()) as LessonSeriesEnrollmentDto[];
  const optionIds = (await (await request.get(`${API_URL}/lessonseries/${id}/prices`, { headers })).json()) as { id: string; totalPrice: number }[];
  const amounts = async () => {
    const rows = await enrollments();
    return ["Test Leider", "Test Volwassene", "Test Lid", "Test Jeugd"].map(
      (name) => optionIds.find((o) => o.id === rows.find((r) => r.studentName === name)?.selectedPriceOptionId)?.totalPrice,
    );
  };

  // ── Inschrijfformulier ─────────────────────────────────────────────────
  await page.setViewportSize({ width: 900, height: 1100 });
  await gotoPublic(page, `/enroll/${id}`);
  await page.getByRole("radio", { name: new RegExp(NIET_LID) }).check();

  const field = (label: string) =>
    page.locator("div").filter({ has: page.locator(`> label:text-matches("^${label}")`) }).locator("input").first();
  await field("Voornaam").fill("Test");
  await field("Achternaam").fill("Leider");
  await page.locator('input[type="email"]').fill("leider@example.com");
  await page.locator('input[type="tel"]').fill("0470 00 00 00");
  await page.locator("#dateOfBirth").fill("1980-01-01");
  // De extra personen staan in de stap "Mede-spelers"; het type volgt uit de personen.
  await goNext(page);

  const members = [
    { name: "Test Volwassene", born: "1981-02-02", option: null },
    { name: "Test Lid", born: "1982-03-03", option: LID },
    { name: "Test Jeugd", born: "2015-04-04", option: JEUGD },
  ];
  for (const [i, member] of members.entries()) {
    await page.getByRole("button", { name: "Nog iemand inschrijven" }).click();
    await page.getByPlaceholder("Naam", { exact: true }).nth(i).fill(member.name);
    await page.getByLabel(`Geboortedatum ${i + 1}`).fill(member.born);
  }
  const total = page.getByText(/Totaal voor de groep/);
  const memberOption = (i: number) => page.getByLabel(`Prijsoptie van dit groepslid ${i}`);
  // Standaard volgt elk lid de leider.
  await expect(memberOption(1)).toHaveValue("");
  await expect(total).toHaveText("Totaal voor de groep: €660.00");
  const groupBlock = total.locator("..");
  await shot(groupBlock, "1-standaard-zelfde-als-leider");

  for (const [i, member] of members.entries()) {
    if (!member.option) continue;
    const value = await memberOption(i + 1).locator("option", { hasText: member.option }).getAttribute("value");
    await memberOption(i + 1).selectOption(value!);
  }
  await expect(total).toHaveText("Totaal voor de groep: €595.00");
  await shot(groupBlock, "2-eigen-tarief-per-lid");

  await completeToLastStep(page);
  await page.getByRole("button", { name: "Inschrijven", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ingeschreven!" })).toBeVisible();
  await shot(page, "3-ingeschreven");
  expect(await amounts()).toEqual([165, 165, 125, 140]);

  // ── Beheer: één lid ────────────────────────────────────────────────────
  await loginUi(page, auth);
  await page.goto(`/dashboard/lessons/${id}`);
  const actions = page.getByRole("button", { name: "Acties voor groep van Test Leider" }).first();
  await actions.scrollIntoViewIfNeeded();
  // Enkel de strook rond de groep: de rest van de pagina doet er voor de handleiding niet toe.
  const around = async (name: string, height: number) => {
    if (!process.env.PR_SCREENSHOTS) return;
    const box = (await actions.boundingBox())!;
    await page.screenshot({
      path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled",
      clip: { x: 0, y: Math.max(0, box.y - 90), width: 900, height },
    });
  };
  await around("3a-groep-in-de-lijst", 135);
  await actions.click();
  await expect(page.getByRole("button", { name: "Details bekijken" })).toBeVisible();
  await around("3b-menu-details-bekijken", 235);
  await page.getByRole("button", { name: "Details bekijken" }).click();
  const detail = page.getByRole("dialog").filter({ hasText: "Groep · Test Leider" });
  await shot(detail, "3c-venster-van-de-groep");
  await detail.getByRole("tab", { name: "Groepsleden" }).click();
  const groupSelect = detail.locator("select");
  await expect(groupSelect).toHaveValue("mixed");
  await shot(detail, "4-groep-verschillend-per-lid");

  await detail.getByRole("button", { name: "Test Volwassene aanpassen" }).click();
  const edit = page.getByRole("dialog").filter({ hasText: "Geldt enkel voor deze deelnemer" });
  await edit.locator("select").selectOption(optionIds.find((o) => o.totalPrice === 125)!.id);
  await shot(edit, "5-een-lid-aanpassen");
  await edit.getByRole("button", { name: "Opslaan", exact: true }).click();
  await expect(edit).toBeHidden();
  expect(await amounts()).toEqual([165, 125, 125, 140]);

  // ── Beheer: hele groep, ook naar de optie die de leider al had ─────────
  await expect(groupSelect).toHaveValue("mixed");
  const leaderOption = optionIds.find((o) => o.totalPrice === 165)!.id;
  await groupSelect.selectOption(leaderOption);
  await expect(page.getByText("Prijsoptie van de groep aangepast")).toBeVisible();
  await expect.poll(amounts).toEqual([165, 165, 165, 165]);
  await expect(groupSelect).toHaveValue(leaderOption);
  await shot(detail, "6-hele-groep-zelfde-tarief");
});
