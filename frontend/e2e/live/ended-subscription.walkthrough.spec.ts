import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import messages from "../../messages/nl.json";
import {
  API_URL,
  SEED_SECOND_ORG_ADMIN,
  apiLogin,
  authHeaders,
  loginUi,
  type LoginResult,
} from "./live-helpers";

/**
 * Afgelopen abonnement, tegen de echte backend: tot en met de einddatum volledige toegang, daarna
 * enkel-lezen met export en plankeuze. Er bestaat geen API om een einddatum in het verleden te
 * zetten, dus dit past de database van de wegwerp-teststack aan (en herstelt ze nadien).
 * Met PR_SCREENSHOTS=1 bewaart elke stap een screenshot.
 */
const ROOT = path.join(__dirname, "../../..");
const SHOTS = path.join(ROOT, "pr-screenshots/afgelopen-abonnement");

test.use({ locale: "nl-BE", viewport: { width: 1280, height: 800 } });

let auth: LoginResult;

// Altijd het project coachos-test: zo kan dit nooit de lokale database raken.
function sql(query: string): string {
  return execFileSync(
    "docker",
    ["compose", "-f", "docker-compose.yml", "-f", "docker-compose.test.yml", "exec", "-T", "postgres",
      "psql", "-U", "coachos", "-d", "coachos_dev", "-tA", "-c", query],
    { cwd: ROOT, encoding: "utf8" },
  ).trim();
}

function testStackRunning(): boolean {
  try {
    return sql("select 1") === "1";
  } catch {
    return false;
  }
}

// Op de gewone dev-stack overslaan in plaats van falen.
test.skip(!testStackRunning(), "draait enkel op de teststack (docker-compose.test.yml)");

/** Opgezegd abonnement dat eindigt op vandaag + `days`. */
function cancelledEnding(days: number): void {
  sql(`update "Subscriptions" set "Status"=4, "Plan"=1, "CancelAt"=current_date+(${days}),
       "CurrentPeriodEnd"=current_date+(${days}) where "OrganizationId"='${auth.organizationId}'`);
}

async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.PR_SCREENSHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.jpg`, type: "jpeg", quality: 80, animations: "disabled" });
}

let original: string;

test.beforeAll(async ({ request }) => {
  auth = await apiLogin(request, SEED_SECOND_ORG_ADMIN);
  original = sql(`select row_to_json(s) from "Subscriptions" s where "OrganizationId"='${auth.organizationId}'`);
});

test.afterAll(() => {
  if (!original) return;
  sql(`update "Subscriptions" t set "Status"=o."Status", "Plan"=o."Plan", "CancelAt"=o."CancelAt",
       "CurrentPeriodEnd"=o."CurrentPeriodEnd"
       from json_populate_record(null::"Subscriptions", '${original}') o where t."Id"=o."Id"`);
});

test("een opgezegd abonnement wordt na de einddatum enkel-lezen", async ({ page, request }) => {
  const write = () => request.post(`${API_URL}/camps`, { headers: authHeaders(auth), data: {} });

  cancelledEnding(0);
  await loginUi(page, auth);
  await page.goto("/dashboard/settings");
  await expect(page.getByText(/loopt nog tot en met/)).toBeVisible();
  expect((await write()).status()).not.toBe(402);
  await shot(page, "1-laatste-dag");

  cancelledEnding(-1);
  await page.reload();
  await expect(page.getByText(messages.subscription.readOnlyAdminBody)).toBeVisible();
  expect((await write()).status()).toBe(402);
  // Een wisverzoek van een speler mag niet op de 402 stranden (onbekende id: gewone fout).
  const erasure = await request.post(
    `${API_URL}/privacy/enrollments/00000000-0000-0000-0000-000000000001/erasure`,
    { headers: authHeaders(auth), data: {} },
  );
  expect(erasure.status()).not.toBe(402);
  await shot(page, "2-enkel-lezen");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: messages.privacy.exportCta }).click();
  await download;

  await page.getByRole("status").getByRole("link", { name: messages.subscription.choosePlanCta }).click();
  await expect(page).toHaveURL(/\/dashboard\/settings\/subscription/);
  await expect(page.getByText(messages.subscription.readOnlyAdminBody)).toBeVisible();
  await expect(page.getByText(/is opgezegd en liep af op/)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await shot(page, "3-plan-kiezen");
});
