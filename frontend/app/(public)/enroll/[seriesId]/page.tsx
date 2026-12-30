"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { OrganizationTermsAcceptance } from "@/components/forms/organization-terms";
import { DescriptionView } from "@/components/forms/rich-text-editor";
import { EnrollmentLegalNotice } from "@/components/forms/enrollment-legal-notice";
import { TogetherWithOthersField } from "@/components/forms/together-with-others-field";
import {
  CalendarDays,
  MapPin,
  Users,
  Euro,
  Cake,
  CheckCircle2,
  Copy,
  Plus,
  Trash2,
  X,
  Check,
} from "lucide-react";

import {
  getPublicLessonSeries,
  getEnrollmentForm,
  submitEnrollment,
} from "@/lib/api/enrollments";
import type {
  PublicLessonSeriesDto,
  EnrollmentFormDto,
  FormFieldDto,
} from "@/lib/api/enrollments";
import { getPublicTimeSlots } from "@/lib/api/timeSlots";
import { formatAgeLimits, slotFitsAll } from "@/lib/slot-age";
import type { TimeSlotDto } from "@/lib/api/timeSlots";
import { LESSON_LEVELS } from "@/lib/api/lessonSeries";
import { type LessonSeriePriceDto } from "@/lib/api/lessonSeriePrices";
import { getAuthUser } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { LogoMark } from "@/components/ui/logo-mark";
import { Spinner } from "@/components/ui/spinner";
import { formatDateNL } from "@/lib/date-utils";
import Link from "next/link";

// ─── Constants ───────────────────────────────────────────────────────────────

const FIELD_TYPE_MULTIPLE_CHOICE = 2;
const FIELD_TYPE_YES_NO = 3;

const PREF_AVAILABLE = 1;
const PREF_PREFERRED = 2;
const PREF_UNAVAILABLE = 3;

const DAY_NAMES = [
  "Maandag",
  "Dinsdag",
  "Woensdag",
  "Donderdag",
  "Vrijdag",
  "Zaterdag",
  "Zondag",
];

type GroupMember = {
  name: string;
  email: string;
  dateOfBirth: string;
  hasOwnEmail: boolean;
  /** Leeg = dezelfde prijsoptie als de leider. */
  priceOptionId: string;
  /** Antwoorden op de extra vragen van dit groepslid, per formulierveld. */
  fieldValues: Record<string, string>;
};

function emptyMember(): GroupMember {
  return { name: "", email: "", dateOfBirth: "", hasOwnEmail: false, priceOptionId: "", fieldValues: {} };
}

/** De stappen van het inschrijfformulier. Welke stappen er zijn, hangt af van de reeks (zie `steps`). */
type StepId = "you" | "people" | "together" | "availability";

type MemberErrors = {
  name?: string;
  email?: string;
  dateOfBirth?: string;
  /** Fouten op de extra vragen van dit groepslid, per formulierveld. */
  fields?: Record<string, string>;
};

/** De antwoorden van één persoon (leider of groepslid) op de extra vragen. */
type AnswerScope = {
  /** Maakt de radio-groepen per persoon uniek. */
  idPrefix: string;
  values: Record<string, string>;
  errors: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Valideert een geboortedatum (yyyy-MM-dd uit een date-input). Spiegelt de
 * backendregels in DateOfBirthRules, zodat de gebruiker de fout hier al ziet.
 */
function validateBirthDate(value: string): string | undefined {
  if (!value.trim()) return "Geboortedatum is verplicht";

  const parsed = new Date(value + "T00:00:00");
  if (Number.isNaN(parsed.getTime())) return "Ongeldige geboortedatum";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (parsed > today) return "Geboortedatum kan niet in de toekomst liggen";

  const maxAge = 120;
  const oldest = new Date(today);
  oldest.setFullYear(oldest.getFullYear() - maxAge);
  if (parsed < oldest) return "Controleer de geboortedatum";

  return undefined;
}

/** Leeftijd in hele jaren op een peildatum (yyyy-MM-dd strings). */
function ageOn(dob: string, onDate: string): number | null {
  if (!dob || !onDate) return null;
  const b = new Date(dob + "T00:00:00");
  const d = new Date(onDate + "T00:00:00");
  if (Number.isNaN(b.getTime()) || Number.isNaN(d.getTime())) return null;
  let age = d.getFullYear() - b.getFullYear();
  const m = d.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && d.getDate() < b.getDate())) age--;
  return age;
}

function inputClass(hasError: boolean) {
  return `w-full border rounded-lg px-3 py-2 text-sm outline-none transition-colors focus:ring-2 focus:ring-tennis-green/20 ${
    hasError
      ? "border-red-300 focus:border-red-400 bg-red-50"
      : "border-gray-300 focus:border-tennis-green"
  }`;
}

// iOS Safari negeert de breedte van een <input type="date"> zonder appearance-none,
// waardoor het veld uit z'n container puilt. min-w-0 laat het krimpen binnen flex/grid.
function dateInputClass(hasError: boolean) {
  return `${inputClass(hasError)} appearance-none min-w-0`;
}

