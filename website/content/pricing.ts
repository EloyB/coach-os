/**
 * Site-wide visibility toggle voor alles rond tarieven (homepage-sectie,
 * /prijzen-pagina, nav-link, sitemap). Staat live sinds de prijzen vastliggen.
 */
export const PRICING_VISIBLE: boolean = true;

/**
 * Aanmelden verloopt voorlopig persoonlijk: clubs bellen of mailen ons eerst.
 * De CTA's leiden daarom naar de contactsectie, niet naar self-service registratie.
 */
export const CONTACT_HREF = "#contact";

export type Billing = "monthly" | "yearly";

export interface PricingTier {
  id: string;
  name: string;
  tagline: string;
  /** €/maand. */
  priceMonthly: number;
  /** €/jaar (2 maanden gratis t.o.v. de maandprijs). */
  priceYearly: number;
  /** Tijdelijke actie op het eerste jaar, getoond bij jaarbetaling. */
  yearlyOffer?: string;
  /** Korte limiet-regel onder de prijs, bv. "tot 60 leerlingen". */
  studentLimit: string;
  /** CTA-knop op de kaart. */
  cta: { label: string; href: string };
  /** 5–6 kernpunten per kaart. */
  features: string[];
}

export const PRICING_HEADING = "Eerlijke tarieven, voor elke clubmaat";
export const PRICING_SUB =
  "Je kiest een vast plan op basis van je aantal actieve leerlingen (tot 60, 200 of 500), met een onbeperkt aantal trainers. Geen jaarcontract: maandelijks opzegbaar, of betaal per jaar en krijg 2 maanden gratis.";

/** Voorlopig geen online aanmelding: elke club start persoonlijk op via contact. */
export const PRICING_ONBOARDING_NOTE =
  "Aanmelden kan voorlopig enkel persoonlijk. Bel of mail ons: we bekijken samen welke oplossing het best bij je club past en starten je 30 dagen gratis proef op.";
export const PRICING_VAT_NOTE = "Alle prijzen zijn excl. btw.";
/** Anker: elk plan bevat alles, je kiest enkel op grootte. */
export const PRICING_INCLUDED_NOTE =
  "Elk plan bevat alle functies: onbeperkt trainers, planningsalgoritme, kampen en betalingen. Je kiest enkel op basis van je aantal actieve leerlingen.";

export const PRICING_TIERS: PricingTier[] = [
  {
    id: "starter",
    name: "Game",
    tagline: "Voor zelfstandige coaches en kleine clubs.",
    priceMonthly: 25,
    priceYearly: 250,
    studentLimit: "tot 60 actieve leerlingen",
    cta: { label: "Neem contact op", href: CONTACT_HREF },
    features: [
      "Onbeperkt aantal trainers",
      "Planningsalgoritme",
      "Kampen en lessenreeksen",
      "Cash- en online betalingen",
    ],
  },
  {
    id: "club",
    name: "Set",
    tagline: "Voor tennis- en padelclubs met meerdere trainers.",
    priceMonthly: 49,
    priceYearly: 490,
    studentLimit: "tot 200 actieve leerlingen",
    cta: { label: "Neem contact op", href: CONTACT_HREF },
    features: [
      "Alles uit Game",
      "Tot 200 actieve leerlingen",
      "Prioritaire ondersteuning (reactie binnen 48 uur)",
    ],
  },
  {
    id: "groot",
    name: "Match",
    tagline: "Voor grote clubs met een druk lesseizoen.",
    priceMonthly: 89,
    priceYearly: 890,
    // shortcut: statische tekst, met de hand verwijderen na 30/06/2027. Bedrag en datum
    // staan ook in backend SubscriptionPlanCatalog.
    yearlyOffer:
      "Eerste jaar €800, daarna €890 per jaar. Voor nieuwe abonnees die afsluiten tot en met 30/06/2027.",
    studentLimit: "tot 500 actieve leerlingen",
    cta: { label: "Neem contact op", href: CONTACT_HREF },
    features: [
      "Alles uit Set",
      "Tot 500 actieve leerlingen",
      "Vaste contactpersoon",
      "Uitgebreide opstartbegeleiding",
    ],
  },
];

/** "Hoe werkt de prijs?": uitlegblokken op de /prijzen-pagina. */
export const PRICING_EXPLAINER_HEADING = "Hoe werkt de prijs?";
export const PRICING_EXPLAINER: Array<{ title: string; body: string }> = [
  {
    title: "Een vast plan per groep actieve leerlingen, niet per trainer",
    body: "Je plan hangt af van het aantal unieke leerlingen met een bevestigde inschrijving binnen het jaar. Trainers en jobstudenten voeg je onbeperkt toe, zonder meerkost.",
  },
  {
    title: "Ruime marge, zachte overschrijding",
    body: "Boven je limiet zit nog 10% speling. Daarboven reken je een kleine meerprijs per extra leerling af, één keer per jaar. Zit je structureel hoger, dan stellen we gewoon een upgrade voor.",
  },
  {
    title: "Nooit geblokkeerd",
    body: "Inschrijvingen blijven altijd werken, ook als je boven je limiet zit. We blokkeren nooit midden in een seizoen, want je leerlingen mogen daar niet de dupe van zijn.",
  },
];

