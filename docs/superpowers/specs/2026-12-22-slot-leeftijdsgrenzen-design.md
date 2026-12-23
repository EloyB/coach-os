# Leeftijdsgrenzen per weekslot (#418)

## Doel
Scholen en clubs maken één lessenreeks voor jeugd en volwassenen. Een weekslot (`WeeklyTemplateEntry`) krijgt optioneel een minimum- en maximumleeftijd, zodat planning, handmatig inplannen en de publieke inschrijving er rekening mee houden en aparte reeksen per leeftijdscategorie niet meer nodig zijn.

## Beslissingen
- **Aanpak:** één gedeelde regel (`SlotAgeRules`) die de planner, het handmatig inplannen en de publieke inschrijving allemaal gebruiken. Niet enkel in de planner, want dan lopen de regels uiteen.
- **Peildatum:** de startdatum van de reeks, zoals de bestaande leeftijdsgrens van de reeks (`EnrollmentAgeRules`). De indeling blijft zo stabiel voor de hele reeks.
- **Grenzen:** beide optioneel en inclusief. De maximumleeftijd van een slot kan niet boven die van de reeks liggen; de minimumleeftijd mag er wel onder liggen (de reeksgrens blijft bij de inschrijving gelden).
- **Onbekende leeftijd:** geen geboortedatum blokkeert niets, zoals bij de reeksgrens.
- **Groepen:** het slot moet voor elk lid passen.
- **Handmatig inplannen en verplaatsen:** harde blokkade (400). Anders dan het maximum van #387, dat een waarschuwing blijft.
- **Publieke inschrijving:** tijdvakken buiten je leeftijd staan grijs ("Niet voor jouw leeftijd"). Een tijdvak met parallelle banen is kiesbaar zodra één baan past; de keuze gaat enkel naar de banen die passen. De eis voor het minimum aantal tijdvakken telt enkel wat er voor jou te kiezen valt. Past niets, dan kun je je toch inschrijven met een uitleg.
- **Bestaande data:** sloten zonder grenzen werken ongewijzigd. Wie na een wijziging buiten de grenzen valt, wordt in de planning gemarkeerd, niet stilzwijgend verplaatst.
- `SlotSuggestionService` valt weg uit de scope: die maakt suggesties uit trainerbeschikbaarheid en kent geen speler.

## Niet gedekt (vervolg)
- Alternatief slot dat een speler zelf kiest (#473) en verplaatsingsverzoeken (`RescheduleRequestService`): die kijken nog niet naar de leeftijd van het slot.
- Een lid toevoegen aan een groep die al op een slot staat: wordt wel gemarkeerd, niet geblokkeerd.
- De wizard-kalender maakt sloten zonder leeftijd aan; die stel je in via het slotvenster.