// Legende: icoon in een gekleurde ring + label, zodat elk niveau ook zonder
// kleur (kleurenblindheid) herkenbaar is aan zijn vorm.
function PrefLegend() {
  const t = useTranslations("enrollments");
  const items = [
    { icon: "check", color: "#22c55e", label: t("pref_preferred") },
    { icon: "question", color: "#f97316", label: t("pref_available") },
    { icon: "x", color: "#ef4444", label: t("pref_unavailable") },
  ] as const;
  return (
    <>
      {items.map((it) => (
        <div key={it.label} className="flex items-center gap-1.5">
          <span
            className="inline-flex h-5 w-5 items-center justify-center rounded-full border-2"
            style={{ borderColor: it.color, color: it.color }}
          >
            {it.icon === "check" ? (
              <Check size={11} strokeWidth={3} />
            ) : it.icon === "question" ? (
              <span className="text-[10px] font-bold leading-none">?</span>
            ) : (
              <X size={11} strokeWidth={3} />
            )}
          </span>
          {it.label}
        </div>
      ))}
    </>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function EnrollPage() {
  const { seriesId } = useParams<{ seriesId: string }>();
  const t = useTranslations("enrollments");
  const tAge = useTranslations("slotAge");

  const [series, setSeries] = useState<PublicLessonSeriesDto | null>(null);
  const [form, setForm] = useState<EnrollmentFormDto | null>(null);
  const [timeSlots, setTimeSlots] = useState<TimeSlotDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // De versie waarmee akkoord gegaan is: wijzigen de voorwaarden, dan staat het vinkje vanzelf weer uit.
  const [acceptedTermsId, setAcceptedTermsId] = useState<string | null>(null);
  const [showTermsError, setShowTermsError] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Form values
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [baseErrors, setBaseErrors] = useState<{
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    dateOfBirth?: string;
  }>({});

  // Availability preferences, keyed per uur-groep (dayOfWeek|startTime|endTime),
  // niet per individueel slot — parallelle banen op hetzelfde uur delen één keuze.
  const [preferences, setPreferences] = useState<Record<string, number>>({});

  // Gekozen maximum aantal personen per tijdslot; null = nog niet gekozen (dan de eigen groepsgrootte).
  const [maxGroupSizeChoice, setMaxGroupSizeChoice] = useState<number | null>(null);
  // De vraag "Samen met andere spelers?" is verplicht en heeft bewust geen voorselectie, zodat ze niet
  // zomaar overgeslagen wordt. "Liever niet" is een keuze (maximum = eigen groep), geen ontbrekend antwoord.
  const [togetherAnswered, setTogetherAnswered] = useState(false);
  const [togetherError, setTogetherError] = useState(false);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  // Het inschrijvingstype volgt uit de personen: voeg je iemand toe, dan is het een groepsinschrijving.
  const enrollmentType: "solo" | "group" = groupMembers.length > 0 ? "group" : "solo";
  const [selectedPriceOptionId, setSelectedPriceOptionId] = useState<string>("");
  const [memberErrors, setMemberErrors] = useState<Record<number, MemberErrors>>({});
  // De stap waarin de speler zit. Alle ingevulde gegevens blijven hier bewaard, ook als een stap even niet getoond wordt.
  const [step, setStep] = useState<StepId>("you");
  const [priceError, setPriceError] = useState(false);

  const user = getAuthUser();
  const isAdminOrTrainer = user?.role === "Admin" || user?.role === "Trainer";

  // Vouw parallelle banen op hetzelfde uur samen tot één groep. De speler kiest
  // beschikbaarheid per uur; bij submit klappen we de keuze uit naar alle
  // onderliggende weeklyTemplateEntryId's (zie handleSubmit).
  const slotGroups = useMemo(() => {
    const sorted = [...timeSlots].sort(
      (a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime)
    );
    const byKey = new Map<
      string,
      { key: string; dayOfWeek: number; startTime: string; endTime: string; entryIds: string[]; entries: TimeSlotDto[] }
    >();
    for (const slot of sorted) {
      const key = `${slot.dayOfWeek}|${slot.startTime}|${slot.endTime}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.entryIds.push(slot.id);
        existing.entries.push(slot);
      } else {
        byKey.set(key, {
          key,
          dayOfWeek: slot.dayOfWeek,
          startTime: slot.startTime,
          endTime: slot.endTime,
          entryIds: [slot.id],
          entries: [slot],
        });
      }
    }
    return Array.from(byKey.values());
  }, [timeSlots]);

  useEffect(() => {
    async function loadData() {
      try {
        const [seriesData, formData, slotsData] = await Promise.all([
          getPublicLessonSeries(seriesId),
          getEnrollmentForm(seriesId),
          getPublicTimeSlots(seriesId),
        ]);
        setSeries(seriesData);
        setForm(formData);
        setTimeSlots(slotsData);
        // Een reeks die enkel groepen toelaat begint met één extra persoon: solo kan er niet.
        setGroupMembers(seriesData.allowSoloEnrollment ? [] : [emptyMember()]);
        // Eén optie? Automatisch geselecteerd. Meerdere? De speler kiest.
        setSelectedPriceOptionId(
          seriesData.priceOptions.length === 1 ? seriesData.priceOptions[0].id : ""
        );
      } catch {
        setError("Lessenreeks niet gevonden.");
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [seriesId]);

  // Reset alle formuliervelden zodat iemand meteen een nieuwe inschrijving kan
  // doen zonder de pagina te verversen. Ververst ook de reeks zodat het aantal
  // ingeschrevenen/vrije plekken klopt na de vorige inschrijving.
  async function resetForm() {
    setSubmitted(false);
    setSubmitError(null);
    setStep("you");
    setPriceError(false);
    setAcceptedTermsId(null);
    setShowTermsError(false);
    setFirstName("");
    setLastName("");
    setEmail("");
    setPhone("");
    setDateOfBirth("");
    setFieldValues({});
    setFieldErrors({});
    setBaseErrors({});
    setPreferences({});
    setMaxGroupSizeChoice(null);
    setTogetherAnswered(false);
    setTogetherError(false);
    setGroupMembers(series && !series.allowSoloEnrollment ? [emptyMember()] : []);
    setMemberErrors({});
    setSelectedPriceOptionId(
      series && series.priceOptions.length === 1 ? series.priceOptions[0].id : ""
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const fresh = await getPublicLessonSeries(seriesId);
      setSeries(fresh);
    } catch {
      // Niet fataal — het formulier is al gereset.
    }
  }

  // ─── Field helpers ──────────────────────────────────────────────────────

  function setFieldValue(fieldId: string, value: string) {
    setFieldValues((prev) => ({ ...prev, [fieldId]: value }));
    if (fieldErrors[fieldId]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[fieldId];
        return next;
      });
    }
  }

  // Minimum aantal tijdvakken (uur-groepen) met "Beschikbaar" (1) of "Voorkeur" (2);
  // "Niet beschikbaar" (3) telt niet mee. Begrensd door het aantal tijdvakken.
  // Een tijdvak kan voor een bepaalde leeftijd zijn (#418). Voor een groep moet het voor elk lid passen. Een tijdvak
  // met parallelle banen is kiesbaar zodra minstens één baan past; de keuze gaat enkel naar de banen die passen.
  const participantAges = series
    ? [dateOfBirth, ...(enrollmentType === "group" ? groupMembers.map((m) => m.dateOfBirth) : [])].map(
        (dob) => ageOn(dob, series.startDate),
      )
    : [];
  const fittingEntryIds = (group: (typeof slotGroups)[number]) =>
    group.entries.filter((entry) => slotFitsAll(entry, participantAges)).map((entry) => entry.id);
  const eligibleGroups = slotGroups.filter((group) => fittingEntryIds(group).length > 0);
  const isGroupEligible = (group: (typeof slotGroups)[number]) => fittingEntryIds(group).length > 0;

  // De eis kan nooit hoger zijn dan wat er voor deze deelnemer te kiezen valt.
  const requiredSlots =
    slotGroups.length > 0
      ? Math.min(series?.minimumAvailableSlots ?? 1, eligibleGroups.length)
      : 0;
  const availableSlotCount = eligibleGroups.filter((group) => {
    const pref = preferences[group.key];
    return pref === 1 || pref === 2;
  }).length;

  function setPreference(groupKey: string, pref: number) {
    setPreferences((prev) => ({ ...prev, [groupKey]: pref }));
    setSlotsError(null);
  }

  function addGroupMember() {
    if (groupMembers.length >= 3) return;
    setGroupMembers((prev) => [...prev, emptyMember()]);
  }

  function removeGroupMember(index: number) {
    setGroupMembers((prev) => prev.filter((_, i) => i !== index));
    setMemberErrors((prev) => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
  }

  function updateGroupMember(
    index: number,
    field: "name" | "email" | "dateOfBirth" | "priceOptionId",
    value: string
  ) {
    setGroupMembers((prev) =>
      prev.map((m, i) => (i === index ? { ...m, [field]: value } : m))
    );
    if (field !== "priceOptionId" && memberErrors[index]?.[field]) {
      setMemberErrors((prev) => {
        const next = { ...prev };
        if (next[index]) next[index] = { ...next[index], [field]: undefined };
        return next;
      });
    }
  }

  function setMemberFieldValue(index: number, fieldId: string, value: string) {
    setGroupMembers((prev) =>
      prev.map((m, i) =>
        i === index ? { ...m, fieldValues: { ...m.fieldValues, [fieldId]: value } } : m
      )
    );
    if (memberErrors[index]?.fields?.[fieldId]) {
      setMemberErrors((prev) => {
        const fields = { ...prev[index]?.fields };
        delete fields[fieldId];
        return { ...prev, [index]: { ...prev[index], fields } };
      });
    }
  }

  function toggleMemberOwnEmail(index: number, hasOwnEmail: boolean) {
    setGroupMembers((prev) =>
      prev.map((m, i) =>
        i === index ? { ...m, hasOwnEmail, email: hasOwnEmail ? m.email : "" } : m
      )
    );
  }

  // Het maximum aantal personen per tijdslot: tussen de eigen groepsgrootte (leider + leden) en wat de reeks
  // toelaat, maar nooit lager dan de eigen groep. Zonder keuze: enkel de eigen groep (niet samenvoegen).
  const ownGroupSize = enrollmentType === "group" ? 1 + groupMembers.length : 1;
  const maxGroupSizeLimit = Math.max(series?.maxGroupSize ?? 1, ownGroupSize);
  const maxGroupSize = Math.min(Math.max(maxGroupSizeChoice ?? ownGroupSize, ownGroupSize), maxGroupSizeLimit);

  // Vetgedrukte delen van de samenvattende zin.
  const highlight = (chunks: React.ReactNode) => (
    <b className="rounded bg-tennis-lime px-1 font-semibold text-tennis-green">{chunks}</b>
  );

  function priceOptions(): LessonSeriePriceDto[] {
    return series?.priceOptions ?? [];
  }

  function formatPriceOption(option: LessonSeriePriceDto): string {
    return `€${option.totalPrice.toFixed(2)} per deelnemer`;
  }

  /** Som van de gekozen opties van leider en leden; null zolang de leider niets koos. */
  function groupTotal(): number | null {
    const priceOf = (id: string) => priceOptions().find((o) => o.id === id)?.totalPrice;
    const leader = priceOf(selectedPriceOptionId);
    if (leader === undefined) return null;
    return groupMembers.reduce((sum, m) => sum + (priceOf(m.priceOptionId) ?? leader), leader);
  }

  // ─── Validation ─────────────────────────────────────────────────────────

  /** Houdt enkel de foutmeldingen van de gegeven velden over, zodat een stap de fouten van andere stappen niet wist. */
  function keepErrorsOf(prev: Record<string, string>, ids: Set<string>) {
    return Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id)));
  }

  /** Stap 1: de gegevens van de leider, de vragen per speler en de gekozen prijsoptie. */
  function checkYou(): boolean {
    const errors: typeof baseErrors = {};
    if (!firstName.trim()) errors.firstName = "Voornaam is verplicht";
    if (!lastName.trim()) errors.lastName = "Achternaam is verplicht";
    if (!email.trim()) errors.email = "E-mailadres is verplicht";
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      errors.email = "Ongeldig e-mailadres";
    if (!phone.trim()) errors.phone = t("form_phone_required");
    const dobError = validateBirthDate(dateOfBirth);
    if (dobError) errors.dateOfBirth = dobError;
    if (series) {
      const leaderAge = ageOn(dateOfBirth, series.startDate);
      if (leaderAge !== null && (leaderAge < series.minAge || leaderAge > series.maxAge)) {
        errors.dateOfBirth = `Leeftijd moet tussen ${series.minAge} en ${series.maxAge} jaar zijn`;
      }
    }
    setBaseErrors(errors);

    const fErrors: Record<string, string> = {};
    for (const field of perParticipantFields) {
      if (field.isRequired && !fieldValues[field.id]?.trim()) {
        fErrors[field.id] = `${field.label} is verplicht`;
      }
    }
    setFieldErrors((prev) => ({
      ...keepErrorsOf(prev, new Set(generalFields.map((f) => f.id))),
      ...fErrors,
    }));

    const priceMissing = priceOptions().length > 0 && !selectedPriceOptionId;
    setPriceError(priceMissing);

    return !priceMissing && Object.keys(errors).length === 0 && Object.keys(fErrors).length === 0;
  }

  /** Stap 2: de extra personen. */
  function checkPeople(): boolean {
    const mErrors: Record<number, MemberErrors> = {};
    if (enrollmentType === "group") {
      groupMembers.forEach((m, i) => {
        const e: MemberErrors = {};
        if (!m.name.trim()) e.name = "Naam is verplicht";
        if (m.hasOwnEmail) {
          if (!m.email.trim()) e.email = "E-mailadres is verplicht";
          else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email))
            e.email = "Ongeldig e-mailadres";
        }
        const memberDobError = validateBirthDate(m.dateOfBirth);
        if (memberDobError) e.dateOfBirth = memberDobError;
        if (series) {
          const memberAge = ageOn(m.dateOfBirth, series.startDate);
          if (memberAge !== null && (memberAge < series.minAge || memberAge > series.maxAge)) {
            e.dateOfBirth = `Leeftijd moet tussen ${series.minAge} en ${series.maxAge} jaar zijn`;
          }
        }
        // Elk groepslid beantwoordt dezelfde verplichte vragen als de leider.
        const memberFieldErrors: Record<string, string> = {};
        for (const field of perParticipantFields) {
          if (field.isRequired && !m.fieldValues[field.id]?.trim()) {
            memberFieldErrors[field.id] = `${field.label} is verplicht`;
          }
        }
        if (Object.keys(memberFieldErrors).length > 0) e.fields = memberFieldErrors;
        if (e.name || e.email || e.dateOfBirth || e.fields) mErrors[i] = e;
      });

      // Dubbele deelnemer (naam + geboortedatum) — spiegelt de backend zonder
      // server-lookup, dus zonder te lekken wie al ingeschreven is.
      const people = [
        `${firstName.trim().toLowerCase()} ${lastName.trim().toLowerCase()}|${dateOfBirth}`,
        ...groupMembers.map((m) => `${m.name.trim().toLowerCase()}|${m.dateOfBirth}`),
      ];
      groupMembers.forEach((m, i) => {
        if (!m.name.trim() || !m.dateOfBirth) return;
        const key = `${m.name.trim().toLowerCase()}|${m.dateOfBirth}`;
        if (people.filter((p) => p === key).length > 1) {
          mErrors[i] = { ...mErrors[i], name: t("duplicate_participant") };
        }
      });
    }
    setMemberErrors(mErrors);
    return Object.keys(mErrors).length === 0;
  }

  /** Stap 3: de keuze van het maximum (verplicht, enkel als er iets te kiezen valt) en de algemene vragen. */
  function checkTogether(): boolean {
    const togetherMissing = maxGroupSizeLimit > ownGroupSize && !togetherAnswered;
    setTogetherError(togetherMissing);

    const gErrors: Record<string, string> = {};
    for (const field of generalFields) {
      if (field.isRequired && !fieldValues[field.id]?.trim()) {
        gErrors[field.id] = `${field.label} is verplicht`;
      }
    }
    setFieldErrors((prev) => ({
      ...keepErrorsOf(prev, new Set(perParticipantFields.map((f) => f.id))),
      ...gErrors,
    }));
    return !togetherMissing && Object.keys(gErrors).length === 0;
  }

  /** Stap 4: het minimum aantal tijdvakken. */
  function checkSlots(): boolean {
    if (availableSlotCount < requiredSlots) {
      setSlotsError(t("min_slots_error", { count: requiredSlots }));
      return false;
    }
    setSlotsError(null);
    return true;
  }

  /** Het akkoord met de voorwaarden: dat staat bij de verzendknop, op de laatste stap. */
  function checkTerms(): boolean {
    const termsMissing = !!series?.terms && acceptedTermsId !== series.terms.versionId;
    setShowTermsError(termsMissing);
    return !termsMissing;
  }

  function validateStep(id: StepId): boolean {
    switch (id) {
      case "you":
        return checkYou();
      case "people":
        return checkPeople();
      case "together":
        return checkTogether();
      case "availability":
        return checkSlots();
    }
  }

  /**
   * Controleert alles en geeft de eerste stap terug waar iets mis is (null = alles in orde). Elke check draait,
   * zodat de foutmeldingen ook staan als de speler later terugbladert.
   */
  function validate(): StepId | null {
    const results: [StepId, boolean][] = [
      ["you", checkYou()],
      ["people", checkPeople()],
      ["together", checkTogether()],
      ["availability", checkSlots()],
    ];
    const termsOk = checkTerms();
    const bad = results.find(([, ok]) => !ok)?.[0] ?? (termsOk ? null : steps[steps.length - 1]);
    return bad;
  }

  // ─── Submit ─────────────────────────────────────────────────────────────

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Enter in een veld op een tussenstap gaat naar de volgende stap, het verstuurt nog niets.
    if (!isLastStep) {
      goNext();
      return;
    }
    setSubmitError(null);
    const invalidStep = validate();
    if (invalidStep) {
      if (invalidStep !== currentStep) setStep(invalidStep);
      scrollToFirstError();
      return;
    }

    setSubmitting(true);
    try {
      const toResponses = (values: Record<string, string>) =>
        Object.entries(values)
          .filter(([, v]) => v.trim())
          .map(([formFieldId, value]) => ({ formFieldId, value }));
      const responses = toResponses(fieldValues);

      // Klap de per-uur keuze uit naar elke parallelle baan in die groep — de
      // backend verwacht één preference per weeklyTemplateEntryId.
      const timeSlotPreferences = slotGroups.flatMap((group) => {
        const preference = preferences[group.key];
        if (preference == null) return [];
        return fittingEntryIds(group).map((weeklyTemplateEntryId) => ({
          weeklyTemplateEntryId,
          preference,
        }));
      });

      await submitEnrollment(seriesId, {
        studentName: `${firstName.trim()} ${lastName.trim()}`,
        studentEmail: email.trim(),
        studentPhone: phone.trim(),
        dateOfBirth: dateOfBirth,
        responses,
        timeSlotPreferences:
          timeSlotPreferences.length > 0 ? timeSlotPreferences : undefined,
        enrollmentType,
        maxGroupSize,
        acceptedTermsVersionId: acceptedTermsId ?? undefined,
        selectedPriceOptionId: selectedPriceOptionId || undefined,
        groupMembers:
          enrollmentType === "group" && groupMembers.length > 0
            ? groupMembers.map((m) => ({
                studentName: m.name.trim(),
                studentEmail: m.hasOwnEmail ? m.email.trim() : null,
                dateOfBirth: m.dateOfBirth,
                selectedPriceOptionId: m.priceOptionId || undefined,
                responses: toResponses(m.fieldValues),
              }))
            : undefined,
      });
      setSubmitted(true);
    } catch {
      setSubmitError(t("form_error"));
      // Zijn de voorwaarden intussen gewijzigd, dan moet de speler de nieuwe zien.
      getPublicLessonSeries(seriesId).then(setSeries).catch(() => {});
    } finally {
      setSubmitting(false);
    }
  }

  function handleCopyLink() {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  // Vragen per speler stelt elke persoon; algemene vragen (scope 1) komen één keer, onderaan, bij de leider.
  const perParticipantFields = (form?.fields ?? []).filter((f) => f.scope !== 1);
  const generalFields = (form?.fields ?? []).filter((f) => f.scope === 1);

  // ─── Wizard ─────────────────────────────────────────────────────────────

  // Stappen zonder inhoud vallen weg: geen groepen, niets te kiezen en geen algemene vragen, geen tijdsloten.
  const steps: StepId[] = [
    "you",
    ...(series?.allowGroupEnrollment ? (["people"] as const) : []),
    ...(maxGroupSizeLimit > ownGroupSize || generalFields.length > 0 ? (["together"] as const) : []),
    ...(slotGroups.length > 0 ? (["availability"] as const) : []),
  ];
  const stepIndex = Math.max(0, steps.indexOf(step));
  const currentStep = steps[stepIndex];
  const isLastStep = stepIndex === steps.length - 1;

  function scrollToFirstError() {
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          "#wizard-card .text-red-500, #wizard-card [role='alert'], #price-options .text-red-500"
        )
        ?.scrollIntoView({ behavior: "smooth", block: "center" })
    );
  }

  function goToStep(id: StepId) {
    setStep(id);
    requestAnimationFrame(() => {
      document.getElementById("wizard-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
      document.getElementById("wizard-title")?.focus({ preventScroll: true });
    });
  }

  function goNext() {
    setSubmitError(null);
    if (!validateStep(currentStep)) {
      scrollToFirstError();
      return;
    }
    goToStep(steps[stepIndex + 1]);
  }

  function goBack() {
    if (stepIndex > 0) goToStep(steps[stepIndex - 1]);
  }

  // ─── Custom field renderer ──────────────────────────────────────────────

  function renderCustomField(field: FormFieldDto, scope: AnswerScope) {
    const value = scope.values[field.id] ?? "";
    const hasError = !!scope.errors[field.id];
    const setValue = (v: string) => scope.onChange(field.id, v);

    if (field.type === FIELD_TYPE_MULTIPLE_CHOICE && field.options) {
      return (
        <div key={`${scope.idPrefix}_${field.id}`} className="space-y-1.5">
          <label className="block text-sm font-medium text-gray-700">
            {field.label}
            {field.isRequired && <span className="text-red-500 ml-1">*</span>}
          </label>
          <div className="space-y-2">
            {field.options.map((opt) => (
              <label key={opt} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name={`field_${scope.idPrefix}_${field.id}`}
                  value={opt}
                  checked={value === opt}
                  onChange={() => setValue(opt)}
                  className="w-4 h-4 text-tennis-green focus:ring-tennis-green"
                />
                <span className="text-sm text-gray-700">{opt}</span>
              </label>
            ))}
          </div>
          {hasError && <p className="text-xs text-red-500">{scope.errors[field.id]}</p>}
        </div>
      );
    }

    if (field.type === FIELD_TYPE_YES_NO) {
      return (
        <div key={`${scope.idPrefix}_${field.id}`} className="space-y-1.5">
          <label className="block text-sm font-medium text-gray-700">
            {field.label}
            {field.isRequired && <span className="text-red-500 ml-1">*</span>}
          </label>
          <div className="flex items-center gap-4">
            {["Ja", "Nee"].map((opt) => (
              <label key={opt} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name={`field_${scope.idPrefix}_${field.id}`}
                  value={opt}
                  checked={value === opt}
                  onChange={() => setValue(opt)}
                  className="w-4 h-4 text-tennis-green focus:ring-tennis-green"
                />
                <span className="text-sm text-gray-700">{opt}</span>
              </label>
            ))}
          </div>
          {hasError && <p className="text-xs text-red-500">{scope.errors[field.id]}</p>}
        </div>
      );
    }

    return (
      <div key={`${scope.idPrefix}_${field.id}`} className="space-y-1.5">
        <label className="block text-sm font-medium text-gray-700">
          {field.label}
          {field.isRequired && <span className="text-red-500 ml-1">*</span>}
        </label>
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={inputClass(hasError)}
        />
        {hasError && <p className="text-xs text-red-500">{scope.errors[field.id]}</p>}
      </div>
    );
  }

  /** Antwoorden van de leider op de extra vragen. */
  const leaderAnswers: AnswerScope = {
    idPrefix: "leader",
    values: fieldValues,
    errors: fieldErrors,
    onChange: setFieldValue,
  };

  function memberAnswers(index: number): AnswerScope {
    return {
      idPrefix: `member-${index}`,
      values: groupMembers[index]?.fieldValues ?? {},
      errors: memberErrors[index]?.fields ?? {},
      onChange: (fieldId, value) => setMemberFieldValue(index, fieldId, value),
    };
  }

  // ─── Preference button component ────────────────────────────────────────

  function PrefButton({
    groupKey,
    value,
    color,
    icon,
    slotLabel,
  }: {
    groupKey: string;
    value: number;
    color: { border: string; bg: string; idle: string; iconIdle: string };
    icon: "check" | "question" | "x";
    slotLabel?: string;
  }) {
    const isSelected = preferences[groupKey] === value;
    // Icoon altijd tonen: wit als geselecteerd, anders een lichte tint zodat je ook
    // leeg meteen ziet wat de cirkel betekent (helpt bij kleurenblindheid).
    const iconColor = isSelected ? "#ffffff" : color.iconIdle;
    const prefName =
      value === PREF_PREFERRED
        ? t("pref_preferred")
        : value === PREF_AVAILABLE
          ? t("pref_available")
          : t("pref_unavailable");
    return (
      <label className="relative cursor-pointer">
        <input
          type="radio"
          name={`pref_${groupKey}`}
          checked={isSelected}
          onChange={() => setPreference(groupKey, value)}
          aria-label={slotLabel ? `${prefName} — ${slotLabel}` : prefName}
          className="sr-only peer"
        />
        <div
          className="w-10 h-10 rounded-full border-2 flex items-center justify-center transition-colors"
          style={{
            borderColor: isSelected ? color.border : color.idle,
            backgroundColor: isSelected ? color.bg : "transparent",
          }}
        >
          {icon === "check" ? (
            <Check size={18} strokeWidth={3} color={iconColor} />
          ) : icon === "question" ? (
            <span
              style={{ color: iconColor }}
              className="text-[15px] font-bold leading-none"
            >
              ?
            </span>
          ) : (
            <X size={18} strokeWidth={3} color={iconColor} />
          )}
        </div>
      </label>
    );
  }

  // ─── Loading / Error ────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAFAF8] flex items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (error || !series) {
    return (
      <div className="min-h-screen bg-[#FAFAF8] flex items-center justify-center">
        <div className="text-center">
          <p className="text-gray-500 mb-4">{error ?? "Lessenreeks niet gevonden."}</p>
          <Link href="/" className="text-tennis-green hover:underline text-sm">
            Terug naar home
          </Link>
        </div>
      </div>
    );
  }

  // Niveau is optioneel — geen badge tonen als het niet ingevuld is
  const levelLabel =
    series.level != null ? LESSON_LEVELS[series.level] : undefined;

  // ─── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-[#FAFAF8]">
      <div className="max-w-2xl mx-auto px-4 py-8">
        {/* Logo */}
        <div className="flex items-center gap-2 mb-8">
          <LogoMark className="h-8 w-8" markPx={22} />
          <span className="font-semibold text-lg text-tennis-green">CoachOS</span>
        </div>

        {/* Series info card */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 mb-6">
          {levelLabel && (
            <Badge className="bg-tennis-lime/20 text-tennis-green border-0 mb-2 text-xs font-semibold">
              {levelLabel}
            </Badge>
          )}
          <h1 className="text-2xl font-bold text-gray-900 mb-2">{series.name}</h1>
          {series.description && (
            <div className="mb-4">
              <DescriptionView text={series.description} />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <CalendarDays className="w-4 h-4 text-gray-400 shrink-0" />
              <span>
                {formatDateNL(series.startDate)} – {formatDateNL(series.endDate)}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
              <span>{series.tennisClubName}</span>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <Euro className="w-4 h-4 text-gray-400 shrink-0" />
              <span>
                {series.priceOptions.length > 0
                  ? `${series.priceOptions.length} prijsoptie${series.priceOptions.length === 1 ? "" : "s"}`
                  : `€${series.price.toFixed(2)} per deelnemer`}
              </span>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <Cake className="w-4 h-4 text-gray-400 shrink-0" />
              <span>Leeftijd: {series.minAge}–{series.maxAge} jaar</span>
            </div>
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <Users className="w-4 h-4 text-gray-400 shrink-0" />
              {series.maxRegistrations ? (
                <span>
                  {t("enrolledOfMax", {
                    enrolled: series.enrollmentCount,
                    max: series.maxRegistrations,
                  })}
                  {" — "}
                  <span
                    className={
                      series.enrollmentCount >= series.maxRegistrations
                        ? "text-red-600 font-medium"
                        : series.enrollmentCount / series.maxRegistrations >= 0.8
                          ? "text-amber-600 font-medium"
                          : "text-tennis-green font-medium"
                    }
                  >
                    {t("spotsLeft", {
                      count: Math.max(0, series.maxRegistrations - series.enrollmentCount),
                    })}
                  </span>
                </span>
              ) : (
                <span>{series.enrollmentCount} {t("enrolled").toLowerCase()}</span>
              )}
            </div>
          </div>
        </div>

        {!submitted && series.priceOptions.length > 0 && (
          <div id="price-options" className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 mb-6">
            <div className="flex items-center gap-2 mb-3">
              <Euro className="w-4 h-4 text-tennis-green" />
              <h2 className="text-sm font-semibold text-gray-900">Prijsopties</h2>
            </div>
            {priceOptions().length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-2">Kies de prijsoptie die voor jou van toepassing is.</p>
                <div className="space-y-2">
                  {priceOptions().map((option) => (
                    <label key={option.id} className="block cursor-pointer rounded-lg border border-gray-200 p-3 hover:border-tennis-green/40">
                      <div className="flex items-start gap-3">
                        <input
                          type="radio"
                          name="selectedPriceOption"
                          value={option.id}
                          checked={selectedPriceOptionId === option.id}
                          onChange={() => {
                            setSelectedPriceOptionId(option.id);
                            setPriceError(false);
                          }}
                          className="mt-1 w-4 h-4 text-tennis-green focus:ring-tennis-green"
                        />
                        <div className="flex-1">
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                            <span className="text-sm font-medium text-gray-800">{option.label}</span>
                            <span className="text-sm font-semibold text-tennis-green whitespace-nowrap">{formatPriceOption(option)}</span>
                          </div>
                          {option.description && (
                            <div className="mt-1">
                              <DescriptionView text={option.description} compact />
                            </div>
                          )}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
                {priceError && (
                  <p role="alert" className="mt-2 text-xs text-red-500">
                    Kies een prijsoptie om verder te gaan.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Enrollment form card */}
        <div id="wizard-card" className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          {submitted ? (
            <div className="flex flex-col items-center py-12 text-center px-6">
              <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mb-4">
                <CheckCircle2 className="w-7 h-7 text-green-600" />
              </div>
              <h2 className="text-lg font-bold text-gray-900 mb-2">
                {t("enroll_success_title")}
              </h2>
              <p className="text-sm text-gray-500">{t("enroll_success_body")}</p>
              <button
                type="button"
                onClick={resetForm}
                className="mt-6 text-sm font-medium text-tennis-green hover:underline"
              >
                {t("enroll_again")}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              {/* Form header */}
              <div className="px-6 py-5 border-b border-gray-100">
                <h2 className="text-lg font-semibold text-gray-900">
                  Inschrijving
                </h2>
                <p className="text-sm text-gray-500 mt-0.5">
                  Vul je gegevens in en kies je beschikbaarheid
                </p>
              </div>

              {/* Stappenbalk: afgeronde stappen zijn aan te klikken. Op een smal scherm staat er "Stap 2 van 4". */}
              <nav aria-label={t("wizard_progress")} className="px-6 pt-4">
                <ol className="flex gap-1.5">
                  {steps.map((id, i) => {
                    const state = i < stepIndex ? "done" : i === stepIndex ? "current" : "todo";
                    const inner = (
                      <>
                        <span
                          className={`block h-1 rounded-full ${state === "todo" ? "bg-gray-200" : "bg-tennis-green"}`}
                        />
                        <span
                          className={`mt-1.5 hidden truncate text-xs sm:block ${
                            state === "current" ? "font-semibold text-gray-900" : "text-gray-500"
                          }`}
                        >
                          {i + 1}. {t(`wizard_step_${id}`)}
                        </span>
                      </>
                    );
                    return (
                      <li
                        key={id}
                        className="min-w-0 flex-1"
                        aria-current={state === "current" ? "step" : undefined}
                      >
                        {state === "done" ? (
                          <button
                            type="button"
                            onClick={() => goToStep(id)}
                            aria-label={t("wizard_goto", { n: i + 1, label: t(`wizard_step_${id}`) })}
                            className="block w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tennis-green"
                          >
                            {inner}
                          </button>
                        ) : (
                          <div>{inner}</div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-2 text-xs text-gray-500 sm:hidden">
                  {t("wizard_step_of", { current: stepIndex + 1, total: steps.length })} ·{" "}
                  <span className="font-semibold text-gray-700">{t(`wizard_step_${currentStep}`)}</span>
                </p>
              </nav>

              <div className="p-6 space-y-6">
                <h3
                  id="wizard-title"
                  tabIndex={-1}
                  className="text-lg font-semibold text-gray-900 outline-none"
                >
                  {t(`wizard_title_${currentStep}`)}
                </h3>

                {submitError && (
                  <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-100">
                    <p className="text-red-600 text-sm">{submitError}</p>
                  </div>
                )}

                {/* ── Personal info ── */}
                {currentStep === "you" && (
                <div>
                  <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
                    Persoonlijke gegevens
                  </h3>
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">
                          {t("form_first_name")} *
                        </label>
                        <input
                          type="text"
                          value={firstName}
                          onChange={(e) => {
                            setFirstName(e.target.value);
                            setBaseErrors((p) => ({ ...p, firstName: undefined }));
                          }}
                          className={inputClass(!!baseErrors.firstName)}
                        />
                        {baseErrors.firstName && (
                          <p className="text-xs text-red-500 mt-1">{baseErrors.firstName}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1.5">
                          {t("form_last_name")} *
                        </label>
                        <input
                          type="text"
                          value={lastName}
                          onChange={(e) => {
                            setLastName(e.target.value);
                            setBaseErrors((p) => ({ ...p, lastName: undefined }));
                          }}
                          className={inputClass(!!baseErrors.lastName)}
                        />
                        {baseErrors.lastName && (
                          <p className="text-xs text-red-500 mt-1">{baseErrors.lastName}</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1.5">
                        {t("form_email")} *
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setBaseErrors((p) => ({ ...p, email: undefined }));
                        }}
                        className={inputClass(!!baseErrors.email)}
                      />
                      {baseErrors.email && (
                        <p className="text-xs text-red-500 mt-1">{baseErrors.email}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1.5">
                        {t("form_phone")} *
                      </label>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          setBaseErrors((p) => ({ ...p, phone: undefined }));
                        }}
                        placeholder="+32 471 23 45 67"
                        className={inputClass(!!baseErrors.phone)}
                      />
                      {baseErrors.phone && (
                        <p className="text-xs text-red-500 mt-1">{baseErrors.phone}</p>
                      )}
                    </div>
                    <div>
                      <label
                        htmlFor="dateOfBirth"
                        className="block text-sm font-medium text-gray-700 mb-1.5"
                      >
                        {t("form_date_of_birth")} *
                      </label>
                      <input
                        id="dateOfBirth"
                        type="date"
                        value={dateOfBirth}
                        onChange={(e) => {
                          setDateOfBirth(e.target.value);
                          if (baseErrors.dateOfBirth) {
                            setBaseErrors((prev) => ({
                              ...prev,
                              dateOfBirth: undefined,
                            }));
                          }
                        }}
                        max={new Date().toISOString().slice(0, 10)}
                        className={dateInputClass(!!baseErrors.dateOfBirth)}
                      />
                      {baseErrors.dateOfBirth ? (
                        <p className="text-xs text-red-500 mt-1">
                          {baseErrors.dateOfBirth}
                        </p>
                      ) : (
                        <p className="text-xs text-gray-400 mt-1">
                          {t("form_date_of_birth_hint")}
                        </p>
                      )}
                    </div>

                    {/* Extra vragen van de club, direct onder de vaste vragen */}
                    {perParticipantFields.map((field) => renderCustomField(field, leaderAnswers))}
                  </div>
                </div>
                )}

                {/* ── Wie schrijf je in? ── */}
                {/* Het type (solo of groep) volgt uit de personen. Bovenaan staat een zin die meebouwt,
                    daaronder de extra personen en de keuze om samen met andere spelers te zitten. */}
                {(currentStep === "people" || currentStep === "together") && (
                <div className="space-y-3">
                  {currentStep === "people" && (
                    <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      {t("registration_title")}
                    </h3>
                  )}

                  <p
                    aria-live="polite"
                    className="rounded-lg border border-gray-100 bg-tennis-green/5 px-3 py-2.5 text-sm text-gray-800"
                  >
                    {t.rich(ownGroupSize === 1 ? "summary_people_solo" : "summary_people_group", {
                      count: ownGroupSize,
                      b: highlight,
                    })}{" "}
                    {(togetherAnswered || maxGroupSizeLimit <= ownGroupSize) &&
                      t.rich(
                        maxGroupSize === ownGroupSize
                          ? ownGroupSize === 1
                            ? "summary_lesson_alone_solo"
                            : "summary_lesson_alone_group"
                          : series.maxGroupSizeIsOpenEnded && maxGroupSize === 4
                            ? ownGroupSize === 1
                              ? "summary_lesson_more_solo"
                              : "summary_lesson_more_group"
                            : ownGroupSize === 1
                              ? "summary_lesson_max_solo"
                              : "summary_lesson_max_group",
                        { max: maxGroupSize, b: highlight }
                      )}
                  </p>

                  {currentStep === "people" && (
                  <>
                  {groupMembers.map((member, i) => (
                    <div
                      key={i}
                      className="border border-gray-200 rounded-lg p-3 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs text-gray-500">
                          <span className="w-5 h-5 rounded-full bg-tennis-green text-white flex items-center justify-center text-xs font-medium">
                            {i + 1}
                          </span>
                          {t("extra_person")}
                        </div>
                        {(() => {
                          // Een reeks enkel voor groepen heeft minstens één extra persoon nodig.
                          const locked = !series.allowSoloEnrollment && groupMembers.length <= 1;
                          return (
                            <span title={locked ? t("remove_member_locked") : t("remove_member")}>
                              <button
                                type="button"
                                onClick={() => removeGroupMember(i)}
                                disabled={locked}
                                aria-label={`${t("remove_member")} ${i + 1}`}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 text-gray-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 disabled:cursor-not-allowed disabled:border-gray-100 disabled:text-gray-300 disabled:hover:border-gray-100 disabled:hover:bg-transparent disabled:hover:text-gray-300"
                              >
                                <Trash2 size={15} />
                              </button>
                            </span>
                          );
                        })()}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <input
                            type="text"
                            value={member.name}
                            onChange={(e) =>
                              updateGroupMember(i, "name", e.target.value)
                            }
                            placeholder={t("member_name")}
                            className={inputClass(!!memberErrors[i]?.name)}
                          />
                          {memberErrors[i]?.name && (
                            <p className="text-xs text-red-500 mt-1">
                              {memberErrors[i].name}
                            </p>
                          )}
                        </div>
                        <div className="sm:col-span-2">
                          <label className="flex items-center gap-2 text-xs text-gray-600">
                            <input
                              type="checkbox"
                              checked={member.hasOwnEmail}
                              onChange={(e) =>
                                toggleMemberOwnEmail(i, e.target.checked)
                              }
                              className="rounded border-gray-300 text-tennis-green focus:ring-tennis-green/20"
                            />
                            {t("member_has_own_email")}
                          </label>

                          {member.hasOwnEmail ? (
                            <div className="mt-2">
                              <input
                                type="email"
                                value={member.email}
                                onChange={(e) =>
                                  updateGroupMember(i, "email", e.target.value)
                                }
                                placeholder={t("member_email")}
                                className={inputClass(!!memberErrors[i]?.email)}
                              />
                              {memberErrors[i]?.email && (
                                <p className="text-xs text-red-500 mt-1">
                                  {memberErrors[i].email}
                                </p>
                              )}
                            </div>
                          ) : (
                            <p className="text-xs text-gray-400 mt-1">
                              {t("member_contact_via_leader", {
                                email: email.trim() || "…",
                              })}
                            </p>
                          )}
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-gray-500 mb-1">
                            {t("form_member_date_of_birth")} *
                          </label>
                          <input
                            type="date"
                            aria-label={`${t("form_member_date_of_birth")} ${i + 1}`}
                            value={member.dateOfBirth}
                            onChange={(e) =>
                              updateGroupMember(i, "dateOfBirth", e.target.value)
                            }
                            max={new Date().toISOString().slice(0, 10)}
                            className={dateInputClass(!!memberErrors[i]?.dateOfBirth)}
                          />
                          {memberErrors[i]?.dateOfBirth && (
                            <p className="text-xs text-red-500 mt-1">
                              {memberErrors[i].dateOfBirth}
                            </p>
                          )}
                        </div>
                        {priceOptions().length > 1 && (
                          <div className="sm:col-span-2">
                            <label className="block text-xs text-gray-500 mb-1">
                              {t("member_price_label")}
                            </label>
                            <select
                              aria-label={`${t("member_price_label")} ${i + 1}`}
                              value={member.priceOptionId}
                              onChange={(e) =>
                                updateGroupMember(i, "priceOptionId", e.target.value)
                              }
                              className={inputClass(false)}
                            >
                              <option value="">{t("member_price_same")}</option>
                              {priceOptions().map((option) => (
                                <option key={option.id} value={option.id}>
                                  {option.label} — {formatPriceOption(option)}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {/* Dezelfde extra vragen als de leider, voor deze persoon */}
                        {perParticipantFields.length > 0 && (
                          <div className="sm:col-span-2 space-y-4">
                            {perParticipantFields.map((field) =>
                              renderCustomField(field, memberAnswers(i))
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {groupMembers.length > 0 && groupTotal() !== null && (
                    <p className="text-right text-sm font-semibold text-gray-900" aria-live="polite">
                      {t("group_total", { total: groupTotal()!.toFixed(2) })}
                    </p>
                  )}

                  {series.allowGroupEnrollment && groupMembers.length < 3 && (
                    <button
                      type="button"
                      onClick={addGroupMember}
                      className="w-full rounded-lg border-2 border-dashed border-tennis-green/60 px-3 py-2.5 text-sm font-semibold text-tennis-green transition hover:bg-tennis-green/5 flex items-center justify-center gap-1.5"
                    >
                      <Plus size={14} />
                      {t("add_person")}
                    </button>
                  )}
                  </>
                  )}

                  {currentStep === "together" && maxGroupSizeLimit > ownGroupSize && (
                    <div id="together-question" className="pt-1">
                      <p className="mb-2 text-sm font-medium text-gray-900">
                        {t("together_title")}
                        <span className="text-red-500 ml-1">*</span>
                      </p>
                      <TogetherWithOthersField
                        value={maxGroupSize}
                        answered={togetherAnswered}
                        onChange={(value) => {
                          setMaxGroupSizeChoice(value);
                          setTogetherAnswered(true);
                          setTogetherError(false);
                        }}
                        own={ownGroupSize}
                        max={maxGroupSizeLimit}
                        invalid={togetherError}
                        openEnded={series.maxGroupSizeIsOpenEnded}
                      />
                      {togetherError && (
                        <p role="alert" className="mt-1.5 text-xs text-red-500">
                          {t("together_required")}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                )}

                {/* ── Availability grid ── */}
                {currentStep === "availability" && slotGroups.length > 0 && (
                  <>
                    <div>
                      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                        {t("availability_title")}
                      </h3>
                      <p className="text-xs text-gray-500 mb-4">
                        {t("availability_desc")}
                      </p>
                      {requiredSlots > 0 && (
                        <p className="text-sm font-medium text-gray-800 mb-4">
                          {t("min_slots_hint", { count: requiredSlots })}
                        </p>
                      )}
                      {eligibleGroups.length === 0 && participantAges.some((age) => age !== null) && (
                        <p role="status" className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-4">
                          {tAge("noSlotForAge")}
                        </p>
                      )}

                      {/* Mobile legend — de bolletjes zijn ook kleurgecodeerd (zie PrefButton),
                          dus deze legende bevestigt enkel de betekenis van de kleuren. */}
                      <div className="sm:hidden flex items-center gap-4 mb-3 text-xs text-gray-500">
                        <PrefLegend />
                      </div>

                      <div className="border border-gray-200 rounded-lg overflow-hidden">
                        {/* Header — hidden on mobile */}
                        <div className="hidden sm:grid grid-cols-[1fr_100px_100px_100px] bg-gray-50 border-b border-gray-200">
                          <div className="px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                            Tijdslot
                          </div>
                          <div className="px-2 py-2.5 text-xs font-semibold text-green-700 uppercase text-center">
                            {t("pref_preferred")}
                          </div>
                          <div className="px-2 py-2.5 text-xs font-semibold text-orange-600 uppercase text-center">
                            {t("pref_available")}
                          </div>
                          <div className="px-2 py-2.5 text-xs font-semibold text-red-600 uppercase text-center">
                            Niet besch.
                          </div>
                        </div>

                        {/* Rows grouped by day — één rij per uur (parallelle banen samengevouwen) */}
                        {(() => {
                          const grouped: { day: number; groups: typeof slotGroups }[] = [];
                          for (const g of slotGroups) {
                            const last = grouped[grouped.length - 1];
                            if (last && last.day === g.dayOfWeek) {
                              last.groups.push(g);
                            } else {
                              grouped.push({ day: g.dayOfWeek, groups: [g] });
                            }
                          }

                          return grouped.map((day, gi) => (
                            <div
                              key={day.day}
                              className={gi < grouped.length - 1 ? "border-b border-gray-200" : ""}
                            >
                              {/* Day header */}
                              <div className="px-4 py-2 bg-gray-50/70 border-b border-gray-100">
                                <span className="text-xs font-semibold text-gray-700">
                                  {DAY_NAMES[day.day]}
                                </span>
                              </div>

                              {/* Uur-groepen voor deze dag */}
                              {day.groups.map((group, si) => {
                                const slotLabel = `${DAY_NAMES[day.day]} ${group.startTime} — ${group.endTime}`;
                                const eligible = isGroupEligible(group);
                                const ageLimits = formatAgeLimits(group.entries[0]);
                                return (
                                <div
                                  key={group.key}
                                  className={
                                    si < day.groups.length - 1 ? "border-b border-gray-100" : ""
                                  }
                                >
                                  {!eligible && (
                                    <div
                                      data-testid="slot-not-for-age"
                                      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-gray-50 px-4 py-3 text-gray-400"
                                    >
                                      <div className="text-sm font-medium">
                                        {group.startTime} — {group.endTime}
                                      </div>
                                      <div className="text-xs">
                                        {tAge("notForYourAge")}
                                        {ageLimits ? ` (${ageLimits})` : ""}
                                      </div>
                                    </div>
                                  )}

                                  {/* Desktop: table row */}
                                  {eligible && (
                                  <div className="hidden sm:grid grid-cols-[1fr_100px_100px_100px] hover:bg-gray-50/50">
                                    <div className="px-4 py-3 flex items-center">
                                      <div className="text-sm font-medium text-gray-900">
                                        {group.startTime} — {group.endTime}
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-center py-3">
                                      <PrefButton
                                        groupKey={group.key}
                                        value={PREF_PREFERRED}
                                        color={{ border: "#22c55e", bg: "#22c55e", idle: "#bbf7d0", iconIdle: "#86efac" }}
                                        icon="check"
                                        slotLabel={slotLabel}
                                      />
                                    </div>
                                    <div className="flex items-center justify-center py-3">
                                      <PrefButton
                                        groupKey={group.key}
                                        value={PREF_AVAILABLE}
                                        color={{ border: "#f97316", bg: "#f97316", idle: "#fed7aa", iconIdle: "#fdba74" }}
                                        icon="question"
                                        slotLabel={slotLabel}
                                      />
                                    </div>
                                    <div className="flex items-center justify-center py-3">
                                      <PrefButton
                                        groupKey={group.key}
                                        value={PREF_UNAVAILABLE}
                                        color={{ border: "#ef4444", bg: "#ef4444", idle: "#fecaca", iconIdle: "#fca5a5" }}
                                        icon="x"
                                        slotLabel={slotLabel}
                                      />
                                    </div>
                                  </div>

                                  )}

                                  {/* Mobile: compact layout — just colored circles */}
                                  {eligible && (
                                  <div className="sm:hidden px-4 py-3 flex items-center justify-between">
                                    <div>
                                      <div className="text-sm font-medium text-gray-900">
                                        {group.startTime} — {group.endTime}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2.5 shrink-0">
                                      <PrefButton
                                        groupKey={group.key}
                                        value={PREF_PREFERRED}
                                        color={{ border: "#22c55e", bg: "#22c55e", idle: "#bbf7d0", iconIdle: "#86efac" }}
                                        icon="check"
                                        slotLabel={slotLabel}
                                      />
                                      <PrefButton
                                        groupKey={group.key}
                                        value={PREF_AVAILABLE}
                                        color={{ border: "#f97316", bg: "#f97316", idle: "#fed7aa", iconIdle: "#fdba74" }}
                                        icon="question"
                                        slotLabel={slotLabel}
                                      />
                                      <PrefButton
                                        groupKey={group.key}
                                        value={PREF_UNAVAILABLE}
                                        color={{ border: "#ef4444", bg: "#ef4444", idle: "#fecaca", iconIdle: "#fca5a5" }}
                                        icon="x"
                                        slotLabel={slotLabel}
                                      />
                                    </div>
                                  </div>
                                  )}
                                </div>
                                );
                              })}
                            </div>
                          ));
                        })()}
                      </div>

                      {slotsError && (
                        <p role="alert" className="text-sm text-red-600 mt-3">
                          {slotsError}
                        </p>
                      )}

                      {/* Legend — desktop only (mobile has inline labels) */}
                      <div className="hidden sm:flex items-center gap-4 mt-3 text-xs text-gray-500">
                        <PrefLegend />
                      </div>
                    </div>
                  </>
                )}

                {/* ── Algemene vragen: één keer voor de hele inschrijving ── */}
                {currentStep === "together" && generalFields.length > 0 && (
                  <>
                    {maxGroupSizeLimit > ownGroupSize && <hr className="border-gray-100" />}
                    <div id="general-questions">
                      <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
                        {t("general_title")}
                      </h3>
                      <div className="space-y-4">
                        {generalFields.map((field) => renderCustomField(field, leaderAnswers))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Voettekst: terug en volgende; op de laatste stap staat hier ook de verzendknop met de voorwaarden. */}
              <div className="px-6 py-5 bg-gray-50 border-t border-gray-100">
                <div className="flex gap-2">
                  {stepIndex > 0 && (
                    <button
                      type="button"
                      onClick={goBack}
                      className="cursor-pointer rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
                    >
                      {t("wizard_back")}
                    </button>
                  )}
                  {/* Eén submit-knop voor "Volgende" en "Inschrijven": zo werkt Enter in een veld ook op tussenstappen en
                      wisselt het knoptype niet midden in een klik (handleSubmit beslist wat er gebeurt). */}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 cursor-pointer bg-tennis-green text-white py-3 rounded-lg font-medium hover:bg-tennis-green/90 transition text-sm disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {submitting && <Spinner />}
                    {isLastStep ? t("form_submit") : t("wizard_next")}
                  </button>
                </div>
                {isLastStep && (
                  <>
                    <p className="text-xs text-gray-400 text-center mt-3">
                      Je ontvangt een bevestiging per e-mail
                    </p>
                    {series?.terms && (
                      <OrganizationTermsAcceptance
                        terms={series.terms}
                        checked={acceptedTermsId === series.terms.versionId}
                        onChange={(checked) => setAcceptedTermsId(checked ? series.terms!.versionId : null)}
                        isGroup={enrollmentType === "group"}
                        showError={showTermsError}
                      />
                    )}
                    <EnrollmentLegalNotice />
                  </>
                )}
              </div>
            </form>
          )}

          {/* Share link for admin/trainer */}
          {isAdminOrTrainer && !submitted && (
            <div className="px-6 py-4 border-t border-gray-100">
              <Button
                variant="outline"
                className="w-full h-11 border-gray-200 cursor-pointer"
                onClick={handleCopyLink}
              >
                <Copy className="w-4 h-4 mr-2" />
                {copied ? t("enroll_link_copied") : t("share_link")}
              </Button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center mt-8 text-xs text-gray-400">
          Powered by CoachOS
        </div>
      </div>
    </div>
  );
}
