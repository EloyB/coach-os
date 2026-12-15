import { test, expect } from "@playwright/test";
import { loginViaStorage, mockAllDashboardApis, mockApi, TEST_SERIES } from "./helpers";
import type { LessonSeriePriceDto } from "../lib/api/lessonSeriePrices";

const SERIES_ID = "66666666-6666-6666-6666-666666666666";

const prices: LessonSeriePriceDto[] = [
  { id: "p-group", label: "Groep", description: null, totalPrice: 100, sortOrder: 0, reusableKey: null, isPublic: true },
  { id: "p-private", label: "Privéles", description: null, totalPrice: 350, sortOrder: 1, reusableKey: null, isPublic: false },
];

test("admin assigns a hidden price option in the manual enrollment dialog", async ({ page }) => {
  await loginViaStorage(page);
  // Vangnet eerst (latere mocks winnen): een niet-gemockte call zou een 401 geven en naar /login sturen.
  await page.route("http://localhost:5142/api/**", (route) => route.fulfill({ json: [] }));
  await mockAllDashboardApis(page);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/prices`, prices);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/form`, { id: "f1", fields: [] });

  let body: { selectedPriceOptionId?: string | null } | null = null;
  await page.route(`**/lessonseries/${SERIES_ID}/enrollments/manual`, (route) => {
    body = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: "new-id" });
  });

  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByRole("button", { name: "Manueel toevoegen" }).first().click();

  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Naam deelnemer").fill("Lars Peeters");
  await dialog.getByLabel("E-mailadres").fill("lars@example.test");
  await dialog.getByLabel("Telefoonnummer").fill("0470000000");
  await dialog.getByLabel("Geboortedatum").fill("2000-01-01");
  await dialog.getByLabel("Prijsoptie").selectOption({ label: "Privéles — €350 (niet publiek)" });
  await dialog.getByRole("button", { name: "Inschrijven" }).click();

  await expect.poll(() => body?.selectedPriceOptionId).toBe("p-private");
});

test("admin marks a price option as admin-only", async ({ page }) => {
  await loginViaStorage(page);
  await page.route("http://localhost:5142/api/**", (route) => route.fulfill({ json: [] }));
  await mockAllDashboardApis(page);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}`, TEST_SERIES[0]);
  await mockApi(page, "GET", `/lessonseries/${SERIES_ID}/form`, { id: "f1", fields: [] });

  let saved: { label: string; isPublic: boolean }[] | null = null;
  await page.route(`**/lessonseries/${SERIES_ID}/prices`, (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON().prices;
    return route.fulfill({ json: prices.slice(0, 1) });
  });

  await page.goto(`/dashboard/lessons/${SERIES_ID}`);
  await page.getByLabel("Alleen voor beheerder (niet zichtbaar bij het inschrijven)").check();
  await page.getByRole("button", { name: "Opslaan", exact: true }).click();

  await expect.poll(() => saved?.[0].isPublic).toBe(false);
});
