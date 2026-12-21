import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { completeToLastStep } from "../helpers";
import {
  RUN_ID,
  SEED_ADMIN,
  apiLogin,
  createTestSeries,
  gotoPublic,
  loginUi,
  type LoginResult,
} from "./live-helpers";

/**
 * Rooktest na de dependency-updates (Node 26, @hookform/resolvers 7, React Query, axios,
 * Swashbuckle 11): de hoofdweg door de app tegen de echte backend.
 *
 * Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot voor de pull request.
 */
test.describe.configure({ mode: "serial" });

const SHOTS = path.join(__dirname, "../../../pr-screenshots/dependency-updates");

let auth: LoginResult;
let seriesId: string;
let pageErrors: string[];

async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

test.beforeAll(async ({ request }) => {
  auth = await apiLogin(request);
  seriesId = (await createTestSeries(request, auth, "Demo Reeks")).id;
});

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("inloggen: validatie en daarna het dashboard", async ({ page }) => {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  const login = page.getByRole("button", { name: /Inloggen/ });
  await login.click();
  await expect(page.locator('[data-slot="form-message"]').first()).toBeVisible();
  await shot(page, "1-login-validatie");

  await page.locator('input[type="email"]').fill(SEED_ADMIN.email);
  await page.locator('input[type="password"]').fill(SEED_ADMIN.password);
  await login.click();
  await page.waitForURL("**/dashboard");
  // De cijferbalk is tot de samenvatting binnen is een leeg zwart blok.
  await expect(page.getByText("deze week", { exact: true })).toBeVisible();
  // Eerste keer in deze browser ligt de welkomstmodal over het dashboard.
  const welcome = page.getByRole("button", { name: "Aan de slag", exact: true });
  if (await welcome.waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await welcome.click();
    await expect(welcome).toBeHidden();
  }
  await shot(page, "2-dashboard");
});

test("kampwizard weigert lege velden, ook het getalveld", async ({ page }) => {
  await loginUi(page, auth);
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto("/dashboard/camps/new");
  await page.waitForLoadState("networkidle");
  await page.locator('input[type="number"]').first().fill("");
  await page.getByRole("button", { name: "Volgende" }).click();

  await expect(page.getByText("Naam is verplicht")).toBeVisible();
  await expect(page.getByText("Club is verplicht")).toBeVisible();
  await expect(page.getByText("Prijs is verplicht")).toBeVisible();
  await shot(page, "3-kamp-validatie");
});

test("trainer uitnodigen: ongeldig adres geweigerd, geldig adres verstuurd", async ({ page }) => {
  await loginUi(page, auth);
  await page.goto("/dashboard/trainers");
  await page.getByRole("button", { name: /Uitnodigen/ }).click();
  await page.getByPlaceholder("Jan", { exact: true }).fill("Demo");
  await page.getByPlaceholder("Janssen", { exact: true }).fill("Trainer");
  const email = page.getByPlaceholder("jan@tennisclub.be");
  const send = page.getByRole("button", { name: "Uitnodigen", exact: true });
  // "a@b" komt langs de browservalidatie, zodat zod zelf moet weigeren.
  await email.fill("demo@voorbeeld");
  await send.click();
  await expect(page.getByText("Ongeldig e-mailadres")).toBeVisible();
  await shot(page, "4-trainer-validatie");

  await email.fill(`demo.trainer.${RUN_ID}@example.com`);
  await send.click();
  await expect(page.getByText("Uitnodiging verzonden")).toBeVisible();
  await shot(page, "5-trainer-uitgenodigd");
});

test("publieke inschrijving komt aan bij de beheerder", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await gotoPublic(page, `/enroll/${seriesId}`);
  await page.locator('input[type="text"]').nth(0).fill("Demo");
  await page.locator('input[type="text"]').nth(1).fill("Deelnemer");
  await page.locator('input[type="email"]').first().fill(`demo.deelnemer.${RUN_ID}@example.com`);
  await page.locator('input[type="tel"]').first().fill("0400 00 00 00");
  await page.locator("#dateOfBirth").fill("1990-01-01");
  await completeToLastStep(page);
  // Alleen een 429 (gedeelde publieke rate limit) wordt opnieuw geprobeerd.
  await expect
    .poll(
      async () => {
        const response = page.waitForResponse(
          (r) => r.url().endsWith("/enroll") && r.request().method() === "POST",
        );
        await page.getByRole("button", { name: "Inschrijven" }).click();
        return (await response).status();
      },
      { intervals: [5_000], timeout: 90_000 },
    )
    .not.toBe(429);
  await expect(page.getByText("Ingeschreven!")).toBeVisible();
  await shot(page, "6-ingeschreven");

  await loginUi(page, auth);
  await page.goto(`/dashboard/lessons/${seriesId}`);
  const row = page.getByRole("button", { name: "Acties voor inschrijving van Demo Deelnemer" });
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await shot(page, "7-inschrijving-bij-beheerder");
});

test("Swagger UI toont de API met de Authorize-knop", async ({ page }) => {
  await page.goto("http://localhost:5142/swagger/index.html");
  await expect(page.getByRole("heading", { name: /CoachOS\.API/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Authorize" })).toBeVisible();
  await shot(page, "8-swagger");
});
