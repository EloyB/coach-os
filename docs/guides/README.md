# Gidsen voor gebruikers

Uitleg per feature voor de eindgebruikers (beheerders en trainers van een tennisschool), in begrijpelijk Nederlands met screenshots en zo min mogelijk techniek.

Elke gids heeft een eigen map:

| Map | Inhoud |
|---|---|
| `leeftijdsgroepen/` | Leeftijdsgrenzen per tijdslot en leeftijdsgroepen in Instellingen (#418) |

## Opbouw van een gids

- `gids.template.html`: de tekst. `@@naam|bijschrift@@` voegt `screenshots/naam.png` in.
- `screenshots/`: de beelden. Maak ze op demo-data, nooit met echte klantgegevens (AVG).
- `build.mjs`: bouwt de PDF. Draai `node docs/guides/<gids>/build.mjs` vanuit de root, na `cd frontend && bun install`.
- De PDF staat er ook in, zodat je hem direct kunt doorsturen.

Pas je de tekst of een screenshot aan, bouw dan de PDF opnieuw en commit hem mee.
