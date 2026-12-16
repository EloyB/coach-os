import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import {
  API_URL,
  RUN_ID,
  apiLogin,
  authHeaders,
  futureDate,
  gotoPublic,
  loginUi,
  publicRequest,
} from "./live-helpers";

/**
 * Kamp annuleren (#455), de hele weg tegen de echte backend: twee deelnemers,
 * de admin annuleert met een reden, iedereen krijgt een mail en de publieke pagina sluit.
 *
 * Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot voor de pull request.
 */
const SHOTS = path.join(__dirname, "../../../pr-screenshots/kamp-annuleren");
const MAILPIT = "http://localhost:3001";
const CAMP_NAME = "Zomerkamp Jeugd";
const REASON = "Te weinig inschrijvingen";

async function shot(target: Page | Locator, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await target.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

test("kamp annuleren: alle deelnemers krijgen een mail en inschrijven sluit", async ({ page, request }) => {
  const auth = await apiLogin(request);
  const headers = authHeaders(auth);
  const clubs = (await (await request.get(`${API_URL}/tennisclubs`, { headers })).json()) as { id: string }[];
  const created = await request.post(`${API_URL}/camps`, {
    headers,
    data: {
      name: CAMP_NAME,
      description: null,
      tennisClubId: clubs[0].id,
      level: 1,
      price: 0,
      startDate: futureDate(30),
      endDate: futureDate(32),
      registrationDeadline: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString(),
      maxParticipants: 20,
      days: [{ date: futureDate(30), startTime: "10:00", endTime: "12:00", trainers: [] }],
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const campId = (await created.json()) as string;

  const participants = [
    { name: "Emma Janssens", email: `emma-${RUN_ID}@example.com` },
    { name: "Milan Peeters", email: `milan-${RUN_ID}@example.com` },
  ];
  for (const p of participants) {
    const enrolled = await publicRequest(request, "post", `/public/camps/${campId}/enroll`, {
      data: {
        participantName: p.name,
        participantEmail: p.email,
        participantPhone: "0470 12 34 56",
        dateOfBirth: "2014-05-05",
        responses: [],
      },
    });
    expect(enrolled.ok(), await enrolled.text()).toBeTruthy();
  }

  // ── Beheer: annuleren ─────────────────────────────────────────────────
  await page.setViewportSize({ width: 1280, height: 900 });
  await loginUi(page, auth);
  await page.goto(`/dashboard/camps/${campId}`);
  const section = page.locator("div").filter({ has: page.getByRole("button", { name: "Kamp annuleren" }) }).last();
  await section.scrollIntoViewIfNeeded();
  await shot(section, "1-knop-kamp-annuleren");

  await page.getByRole("button", { name: "Kamp annuleren" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Alle 2 deelnemers krijgen een annulatiemail.")).toBeVisible();
  await dialog.getByRole("textbox").fill(REASON);
  await shot(dialog, "2-bevestigen-met-reden");
  await dialog.getByRole("button", { name: "Kamp annuleren" }).click();

  await expect(page.getByText("Dit kamp is geannuleerd. De deelnemers kregen een annulatiemail.")).toBeVisible();
  await page.getByRole("heading", { name: CAMP_NAME }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "Manueel toevoegen" })).toBeHidden();
  // De kalender wordt later geschilderd dan de banner (DOM staat er al), dus even wachten voor de screenshot.
  if (process.env.PR_SCREENSHOTS) await page.waitForTimeout(3000);
  await shot(page, "3-kamp-geannuleerd");

  await page.goto("/dashboard/camps");
  const row = page.getByText(CAMP_NAME).first();
  await expect(row).toBeVisible();
  await shot(page, "4-lijst-met-badge");

  // ── Publiek: inschrijven gesloten ──────────────────────────────────────
  await gotoPublic(page, `/camp/${campId}`);
  await expect(page.getByText("Dit kamp is geannuleerd")).toBeVisible();
  await expect(page.getByText(/plekken vrij|Inschrijven kan tot/)).toHaveCount(0);
  await expect(page.locator("form")).toHaveCount(0);
  await shot(page, "5-publieke-pagina");

  // ── Mail naar elke deelnemer ───────────────────────────────────────────
  for (const [i, p] of participants.entries()) {
    let id = "";
    await expect
      .poll(async () => {
        const found = await request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${p.email}`)}`);
        const { messages } = (await found.json()) as { messages: { ID: string; Subject: string }[] };
        id = messages.find((m) => m.Subject === `Kamp geannuleerd: ${CAMP_NAME}`)?.ID ?? "";
        return id;
      }, { timeout: 30_000 })
      .not.toBe("");
    if (i > 0) continue;
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto(`${MAILPIT}/view/${id}.html`);
    await expect(page.getByText(REASON)).toBeVisible();
    // Enkel het bericht: de voettekst met het supportadres blijft buiten beeld.
    if (process.env.PR_SCREENSHOTS) {
      const footer = await page.getByText("Verstuurd door CoachOS").boundingBox();
      await page.screenshot({
        path: `${SHOTS}/6-annulatiemail.jpg`, type: "jpeg", quality: 80, animations: "disabled",
        clip: { x: 0, y: 0, width: 700, height: footer!.y - 20 },
      });
    }
  }

  // Opruimen zodat een volgende run een propere kamplijst heeft (alle inschrijvingen zijn geannuleerd).
  const deleted = await request.delete(`${API_URL}/camps/${campId}`, { headers });
  expect(deleted.ok(), await deleted.text()).toBeTruthy();
});
