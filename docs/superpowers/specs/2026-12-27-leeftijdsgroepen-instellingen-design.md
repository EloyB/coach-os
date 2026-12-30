# Leeftijdsgroepen per organisatie (#418)

## Doel
Een admin legt in Instellingen de leeftijdsgroepen vast die zijn of haar club altijd hanteert (bv. Kleuters 4–6, Jeugd 7–12), elk met een naam, een leeftijdsbereik en een kleur. Die groepen zijn de sjablonen in de wizard en bepalen de kleur van een slot, zodat clubs niet vastzitten aan de vaste indeling Jeugd/Tieners/Volwassenen.

## Beslissingen
- **Sjabloon, geen koppeling.** Een slot bewaart enkel zijn eigen `MinAge`/`MaxAge`. De kleur volgt uit de groep met precies dezelfde grenzen. Geen nieuwe kolom op `WeeklyTemplateEntries`, dus geen migratie van sloten en geen regels bij het verwijderen van een groep.
- **Geen groep = standaardgroepen.** Een organisatie zonder eigen groepen ziet Jeugd 3–6, Tieners 13–17 en Volwassenen 16+ en behoudt de afgeleide kleuren (tot en met 12 groen, tot en met 17 roze, vanaf 16 indigo). Bestaande organisaties merken niets. Een lege lijst opslaan zet de organisatie terug op de standaardgroepen.
- **Met eigen groepen: exacte match.** Een slot krijgt de kleur van de groep met dezelfde grenzen, anders grijs met enkel de cijfers. In de legenda heet dat "Andere leeftijd". "Iedereen" (geen grenzen) is altijd grijs en niet bewerkbaar.
- **Opslag:** nieuwe tabel `AgeGroups` (organisatie, naam, min, max, kleur, volgorde). De hele lijst wordt in één keer vervangen (`PUT /organization/age-groups`), zodat de validatie over de lijst atomair is. `GET` mag elke ingelogde gebruiker, `PUT` enkel een admin. De lijst staat gesorteerd op minimumleeftijd.
- **Regels:** naam verplicht, hoogstens 40 tekens en uniek binnen de organisatie (hoofdletterongevoelig); minstens één leeftijd, tussen 0 en 99, vanaf ≤ tot en met; twee groepen kunnen niet dezelfde leeftijden hebben (anders is de kleur dubbelzinnig); maximaal 12 groepen.
- **Kleuren:** vaste set van 8 (groen, blauwgroen, limoen, roze, fuchsia, paars, indigo, cyaan). Geen oranje of blauw: die horen bij de status van een slot. Geen vrije kleurkiezer, zodat alles leesbaar blijft.
- **UI (optie C van de ontwerpvoorstellen):** een lijst met een "Aanpassen"-knop per groep, en een venster met een live voorbeeldtegel, naam, vanaf, tot en met en de kleuren. Beginstand: de standaardgroepen met de knop "Eigen groepen instellen", die met die drie begint.
- **Wijzigen heeft geen gevolgen voor data:** een groep aanpassen of verwijderen verandert nooit de leeftijd van een bestaand slot, enkel zijn kleur.
- **Opruimen:** `AgeGroups` valt onder het verwijderen van een organisatie (`OrganizationOffboardingRepository`).

## Niet in deze wijziging
- Een slot koppelen aan een groep, of de naam van de groep op de tegel tonen (de band toont de cijfers).
- Het publieke inschrijfformulier: dat toont al de cijfers van het slot.
- `YouthMaxAge` voor de tariefcategorie: dat is een andere grens.
- Een waarschuwing "N sloten worden grijs" bij het aanpassen van een groep.
