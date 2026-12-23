"use client";

import { useOpenEndedSeries } from "./use-open-ended-series";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Pencil, UserMinus, X, Mail, Phone, MessageCircle, Euro } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EnrollmentStatusBadge } from "./enrollment-status-badge";
import { btnPrimary, btnSecondary } from "@/lib/styles";
import { getEnrollmentsWithPreferences, isPriceOptionLocked } from "@/lib/api/enrollments";
import type { LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";
import { getLessonSeriePrices } from "@/lib/api/lessonSeriePrices";
import { getPublicTimeSlots } from "@/lib/api/timeSlots";
import { collapseParallelPrefs, MIXED_PREF } from "@/lib/preferences";
import { canEditEnrollment, isHeadTrainerViewer } from "@/lib/auth";
import type { TimeSlotDto } from "@/lib/api/timeSlots";
import { MolliePaymentId } from "@/components/dashboard/mollie-payment-id";
import { PlayerErasureAction } from "@/components/dashboard/player-erasure-action";

const DAY_NAMES_SHORT = ["Ma", "Di", "Wo", "Do", "Vr", "Za", "Zo"];

const PREF_AVAILABLE = 1;
const PREF_PREFERRED = 2;
const PREF_UNAVAILABLE = 3;

type TabId = "gegevens" | "leden" | "beschikbaarheden";

function computeAge(dob: string | null): number | null {
  if (!dob) return null;
  const b = new Date(dob + "T00:00:00");
  if (Number.isNaN(b.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age;
}

export function EnrollmentDetailDialog({
  enrollment,
  seriesId,
  open,
  onOpenChange,
  onEdit,
  groupMembers,
  onEditMember,
  onRemoveMember,
  onChangeGroupPriceOption,
  onMarkMemberPaid,
  onMarkGroupPaid,
}: {
  enrollment: LessonSeriesEnrollmentDto;
  seriesId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Wanneer weggelaten: geen 'Bewerken'-knop (kijkmodus, bv. vanaf de planning). */
  onEdit?: () => void;
  /** Wanneer gezet: toon een 'Leden'-sectie (groep-detail). `enrollment` = de leider. */
  groupMembers?: LessonSeriesEnrollmentDto[];
  /** Wanneer gezet: toon per lid een bewerk-knop die dit lid opent. */
  onEditMember?: (member: LessonSeriesEnrollmentDto) => void;
  /** Wanneer gezet: toon per lid een 'uit groep halen'-knop. */
  onRemoveMember?: (member: LessonSeriesEnrollmentDto) => void;
  /** Wanneer gezet (bij een groep): toon een prijsoptie-selector voor de hele groep. */
  onChangeGroupPriceOption?: (optionId: string | null) => void;
  /** Wanneer gezet: markeer een individueel lid met een openstaande cash-betaling als betaald. */
  onMarkMemberPaid?: (member: LessonSeriesEnrollmentDto) => void;
  /** Wanneer gezet: markeer de hele groep in één keer als betaald. */
  onMarkGroupPaid?: () => void;
}) {
  const t = useTranslations("enrollmentDetail");
  const openEnded = useOpenEndedSeries();

  const { data: prefsData, isLoading: prefsLoading } = useQuery({
    queryKey: ["enrollmentPrefs", seriesId],
    queryFn: () => getEnrollmentsWithPreferences(seriesId),
    enabled: open,
  });

  const { data: timeSlots = [], isLoading: slotsLoading } = useQuery({
    queryKey: ["publicTimeSlots", seriesId],
    queryFn: () => getPublicTimeSlots(seriesId),
    enabled: open,
  });

  const { data: priceOptions = [] } = useQuery({
    queryKey: ["lessonSeriePrices", seriesId],
    queryFn: () => getLessonSeriePrices(seriesId),
    enabled: open && onChangeGroupPriceOption != null,
  });

  // Groepskeuze loopt via de leider (= `enrollment`). Vergrendeld zodra een betaling in de groep loopt/geslaagd is
  // of de groep geannuleerd is — gelijk aan de gate.
  const groupPriceLocked = isPriceOptionLocked(enrollment, groupMembers);

  const groupPriceMixed =
    groupMembers?.some((m) => m.selectedPriceOptionId !== enrollment.selectedPriceOptionId) ?? false;

  // Voorkeuren van déze inschrijving, geïndexeerd op slot-id.
  const prefMap = useMemo(() => {
    const map = new Map<string, number>();
    const mine = prefsData?.find((e) => e.id === enrollment.id);
    for (const p of mine?.preferences ?? []) map.set(p.weeklyTemplateEntryId, p.preference);
    return map;
  }, [prefsData, enrollment.id]);

  const isMember = enrollment.enrollmentGroupId != null && !enrollment.isGroupLeader;
  const age = computeAge(enrollment.dateOfBirth);
  const contact = enrollment.hasOwnEmail
    ? (enrollment.studentEmail ?? "")
    : t("viaContact", { email: enrollment.contactEmail });
  // Werkelijk mailadres om te contacteren (leden zonder eigen mail → contactpersoon).
  const contactEmailAddr = enrollment.hasOwnEmail
    ? enrollment.studentEmail
    : enrollment.contactEmail;
  const waPhone = enrollment.studentPhone?.replace(/[^0-9+]/g, "").replace(/^\+/, "");

  const hasGroup = !!(groupMembers && groupMembers.length > 0);
  // Algemene antwoorden (één keer per inschrijving) staan bij de leider en krijgen een eigen kop.
  const generalResponses = enrollment.formResponses.filter((r) => r.scope === 1);
  const personalResponses = enrollment.formResponses.filter((r) => r.scope !== 1);
  const tabs: { id: TabId; label: string }[] = [
    { id: "gegevens", label: t("sectionBasic") },
    ...(hasGroup ? [{ id: "leden" as TabId, label: t("tabMembers") }] : []),
    { id: "beschikbaarheden", label: t("sectionAvailability") },
  ];
  const [activeTab, setActiveTab] = useState<TabId>("gegevens");
  // Hoofdtrainer = read-only: geen bewerk-affordances in de detail-dialog.
  const [readOnly, setReadOnly] = useState(false);
  // Inschrijving bewerken is Admin-only (endpoint = RequireRole("Admin")); gewone
  // trainers zien de bewerk-knop dus niet i.p.v. een gegarandeerde 403 bij opslaan.
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadOnly(isHeadTrainerViewer());
    setCanEdit(canEditEnrollment());
  }, []);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        {/* Scrollbaar deel */}
        <div className="flex flex-col gap-4 overflow-y-auto px-6 pt-6 pb-2">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {hasGroup ? t("groupTitle", { name: enrollment.studentName }) : enrollment.studentName}
            <EnrollmentStatusBadge
              status={enrollment.status}
              paymentStatus={enrollment.paymentStatus}
              className="text-xs"
            />
          </DialogTitle>
        </DialogHeader>

        {/* Tab-balk */}
        <div role="tablist" className="flex gap-1 border-b border-gray-100">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === tab.id
                  ? "border-tennis-green text-tennis-green"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab: Gegevens (basis + formulierantwoorden) */}
        {activeTab === "gegevens" && (
          <div className="space-y-5">
            {/* Snel contact opnemen */}
            {(contactEmailAddr || enrollment.studentPhone) && (
              <div className="flex flex-wrap gap-2">
                {contactEmailAddr && (
                  <a
                    href={`mailto:${contactEmailAddr}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    <Mail size={13} className="text-gray-400" />
                    {t("contactEmail")}
                  </a>
                )}
                {enrollment.studentPhone && (
                  <>
                    <a
                      href={`tel:${enrollment.studentPhone}`}
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
                    >
                      <Phone size={13} className="text-gray-400" />
                      {t("contactCall")}
                    </a>
                    <a
                      href={`https://wa.me/${waPhone}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
                    >
                      <MessageCircle size={13} className="text-green-500" />
                      {t("contactWhatsapp")}
                    </a>
                  </>
                )}
              </div>
            )}
            <dl className="space-y-3.5">
              <DetailRow
                label={t("contact")}
                value={contact}
                href={contactEmailAddr ? `mailto:${contactEmailAddr}` : undefined}
              />
              {enrollment.studentPhone && (
                <DetailRow
                  label="Telefoon"
                  value={enrollment.studentPhone}
                  href={`tel:${enrollment.studentPhone}`}
                />
              )}
              <DetailRow
                label={t("birthDate")}
                value={
                  enrollment.dateOfBirth
                    ? `${new Date(enrollment.dateOfBirth + "T00:00:00").toLocaleDateString("nl-BE")}${
                        age != null ? ` (${t("ageYears", { count: age })})` : ""
                      }`
                    : t("unknown")
                }
              />
              {enrollment.categoryLabel && (
                <DetailRow label={t("category")} value={enrollment.categoryLabel} />
              )}
              <DetailRow
                label={t("enrolledAt")}
                value={new Date(enrollment.enrolledAt).toLocaleDateString("nl-BE")}
              />
              {enrollment.paymentMethod && (
                <DetailRow
                  label={t("paymentMethod")}
                  value={
                    enrollment.paymentMethod === "Cash"
                      ? t("paymentMethodCash")
                      : enrollment.paymentMethod === "Online"
                        ? t("paymentMethodOnline")
                        : enrollment.paymentMethod === "Transfer"
                          ? t("paymentMethodTransfer")
                          : enrollment.paymentMethod
                  }
                />
              )}
              {enrollment.paymentAmount != null && (
                <DetailRow
                  label={t("paymentAmount")}
                  value={new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR" }).format(
                    enrollment.paymentAmount,
                  )}
                />
              )}
              {enrollment.paidAt && (
                <DetailRow
                  label={t("paymentPaidAt")}
                  value={new Date(enrollment.paidAt).toLocaleString("nl-BE", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                />
              )}
              {enrollment.molliePaymentId && (
                <div>
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    {t("paymentMollieId")}
                  </dt>
                  <dd className="mt-0.5 text-sm text-gray-800">
                    <MolliePaymentId
                      id={enrollment.molliePaymentId}
                      copyLabel={t("paymentCopyMollieId")}
                    />
                  </dd>
                </div>
              )}
              {enrollment.acceptedTerms && (
                <DetailRow
                  label={t("acceptedTerms")}
                  value={t(enrollment.acceptedTerms.type === "link" ? "acceptedTermsLink" : "acceptedTermsText", {
                    version: enrollment.acceptedTerms.version,
                    url: enrollment.acceptedTerms.url ?? "",
                    date: new Date(enrollment.acceptedTerms.acceptedAt).toLocaleString("nl-BE", {
                      dateStyle: "short",
                      timeStyle: "short",
                    }),
                  })}
                />
              )}
              <DetailRow
                label={t("maxGroupSize")}
                value={openEnded && enrollment.maxGroupSize === 4 ? t("maxGroupSizeMore") : String(enrollment.maxGroupSize)}
              />
            </dl>

            {generalResponses.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                  {t("sectionGeneralResponses")}
                </h3>
                <dl className="space-y-3">
                  {generalResponses.map((r, i) => (
                    <div key={i}>
                      <dt className="text-xs text-gray-500">{r.fieldLabel}</dt>
                      <dd className="mt-0.5 text-sm text-gray-800">{r.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                {t("sectionResponses")}
              </h3>
              {personalResponses.length === 0 ? (
                <p className="text-sm text-gray-400">{t("noResponses")}</p>
              ) : (
                <dl className="space-y-3">
                  {personalResponses.map((r, i) => (
                    <div key={i}>
                      <dt className="text-xs text-gray-500">{r.fieldLabel}</dt>
                      <dd className="mt-0.5 text-sm text-gray-800">{r.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        )}

        {/* Tab: Groepsleden */}
        {activeTab === "leden" && hasGroup && (
          <div className="space-y-4">
            {onChangeGroupPriceOption && priceOptions.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">
                  {t("groupPriceLabel")}
                </label>
                {groupPriceLocked ? (
                  <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                    {priceOptions.find((o) => o.id === enrollment.selectedPriceOptionId)?.label
                      ?? t("groupPriceNone")}
                    <span className="mt-1 block text-xs text-gray-400">{t("groupPriceLocked")}</span>
                  </p>
                ) : (
                  <select
                    value={groupPriceMixed ? "mixed" : (enrollment.selectedPriceOptionId ?? "")}
                    onChange={(e) => onChangeGroupPriceOption(e.target.value || null)}
                    className="w-full rounded-md border border-gray-200 px-3 py-2 text-sm focus:border-tennis-green focus:outline-none"
                  >
                    {groupPriceMixed && (
                      <option value="mixed" disabled>{t("groupPriceMixed")}</option>
                    )}
                    <option value="">{t("groupPriceNone")}</option>
                    {priceOptions
                      .slice()
                      .sort((a, b) => a.sortOrder - b.sortOrder)
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label} — €{o.totalPrice}
                          {o.isPublic ? "" : ` ${t("priceOptionHiddenSuffix")}`}
                        </option>
                      ))}
                  </select>
                )}
                <p className="mt-1 text-xs text-gray-400">{t("groupPriceHint")}</p>
              </div>
            )}

            {onMarkGroupPaid && (
              <button
                type="button"
                onClick={onMarkGroupPaid}
                className="mb-3 inline-flex items-center gap-1.5 rounded-lg bg-tennis-green px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-tennis-green/90"
              >
                <Euro size={14} />
                {t("markGroupPaid")}
              </button>
            )}

            <ul className="divide-y divide-gray-50 rounded-lg border border-gray-100">
            {groupMembers!.map((m) => {
              const mAge = computeAge(m.dateOfBirth);
              const mContact = m.hasOwnEmail
                ? (m.studentEmail ?? "")
                : t("viaContact", { email: m.contactEmail });
              return (
                <li
                  key={m.id}
                  className="flex items-start gap-3 px-3 py-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-gray-800">
                        {m.studentName}
                      </span>
                      {m.isGroupLeader && (
                        <span className="shrink-0 rounded bg-tennis-green/10 px-1.5 py-0.5 text-[10px] font-semibold text-tennis-green">
                          {t("leaderBadge")}
                        </span>
                      )}
                      <EnrollmentStatusBadge
                        status={m.status}
                        paymentStatus={m.paymentStatus}
                        className="shrink-0 text-[10px]"
                      />
                    </div>
                    <div className="mt-0.5 truncate text-xs text-gray-500">
                      {[
                        mContact,
                        mAge != null ? t("ageYears", { count: mAge }) : null,
                        m.categoryLabel || null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  {((canEdit && onEditMember) ||
                    (!readOnly && onRemoveMember) ||
                    (onMarkMemberPaid &&
                      m.paymentMethod !== "Online" &&
                      (m.paymentStatus === "Pending" ||
                        m.paymentStatus === "Failed"))) && (
                    <div className="mt-0.5 flex shrink-0 items-center gap-0.5">
                      {onMarkMemberPaid &&
                        m.paymentMethod !== "Online" &&
                        (m.paymentStatus === "Pending" ||
                          m.paymentStatus === "Failed") && (
                          <button
                            type="button"
                            onClick={() => onMarkMemberPaid(m)}
                            aria-label={t("markMemberPaidLabel", { name: m.studentName })}
                            title={t("markMemberPaidLabel", { name: m.studentName })}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-tennis-green/5 hover:text-tennis-green"
                          >
                            <Euro size={13} />
                          </button>
                        )}
                      {canEdit && onEditMember && (
                        <button
                          type="button"
                          onClick={() => onEditMember(m)}
                          aria-label={t("editMemberLabel", { name: m.studentName })}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-gray-50 hover:text-tennis-green"
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                      {!readOnly && onRemoveMember && m.status !== "Cancelled" && (
                        <button
                          type="button"
                          onClick={() => onRemoveMember(m)}
                          aria-label={t("removeMemberLabel", { name: m.studentName })}
                          title={t("removeMemberLabel", { name: m.studentName })}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-gray-400 hover:bg-tennis-green/5 hover:text-tennis-green"
                        >
                          <UserMinus size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
            </ul>
          </div>
        )}

        {/* Tab: Beschikbaarheden */}
        {activeTab === "beschikbaarheden" &&
          (slotsLoading || prefsLoading ? (
            <p className="text-sm text-gray-400">{t("loading")}</p>
          ) : prefMap.size === 0 ? (
            <p className="text-sm text-gray-400">
              {isMember ? t("availabilityViaLeader") : t("noAvailability")}
            </p>
          ) : (
            <AvailabilityGrid timeSlots={timeSlots} prefMap={prefMap} t={t} />
          ))}
        </div>

        {/* Footer (vast onderaan; scrollt niet mee) */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-100 bg-background px-6 py-4">
          {canEdit && !groupMembers && onEdit && (
            <div className="mr-auto">
              <PlayerErasureAction
                kind="enrollments"
                enrollmentId={enrollment.id}
                onErased={() => onOpenChange(false)}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={btnSecondary}
          >
            {t("close")}
          </button>
          {canEdit && !groupMembers && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className={btnPrimary}
            >
              {t("edit")}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DetailRow({
  label,
  value,
  href,
}: {
  label: string;
  value: string;
  href?: string;
}) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-gray-800">
        {href ? (
          <a
            href={href}
            className="break-all text-tennis-green underline decoration-tennis-green/30 underline-offset-2 hover:decoration-tennis-green"
          >
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

// ─── Availability grid (read-only) ──────────────────────────────────────────────

function PrefDot({
  pref,
  title,
}: {
  pref: number | typeof MIXED_PREF | null | undefined;
  title?: string;
}) {
  // Parallelle banen zijn het onderling oneens (bv. legacy-data) — toon een
  // aparte 'gemengd'-stip i.p.v. willekeurig de eerste waarde.
  if (pref === MIXED_PREF)
    return <span title={title} className="inline-block h-3 w-3 rounded-full bg-amber-400" />;
  if (pref === PREF_PREFERRED)
    return <span title={title} className="inline-block h-3 w-3 rounded-full bg-green-500" />;
  if (pref === PREF_AVAILABLE)
    return <span title={title} className="inline-block h-3 w-3 rounded-full border-2 border-blue-500" />;
  if (pref === PREF_UNAVAILABLE) return <X size={13} className="text-gray-400" aria-label={title} />;
  return <span className="text-gray-300">–</span>;
}

// Korte NL-omschrijving van een voorkeur, voor de per-baan tooltip.
function prefLabel(pref: number | undefined, t: (k: string) => string): string {
  if (pref === PREF_PREFERRED) return t("prefPreferred");
  if (pref === PREF_AVAILABLE) return t("prefAvailable");
  if (pref === PREF_UNAVAILABLE) return t("prefUnavailable");
  return "—";
}

function AvailabilityGrid({
  timeSlots,
  prefMap,
  t,
}: {
  timeSlots: TimeSlotDto[];
  prefMap: Map<string, number>;
  t: (key: string) => string;
}) {
  const { days, ranges, cells } = useMemo(() => {
    const daySet = new Set<number>();
    const rangeSet = new Set<string>();
    // range-key + day → lijst van slots (parallelle banen mogelijk)
    const cellMap = new Map<string, TimeSlotDto[]>();
    for (const s of timeSlots) {
      daySet.add(s.dayOfWeek);
      const range = `${s.startTime}–${s.endTime}`;
      rangeSet.add(range);
      const key = `${range}|${s.dayOfWeek}`;
      const list = cellMap.get(key) ?? [];
      list.push(s);
      cellMap.set(key, list);
    }
    return {
      days: [...daySet].sort((a, b) => a - b),
      ranges: [...rangeSet].sort(),
      cells: cellMap,
    };
  }, [timeSlots]);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-sm">
          <colgroup>
            <col style={{ width: "6.5rem" }} />
            {days.map((d) => (
              <col key={d} />
            ))}
          </colgroup>
          <thead>
            <tr className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              <th className="py-2 pr-3 text-left font-semibold" />
              {days.map((d) => (
                <th key={d} className="px-2 py-2 text-center font-semibold">
                  {DAY_NAMES_SHORT[d]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ranges.map((range) => (
              <tr key={range} className="border-t border-gray-100">
                <td className="whitespace-nowrap py-3.5 pr-3 text-xs text-gray-600">
                  {range}
                </td>
                {days.map((d) => {
                  const slots = cells.get(`${range}|${d}`) ?? [];
                  // Parallelle banen op hetzelfde uur delen normaal dezelfde
                  // voorkeur → één bolletje. Verschillen ze (legacy-data), dan
                  // toont de collapse 'mixed'; de per-baan detail staat in de tooltip.
                  return (
                    <td key={d} className="px-2 py-3.5 text-center">
                      {slots.length === 0 ? (
                        <span className="text-gray-200">·</span>
                      ) : (
                        <span className="inline-flex items-center justify-center">
                          <PrefDot
                            pref={collapseParallelPrefs(
                              slots.map((s) => prefMap.get(s.id))
                            )}
                            title={slots
                              .map((s) => `${s.courtName}: ${prefLabel(prefMap.get(s.id), t)}`)
                              .join(" · ")}
                          />
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Legende */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full bg-green-500" />
          {t("prefPreferred")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full border-2 border-blue-500" />
          {t("prefAvailable")}
        </span>
        <span className="flex items-center gap-1.5">
          <X size={13} className="text-gray-400" />
          {t("prefUnavailable")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-full bg-amber-400" />
          {t("prefMixed")}
        </span>
      </div>
    </div>
  );
}
