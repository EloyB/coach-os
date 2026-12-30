// Bouwt de gids: gids.template.html + screenshots/ -> gids.html (tijdelijk) -> PDF.
// Gebruik: node docs/guides/leeftijdsgroepen/build.mjs   (vanuit de root van de repo, na `cd frontend && bun install`)
// In de template staat @@naam|bijschrift@@ voor een screenshot uit screenshots/naam.png.
import { chromium } from "../../../frontend/node_modules/@playwright/test/index.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const NARROW = new Set(["slot-dialoog", "groep-dialoog", "lesmoment-bewerken", "flow-aanpassen", "flow-detail", "flow-bevestigen"]);
const template = fs.readFileSync(path.join(dir, "gids.template.html"), "utf8");
const html = template.replace(/@@([^|@]+)\|([^@]+)@@/g, (_, name, caption) => {
  const b64 = fs.readFileSync(path.join(dir, "screenshots", `${name}.png`)).toString("base64");
  const cls = NARROW.has(name) ? ' class="narrow"' : "";
  return `<figure${cls}><img src="data:image/png;base64,${b64}"><figcaption>${caption}</figcaption></figure>`;
});
const tmp = path.join(dir, ".gids.build.html");
fs.writeFileSync(tmp, html);

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("file://" + tmp);
await page.pdf({
  path: path.join(dir, "CoachOS-leeftijdsgrenzen-uitleg.pdf"),
  format: "A4",
  printBackground: true,
  margin: { top: "16mm", bottom: "16mm", left: "14mm", right: "14mm" },
});
await browser.close();
fs.rmSync(tmp);
console.log("Gebouwd: CoachOS-leeftijdsgrenzen-uitleg.pdf");
