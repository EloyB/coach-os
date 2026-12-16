# Organisaties verwijderen na de bewaartermijn (#262)

De voorwaarden (art. 14) en de verwerkersovereenkomst (art. 10) beloven: na het einde van een abonnement
of een proef zonder abonnement worden alle gegevens van de club binnen 90 dagen verwijderd.
`OrganizationRetentionWorker` doet dat automatisch. Hij staat **standaard uit**.

Een opgezegd abonnement staat vanaf de dag na `CancelAt` op enkel-lezen: inloggen, raadplegen,
exporteren, spelers wissen (AVG) en een nieuw plan kiezen blijven werken (`SubscriptionAccessService`).

## Instellingen

`OrganizationRetention` in appsettings (productie: env `OrganizationRetention__…` op de API):

| Instelling | Standaard | Betekenis |
|---|---|---|
| `Enabled` | `false` | Job aan/uit |
| `DryRun` | `true` | Enkel tellen en loggen: geen mails, geen planning, geen verwijdering |

Nodig naast de job: `SuperAdmin__Email` (meldingen voor manuele afhandeling) en `App__FrontendBaseUrl` (link
naar de export in de mail). De job draait elk uur, enkel tussen 8u en 18u Brusselse tijd.

## Verloop per club

1. **30 dagen vóór** einde + 90 dagen: verwijderdatum vastgelegd en eerste mail naar het mailadres van de
   organisatie (nooit minder dan 30 dagen vooraf, ook niet als de job lang uit stond).
2. **7 dagen vóór** die datum: laatste mail.
3. **Op de datum**, en pas als de laatste mail echt verstuurd is: verwijderen via de offboarding (`Trigger=Retention`).

De job draagt de club over aan de superadmin (één mail, de club blijft bestaan) als:

- de club **facturen** heeft (`SubscriptionPayments`, wettelijke bewaarplicht; anonimiseren volgt in #356), of
- de **laatste mail onbestelbaar** is (de outbox gaf het op na al haar pogingen).

Gaat de club verder (een plan, een deal, een verlengde proef), dan vervalt de planning. Kreeg de club al
een verwijdermail, dan krijgt ze ook een mail dat de verwijdering niet doorgaat. Verlopen proeven worden
overgeslagen zolang `Billing:EnforceTrialExpiry` uit staat, want die clubs hebben nog volledige toegang.

## Aanzetten op productie

1. `OrganizationRetention__Enabled=true` (DryRun blijft `true`), deployen.
2. Na een run (binnen het uur, tussen 8u en 18u) in Grafana/Loki de regel `Organisatieretentie …` nakijken:
   aantallen eerste mails, laatste mails, verwijderingen, overdrachten aan de superadmin. Controleer bij
   twijfel de betrokken organisaties in de database (`Subscriptions` + `Organizations.Email`).
3. Kloppen de aantallen: `OrganizationRetention__DryRun=false`. Vanaf dan vertrekken echte mails; de eerste
   verwijderingen volgen ten vroegste 30 dagen later.
4. Organisaties zonder mailadres worden overgeslagen en gelogd (`zonder mailadres overgeslagen`): vul het
   adres aan, anders worden ze nooit verwittigd en dus nooit verwijderd.

## Manuele afhandeling (melding aan de superadmin)

- **Facturen:** de club niet verwijderen; wachten op #356 of manueel anonimiseren.
- **Onbestelbaar adres:** contact zoeken via een andere weg (beheerder, telefoon). Daarna de organisatie
  manueel verwijderen via de superadmin, of het adres aanpassen en `ScheduledDeletionOn`/`DeletionStage`
  op `NULL` zetten, zodat de job opnieuw begint met een eerste mail.

## Uitzetten

`OrganizationRetention__Enabled=false` en de API herstarten. Geplande datums blijven staan. Bij het opnieuw
aanzetten schuift een gemiste laatste mail de datum op tot 7 dagen na die mail.
