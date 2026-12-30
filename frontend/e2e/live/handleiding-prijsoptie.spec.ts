import { test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * Bouwt docs/handleidingen/prijsoptie-per-deelnemer.pdf uit de screenshots van price-option-per-participant.spec.ts.
 * Draait enkel met MAKE_HANDLEIDING=1, zodat een gewone testrun het bestand niet herschrijft.
 */
const ROOT = path.join(__dirname, "../../..");
const SHOTS = path.join(ROOT, "pr-screenshots/prijsoptie-per-deelnemer");
const OUT = path.join(ROOT, "docs/handleidingen/prijsoptie-per-deelnemer.pdf");

type Step = { text: string; shot: string; height?: number };

const PLAYER: Step[] = [
  { text: "De speler kiest bovenaan de eigen prijs, kiest <b>Groep</b> en voegt met <b>Lid toevoegen</b> de anderen toe. Elk groepslid krijgt eerst dezelfde prijs als de inschrijver.", shot: "1-standaard-zelfde-als-leider" },
  { text: "Betaalt iemand een andere prijs? Dan kiest de speler die bij <b>Prijsoptie van dit groepslid</b>. Onderaan staat het nieuwe totaal.", shot: "2-eigen-tarief-per-lid" },
];

const ONE_PERSON: Step[] = [
  { text: "Open je lessenreeks en zoek de groep in de lijst met inschrijvingen. Klik op de drie puntjes naast de groep.", shot: "3a-groep-in-de-lijst" },
  { text: "Klik op <b>Details bekijken</b>.", shot: "3b-menu-details-bekijken" },
  { text: "Klik bovenaan op <b>Groepsleden</b>.", shot: "3c-venster-van-de-groep" },
  { text: "Klik op het potlood naast de persoon die een andere prijs moet krijgen. Staat er <b>Verschillend per lid</b>, dan betaalt niet iedereen hetzelfde.", shot: "4-groep-verschillend-per-lid" },
  { text: "Kies bij <b>Prijsoptie</b> de juiste prijs en klik op <b>Opslaan</b>. Alleen deze persoon verandert.", shot: "5-een-lid-aanpassen" },
];

const WHOLE_GROUP: Step[] = [
  { text: "Open het venster van de groep op <b>Groepsleden</b> (stap 1 tot 3 hierboven). Kies een prijs bij <b>Prijsoptie (hele groep)</b>. Alle leden krijgen die prijs, meteen en zonder op Opslaan te klikken.", shot: "6-hele-groep-zelfde-tarief" },
];

function steps(list: Step[]): string {
  return list.map((step, i) => {
    const image = fs.readFileSync(path.join(SHOTS, `${step.shot}.jpg`)).toString("base64");
    return `<section><p><span>${i + 1}</span>${step.text}</p><img src="data:image/jpeg;base64,${image}"></section>`;
  }).join("");
}

test("handleiding: prijsoptie per deelnemer", async ({ page }) => {
  test.skip(!process.env.MAKE_HANDLEIDING, "Enkel met MAKE_HANDLEIDING=1");
  await page.setContent(`<!doctype html><html lang="nl"><head><meta charset="utf-8"><style>
    body { font: 12pt/1.5 -apple-system, "Segoe UI", Arial, sans-serif; color: #1f2937; margin: 0; }
    h1 { color: #2D5016; font-size: 21pt; margin: 0 0 8px; }
    h2 { color: #2D5016; font-size: 15pt; margin: 24px 0 8px; break-after: avoid; }
    section { break-inside: avoid; margin: 0 0 18px; }
    p { margin: 0 0 8px; }
    section span { display: inline-block; width: 22px; height: 22px; margin-right: 8px; border-radius: 50%;
      background: #2D5016; color: #fff; text-align: center; font-size: 10pt; line-height: 22px; }
    img { display: block; max-width: 100%; max-height: 150mm; border: 1px solid #d1d5db; border-radius: 6px; }
    aside { break-inside: avoid; border-left: 4px solid #2D5016; background: #f4f1e8; padding: 10px 14px; }
    .page { break-before: page; }
  </style></head><body>
    <h1>Een andere prijs per persoon in een groep</h1>
    <p>In een groep kan iedereen nu een eigen prijs hebben, bijvoorbeeld voor leden, niet-leden en jeugd.</p>
    <aside><b>Let op.</b> Controleer de prijzen vóór er betaald wordt. Zodra er voor iemand van de groep een betaling
    loopt of gelukt is, kan je de prijs van niemand in die groep nog aanpassen.</aside>
    <h2>Wat je spelers zien bij het inschrijven</h2>
    ${steps(PLAYER)}
    <h2 class="page">De prijs van één persoon aanpassen</h2>
    ${steps(ONE_PERSON)}
    <h2 class="page">De hele groep dezelfde prijs geven</h2>
    <p>Vroeger veranderde de hele groep mee wanneer je één persoon aanpaste. Nu niet meer: wil je iedereen dezelfde prijs geven, gebruik dan de keuzelijst van de groep.</p>
    ${steps(WHOLE_GROUP)}
  </body></html>`);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  await page.pdf({
    path: OUT, format: "A4", printBackground: true,
    margin: { top: "16mm", bottom: "16mm", left: "16mm", right: "16mm" },
  });
});