/**
 * Vergelijkingsmatrix voor de /prijzen-pagina. Waarden:
 * - `true` / `false` → ✓ / minus-icoon
 * - string → tekst (bv. limieten)
 */
export interface CompareGroup {
  label: string;
  rows: Array<{
    feature: string;
    /** Geïndexeerd op tier-id uit `PRICING_TIERS`. */
    values: Record<string, boolean | string>;
  }>;
}

export const PRICING_COMPARE: CompareGroup[] = [
  {
    label: "Limieten",
    rows: [
      {
        feature: "Actieve leerlingen",
        values: { starter: "Tot 60", club: "Tot 200", groot: "Tot 500" },
      },
      {
        feature: "Trainers",
        values: {
          starter: "Onbeperkt",
          club: "Onbeperkt",
          groot: "Onbeperkt",
        },
      },
    ],
  },
  {
    label: "Lessenplanning",
    rows: [
      {
        feature: "Lessenreeksen en kampen",
        values: { starter: true, club: true, groot: true },
      },
      {
        feature: "Planningsalgoritme",
        values: { starter: true, club: true, groot: true },
      },
      {
        feature: "Formulierbouwer per lessenreeks",
        values: { starter: true, club: true, groot: true },
      },
      {
        feature: "Bevestiging via een link",
        values: { starter: true, club: true, groot: true },
      },
    ],
  },
  {
    label: "Betalingen",
    rows: [
      {
        feature: "Cash registratie per inschrijving",
        values: { starter: true, club: true, groot: true },
      },
      {
        feature: "Online betalingen (Mollie)",
        values: { starter: true, club: true, groot: true },
      },
    ],
  },
  {
    label: "Beheer & ondersteuning",
    rows: [
      {
        feature: "E-mailondersteuning",
        values: { starter: true, club: true, groot: true },
      },
      {
        feature: "Prioritaire ondersteuning (reactie binnen 48 uur)",
        values: { starter: false, club: true, groot: true },
      },
      {
        feature: "Vaste contactpersoon",
        values: { starter: false, club: false, groot: true },
      },
    ],
  },
];

export interface PricingFaqEntry {
  q: string;
  a: string;
}

export const PRICING_FAQ_HEADING =
  "Veelgestelde vragen over de prijs van CoachOS";
export const PRICING_FAQ: PricingFaqEntry[] = [
  {
    q: "Wat kost lessenplanning-software voor een tennis- of padelclub?",
    a: "CoachOS kost vanaf €25 per maand voor tot 60 actieve leerlingen (Game), €49 per maand voor tot 200 (Set) en €89 per maand voor tot 500 (Match), telkens met een onbeperkt aantal trainers. Alle prijzen zijn excl. btw. Betaal je per jaar, dan krijg je 2 maanden gratis.",
  },
  {
    q: "Hoe meld ik mijn club aan?",
    a: "Voorlopig verloopt elke aanmelding persoonlijk. Je belt of mailt ons, we bekijken samen welke oplossing het best bij je club past en zetten alles voor je klaar. Zo ben je meteen goed vertrokken.",
  },
  {
    q: "Wat telt als een actieve leerling?",
    a: "Een unieke persoon met minstens één bevestigde inschrijving in een lessenreeks of kamp binnen het facturatiejaar. Wie annuleert vóór de start telt niet mee, en dezelfde leerling in meerdere reeksen telt maar één keer. Broers en zussen onder hetzelfde ouder-e-mailadres tellen apart.",
  },
  {
    q: "Betaal ik per trainer?",
    a: "Nee. Het aantal trainers is altijd onbeperkt. Je plan hangt enkel af van het aantal actieve leerlingen. Zo kan je gerust met part-time trainers en jobstudenten werken zonder accounts te delen.",
  },
  {
    q: "Maandelijks of jaarlijks?",
    a: "Allebei kan. Maandelijks is volledig opzegbaar. Betaal je per jaar, dan krijg je 2 maanden gratis (bv. €250 i.p.v. €300 voor Game). Maandbetaling verloopt via automatische afschrijving; jaarbetaling kan ook op factuur.",
  },
  {
    q: "Is er een gratis proefperiode?",
    a: "Ja. Na een korte kennismaking zetten we je club klaar en probeer je CoachOS 30 dagen volledig gratis, met alle functies en zonder betaalgegevens vooraf. Je beslist pas daarna of je doorgaat.",
  },
  {
    q: "Wat als ik boven mijn limiet ga?",
    a: "Geen paniek: inschrijvingen worden nooit geblokkeerd. Boven je limiet zit nog 10% marge. Daarboven reken je een kleine meerprijs per extra leerling af bij je verlenging. Zit je er structureel boven, dan stellen we een upgrade voor. Dat is meestal voordeliger.",
  },
  {
    q: "Zit btw inbegrepen?",
    a: "Nee, alle bedragen zijn excl. btw. Voor Belgische klanten geldt 21%; je btw-nummer komt op de factuur. Voor Nederlandse klanten met een geldig btw-nummer wordt de btw verlegd.",
  },
  {
    q: "Kan ik opzeggen of veranderen van plan?",
    a: "Upgraden kan altijd, pro rata aangerekend. Een maandabonnement zeg je op tegen de volgende factuurdatum; downgraden gaat in bij je volgende verlenging. Geen jaarcontract, geen verborgen kosten.",
  },
];
