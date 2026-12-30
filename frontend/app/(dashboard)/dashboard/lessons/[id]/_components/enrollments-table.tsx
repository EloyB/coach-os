"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  Search,
  ChevronDown,
  ChevronRight,
  Eye,
  Pencil,
  Trash2,
  Euro,
  Users,
  User,
  Copy,
  CheckCircle2,
  MoreVertical,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { EditEnrollmentDialog } from "./edit-enrollment-dialog";
import { EnrollmentStatusBadge } from "./enrollment-status-badge";
import {
  getLessonSeriesEnrollments,
  cancelEnrollment,
  cancelEnrollmentGroup,
  removeGroupMember,
  markEnrollmentCashPaid,
  markGroupCashPaid,
  updateBasicEnrollment,
} from "@/lib/api/enrollments";
import type { LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";
import { EnrollmentDetailDialog } from "./enrollment-detail-dialog";
import { useOpenEndedSeries } from "./use-open-ended-series";
import { canEditEnrollment, isEnrollmentManager, isHeadTrainerViewer } from "@/lib/auth";
import { ManualEnrollmentDialog } from "./manual-enrollment-dialog";

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Leeftijd in hele jaren op vandaag; null wanneer geen (geldige) geboortedatum. */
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

function formatEnrolledAt(value: string): string {
  return new Date(value).toLocaleDateString("nl-BE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type Block =
  | { kind: "solo"; enrollment: LessonSeriesEnrollmentDto }
  | {
      kind: "group";
      groupId: string;
      leader: LessonSeriesEnrollmentDto;
      members: LessonSeriesEnrollmentDto[];
    };

/**
 * Groepeert inschrijvingen in solo-rijen en groep-blokken. De leider staat
 * bovenaan de leden; blokken worden alfabetisch gesorteerd (groepen op leidernaam).
 */
function buildBlocks(enrollments: LessonSeriesEnrollmentDto[]): Block[] {
  const byGroup = new Map<string, LessonSeriesEnrollmentDto[]>();
  const solos: LessonSeriesEnrollmentDto[] = [];

  for (const e of enrollments) {
    if (e.enrollmentGroupId == null) {
      solos.push(e);
    } else {
      const list = byGroup.get(e.enrollmentGroupId) ?? [];
      list.push(e);
      byGroup.set(e.enrollmentGroupId, list);
    }
  }

  const blocks: Block[] = [];

  for (const [groupId, members] of byGroup) {
    const leader = members.find((m) => m.isGroupLeader) ?? members[0];
    const sortedMembers = [...members].sort((a, b) => {
      if (a.id === leader.id) return -1;
      if (b.id === leader.id) return 1;
      return a.studentName.localeCompare(b.studentName);
    });
    blocks.push({ kind: "group", groupId, leader, members: sortedMembers });
  }

  for (const enrollment of solos) blocks.push({ kind: "solo", enrollment });

  return blocks.sort((a, b) => displayName(a).localeCompare(displayName(b)));
}

function displayName(block: Block): string {
  return block.kind === "group"
    ? block.leader.studentName
    : block.enrollment.studentName;
}

function contactLine(
  enrollment: LessonSeriesEnrollmentDto,
  viaLabel: (email: string) => string,
): string {
  const primary = enrollment.hasOwnEmail
    ? (enrollment.studentEmail ?? "")
    : viaLabel(enrollment.contactEmail);
  return enrollment.studentPhone
    ? `${primary} · ${enrollment.studentPhone}`
    : primary;
}

// ─── Column count (voor colSpan) ───────────────────────────────────────────────

const COLS = 6;

// ─── Section header row (Groepen / Individueel) ─────────────────────────────────

function SectionHeaderRow({ label, count }: { label: string; count: number }) {
  return (
    <tr>
      <td
        colSpan={COLS}
        className="border-t border-gray-100 bg-gray-50/70 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500"
      >
        {label} <span className="text-gray-400">({count})</span>
      </td>
    </tr>
  );
}

// Kop voor de mobiele kaartenlijst (geen tabelrij).
function SectionHeading({ label, count }: { label: string; count: number }) {
  return (
    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
      {label} <span className="text-gray-400">({count})</span>
    </p>
  );
}

/**
 * Toont het gekozen maximum aantal personen per tijdslot, maar enkel als de inschrijving (of groep) bereid is om
 * met anderen samen te zitten: een solo met maximum 1 of een groep die op zichzelf blijft heeft niets te tonen.
 */
function MaxGroupSizeChip({ max, own }: { max: number; own: number }) {
  const t = useTranslations("enrollmentsTable");
  const openEnded = useOpenEndedSeries();
  if (max <= own) return null;
  return (
    <Badge className="shrink-0 border-0 bg-blue-50 text-blue-700 text-[10px]" title={t("maxGroupSize")}>
      {openEnded && max === 4 ? t("maxChipMore") : t("maxChip", { count: max })}
    </Badge>
  );
}

// ─── Person row (solo of groepslid) ────────────────────────────────────────────

function PersonRow({
  enrollment,
  seriesId,
  isMember,
  isLeader,
  isDuplicate,
  isMatch,
  openMenuId,
  setOpenMenuId,
  variant = "row",
}: {
  enrollment: LessonSeriesEnrollmentDto;
  seriesId: string;
  isMember: boolean;
  isLeader: boolean;
  isDuplicate: boolean;
  isMatch: boolean;
  openMenuId: string | null;
  setOpenMenuId: (id: string | null) => void;
  variant?: "row" | "card";
}) {
  const t = useTranslations("enrollmentsTable");
  const queryClient = useQueryClient();
  const [detailOpen, setDetailOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  // Hoofdtrainer = read-only: geen bewerk-/annuleer-/betaalacties. Reactief zodat
  // het na hydratie klopt (localStorage is null tijdens SSR).
  const [readOnly, setReadOnly] = useState(false);
  const [canManage, setCanManage] = useState(false);
  // Inschrijving bewerken is Admin-only (endpoint = RequireRole("Admin")); gewone
  // trainers zien de bewerk-knop dus niet i.p.v. een gegarandeerde 403 bij opslaan.
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    // Auth staat alleen in localStorage; pas na hydration kunnen acties zichtbaar worden.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadOnly(isHeadTrainerViewer());
    setCanManage(isEnrollmentManager());
    setCanEdit(canEditEnrollment());
  }, []);
  // Mobiele kaart en desktop-rij renderen beide dezelfde inschrijving; een
  // variant-specifieke key voorkomt dat de verborgen tweeling het gedeelde
  // menu-open-state reset.
  const menuKey = variant === "card" ? `card:${enrollment.id}` : enrollment.id;
  const showActionsMenu = openMenuId === menuKey;

  const isCancelled = enrollment.status === "Cancelled";
  const isPendingPayment = enrollment.status === "PendingPayment";
  const ownsPayment = enrollment.enrollmentGroupId == null || enrollment.isGroupLeader;
  // Afvinkbaar zodra er een openstaande betaling is (PendingPayment), of zodra er een
  // lesmoment aangeboden werd dat de leerling nog niet bevestigde: dan bevestigt
  // "Markeer als betaald" het namens de leerling.
  const canMarkPaid =
    ownsPayment &&
    !isCancelled &&
    (isPendingPayment || enrollment.isAwaitingConfirmation);
  const age = computeAge(enrollment.dateOfBirth);

  const cancelMutation = useMutation({
    mutationFn: () => cancelEnrollment(seriesId, enrollment.id),
    onSuccess: () => {
      toast.success(t("toastCancelled"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
  });

  const markPaidMutation = useMutation({
    mutationFn: () => markEnrollmentCashPaid(enrollment.id),
    onSuccess: () => {
      toast.success(t("toastMarkedPaid"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
  });

  const actionsMenu = (
    <Popover
      open={showActionsMenu}
      onOpenChange={(o) => setOpenMenuId(o ? menuKey : null)}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={t("actionsLabel", { name: enrollment.studentName })}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-gray-100 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
        >
          <MoreVertical size={15} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        onClick={(e) => e.stopPropagation()}
        className="w-52 p-1 text-sm"
      >
        <button
          type="button"
          onClick={() => {
            setOpenMenuId(null);
            setDetailOpen(true);
          }}
          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-gray-700 hover:bg-gray-50"
        >
          <Eye size={13} />
          {t("viewDetails")}
        </button>
        {!readOnly && canMarkPaid && (
          <button
            type="button"
            disabled={markPaidMutation.isPending}
            onClick={() => {
              setOpenMenuId(null);
              markPaidMutation.mutate();
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-tennis-green hover:bg-tennis-green/5 disabled:opacity-50"
          >
            <Euro size={13} />
            {t("markPaid")}
          </button>
        )}
        {canEdit && !isCancelled && (
          <button
            type="button"
            onClick={() => {
              setOpenMenuId(null);
              setEditing(true);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-tennis-green/5 hover:text-tennis-green"
          >
            <Pencil size={13} />
            {t("editAction")}
          </button>
        )}
        {canManage && !isCancelled && (
          <button
            type="button"
            disabled={cancelMutation.isPending}
            onClick={() => {
              setOpenMenuId(null);
              setConfirmCancelOpen(true);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 size={13} />
            {t("cancelAction")}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );

  const dialogs = (
    <>
      <EnrollmentDetailDialog
        enrollment={enrollment}
        seriesId={seriesId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onEdit={() => {
          setDetailOpen(false);
          setEditing(true);
        }}
      />

      <EditEnrollmentDialog
        enrollment={enrollment}
        seriesId={seriesId}
        open={editing}
        onOpenChange={setEditing}
      />

      <AlertDialog open={confirmCancelOpen} onOpenChange={setConfirmCancelOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("cancelTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("cancelBody", { name: enrollment.studentName })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("back")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => cancelMutation.mutate()}
              className="bg-red-600 hover:bg-red-700"
            >
              {t("confirmCancel")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (variant === "card") {
    return (
      <>
        <div
          onClick={() => setDetailOpen(true)}
          className={`rounded-xl border border-gray-100 bg-white p-3 ${
            isCancelled ? "opacity-50" : "cursor-pointer hover:border-gray-200"
          } ${isMatch ? "bg-tennis-lime/10" : ""} ${
            isMember ? "ml-4 border-l-2 border-l-tennis-green/20" : ""
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {isMember && (
                  <User size={13} className="shrink-0 text-gray-300" />
                )}
                <span
                  className={`text-sm font-medium text-gray-800 ${
                    isCancelled ? "line-through" : ""
                  }`}
                >
                  {enrollment.studentName}
                </span>
                {isLeader && (
                  <span className="shrink-0 rounded bg-tennis-green/10 px-1.5 py-0.5 text-[10px] font-semibold text-tennis-green">
                    {t("leader")}
                  </span>
                )}
                {isDuplicate && (
                  <Badge className="shrink-0 border-0 bg-amber-100 text-amber-700 text-[10px]">
                    {t("possibleDuplicate")}
                  </Badge>
                )}
                {!enrollment.enrollmentGroupId && <MaxGroupSizeChip max={enrollment.maxGroupSize} own={1} />}
              </div>
              <p className="mt-1 break-all text-xs text-gray-500">
                {enrollment.hasOwnEmail
                  ? (enrollment.studentEmail ?? "")
                  : t("viaContact", { email: enrollment.contactEmail })}
              </p>
              {enrollment.studentPhone && (
                <p className="mt-0.5 text-xs text-gray-500">
                  {enrollment.studentPhone}
                </p>
              )}
              <EnrollmentStatusBadge
                status={enrollment.status}
                paymentStatus={enrollment.paymentStatus}
                className="mt-1.5 text-xs"
              />
            </div>
            <div onClick={(e) => e.stopPropagation()} className="shrink-0">
              {actionsMenu}
            </div>
          </div>
        </div>
        {dialogs}
      </>
    );
  }

  return (
    <>
      <tr
        className={`border-t border-gray-50 ${
          isCancelled ? "opacity-50" : "hover:bg-gray-50/60 cursor-pointer"
        } ${isMatch ? "bg-tennis-lime/10" : ""}`}
        onClick={() => setDetailOpen(true)}
      >
        {/* Naam */}
        <td className={`px-4 py-2.5 ${isMember ? "pl-10" : ""}`}>
          <div className="flex items-center gap-2 min-w-0">
            {isMember && (
              <User size={13} className="shrink-0 text-gray-300" />
            )}
            <span
              className={`text-sm font-medium text-gray-800 truncate ${
                isCancelled ? "line-through" : ""
              }`}
            >
              {enrollment.studentName}
            </span>
            {isLeader && (
              <span className="shrink-0 rounded bg-tennis-green/10 px-1.5 py-0.5 text-[10px] font-semibold text-tennis-green">
                {t("leader")}
              </span>
            )}
            {isDuplicate && (
              <Badge className="shrink-0 border-0 bg-amber-100 text-amber-700 text-[10px]">
                {t("possibleDuplicate")}
              </Badge>
            )}
            {!enrollment.enrollmentGroupId && <MaxGroupSizeChip max={enrollment.maxGroupSize} own={1} />}
          </div>
        </td>

        {/* Contact */}
        <td className="px-4 py-2.5">
          <span className="block max-w-[220px] truncate text-xs text-gray-500">
            {contactLine(enrollment, (email) => t("viaContact", { email }))}
          </span>
        </td>

        {/* Leeftijd */}
        <td className="px-4 py-2.5 text-xs text-gray-600 whitespace-nowrap">
          {age != null ? t("ageYears", { count: age }) : t("unknown")}
        </td>

        {/* Ingeschreven */}
        <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">
          {formatEnrolledAt(enrollment.enrolledAt)}
        </td>

        {/* Status */}
        <td className="px-4 py-2.5">
          <EnrollmentStatusBadge
            status={enrollment.status}
            paymentStatus={enrollment.paymentStatus}
            className="text-xs"
          />
        </td>

        {/* Acties */}
        <td className="px-4 py-2.5 text-right whitespace-nowrap">
          {actionsMenu}
        </td>
      </tr>
      {dialogs}
    </>
  );
}

// ─── Group block (inklapbare kop + ledenrijen) ─────────────────────────────────

function GroupBlockRows({
  block,
  seriesId,
  forceExpanded,
  duplicateIds,
  matchedIds,
  openMenuId,
  setOpenMenuId,
  variant = "row",
}: {
  block: Extract<Block, { kind: "group" }>;
  seriesId: string;
  forceExpanded: boolean;
  duplicateIds: Set<string>;
  matchedIds: Set<string> | null;
  openMenuId: string | null;
  setOpenMenuId: (id: string | null) => void;
  variant?: "row" | "card";
}) {
  const t = useTranslations("enrollmentsTable");
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [editingMember, setEditingMember] =
    useState<LessonSeriesEnrollmentDto | null>(null);
  const [memberToRemove, setMemberToRemove] =
    useState<LessonSeriesEnrollmentDto | null>(null);
  // Hoofdtrainer = read-only: geen betaal-/annuleer-acties op groepsniveau.
  const [readOnly, setReadOnly] = useState(false);
  const [canManage, setCanManage] = useState(false);
  // Prijsoptie wijzigen is Admin-only (endpoint = RequireRole("Admin")); hoofdtrainers
  // zien de selector dus niet i.p.v. een gegarandeerde 403 bij het opslaan.
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    // Auth staat alleen in localStorage; pas na hydration kunnen acties zichtbaar worden.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadOnly(isHeadTrainerViewer());
    setCanManage(isEnrollmentManager());
    setCanEdit(canEditEnrollment());
  }, []);
  const expanded = forceExpanded || open;

  const { leader, members } = block;
  const menuId = `${variant === "card" ? "cardgroup" : "group"}:${block.groupId}`;
  const showActionsMenu = openMenuId === menuId;
  // Groep heeft nog iets te innen zolang één lid (of de leider bij een online-groep)
  // een openstaande óf mislukte betaling heeft. Mislukt telt mee zodat een vastgelopen
  // online-betaling die later via overschrijving betaald werd, alsnog afvinkbaar is.
  const groupHasOpenPayment = members.some(
    (m) => m.paymentStatus === "Pending" || m.paymentStatus === "Failed",
  );
  // Nog geen betaling, maar wel een aangeboden lesmoment dat de groep niet bevestigde:
  // dan bevestigt "Markeer hele groep als betaald" het namens de groep.
  const groupCanMarkPaid =
    groupHasOpenPayment ||
    (leader.isAwaitingConfirmation && leader.status !== "Cancelled");

  const markGroupPaidMutation = useMutation({
    mutationFn: () => markGroupCashPaid(leader.id),
    onSuccess: () => {
      toast.success(t("toastMarkedPaid"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
  });

  const markMemberPaidMutation = useMutation({
    mutationFn: (memberId: string) => markEnrollmentCashPaid(memberId),
    onSuccess: () => {
      toast.success(t("toastMarkedPaid"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
  });

  // Lid uit de groep halen vanuit de detail-dialog (zelfde actie als het icoon op de ledenrij).
  const removeMemberMutation = useMutation({
    mutationFn: ({ member, cancel }: { member: LessonSeriesEnrollmentDto; cancel: boolean }) =>
      removeGroupMember(seriesId, member.enrollmentGroupId!, member.id, cancel),
    onSuccess: (_data, { cancel }) => {
      toast.success(cancel ? t("removeFromGroupCancelSuccess") : t("removeFromGroupSuccess"));
      setMemberToRemove(null);
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["planning", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
    onError: () => toast.error(t("removeFromGroupError")),
  });

  // Prijsoptie voor de hele groep: bewerk ze op de leider; de backend propageert naar alle leden.
  const changeGroupPriceMutation = useMutation({
    mutationFn: (optionId: string | null) =>
      updateBasicEnrollment(seriesId, leader.id, {
        studentName: leader.studentName,
        contactEmail: leader.contactEmail,
        studentEmail: leader.studentEmail,
        studentPhone: leader.studentPhone,
        dateOfBirth: leader.dateOfBirth ?? "",
        selectedPriceOptionId: optionId,
        applyPriceToGroup: true,
      }),
    onSuccess: () => {
      toast.success(t("groupPriceSuccess"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
    onError: () => toast.error(t("groupPriceError")),
  });

  const cancelGroupMutation = useMutation({
    mutationFn: () => cancelEnrollmentGroup(seriesId, block.groupId),
    onSuccess: () => {
      toast.success(t("toastGroupCancelled"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
    onError: () => {
      toast.error(t("toastGroupCancelError"));
    },
  });

  const groupActionsMenu = (
    <Popover
      open={showActionsMenu}
      onOpenChange={(o) => setOpenMenuId(o ? menuId : null)}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={t("actionsLabelGroup", { name: leader.studentName })}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-gray-100 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
        >
          <MoreVertical size={15} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        onClick={(e) => e.stopPropagation()}
        className="w-52 p-1 text-sm"
      >
        <button
          type="button"
          onClick={() => {
            setOpenMenuId(null);
            setDetailOpen(true);
          }}
          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-gray-700 hover:bg-gray-50"
        >
          <Eye size={13} />
          {t("viewDetails")}
        </button>
        {canManage &&
          leader.status !== "Confirmed" &&
          leader.status !== "PendingPayment" && (
            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                setAddMemberOpen(true);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50"
            >
              <UserPlus size={13} />
              {t("addMember")}
            </button>
          )}
        {!readOnly && groupCanMarkPaid && (
          <button
            type="button"
            disabled={markGroupPaidMutation.isPending}
            onClick={() => {
              setOpenMenuId(null);
              markGroupPaidMutation.mutate();
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-tennis-green hover:bg-tennis-green/5 disabled:opacity-50"
          >
            <Euro size={13} />
            {t("markGroupPaid")}
          </button>
        )}
        {canManage && (
          <button
            type="button"
            disabled={cancelGroupMutation.isPending}
            onClick={() => {
              setOpenMenuId(null);
              setConfirmCancelOpen(true);
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 size={13} />
            {t("cancelGroup")}
          </button>
        )}
      </PopoverContent>
    </Popover>
  );

  const groupDialogs = (
    <>
      <EnrollmentDetailDialog
        enrollment={leader}
        seriesId={seriesId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onEdit={() => {}}
        groupMembers={members}
        onEditMember={setEditingMember}
        onRemoveMember={canManage ? setMemberToRemove : undefined}
        onMarkMemberPaid={
          !readOnly ? (m) => markMemberPaidMutation.mutate(m.id) : undefined
        }
        onMarkGroupPaid={
          !readOnly && groupCanMarkPaid
            ? () => markGroupPaidMutation.mutate()
            : undefined
        }
        onChangeGroupPriceOption={
          canEdit ? (id) => changeGroupPriceMutation.mutate(id) : undefined
        }
      />

      <ManualEnrollmentDialog
        seriesId={seriesId}
        groupId={block.groupId}
        open={addMemberOpen}
        onOpenChange={setAddMemberOpen}
      />

      <AlertDialog
        open={memberToRemove !== null}
        onOpenChange={(o) => !o && setMemberToRemove(null)}
      >
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("removeFromGroupTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("removeFromGroupBody", {
                name: memberToRemove?.studentName ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
            <AlertDialogCancel>{t("back")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                memberToRemove &&
                removeMemberMutation.mutate({
                  member: memberToRemove,
                  cancel: true,
                })
              }
              className="bg-red-600 hover:bg-red-700"
            >
              {t("removeFromGroupCancel")}
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() =>
                memberToRemove &&
                removeMemberMutation.mutate({
                  member: memberToRemove,
                  cancel: false,
                })
              }
              className="bg-tennis-green hover:bg-tennis-green/90"
            >
              {t("removeFromGroupDetach")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editingMember && (
        <EditEnrollmentDialog
          enrollment={editingMember}
          seriesId={seriesId}
          open={editingMember !== null}
          onOpenChange={(o) => !o && setEditingMember(null)}
        />
      )}

      <AlertDialog open={confirmCancelOpen} onOpenChange={setConfirmCancelOpen}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("cancelGroupTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("cancelGroupBody", { count: members.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("back")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => cancelGroupMutation.mutate()}
              className="bg-red-600 hover:bg-red-700"
            >
              {t("confirmCancel")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (variant === "card") {
    return (
      <>
        <div
          onClick={() => setDetailOpen(true)}
          className="cursor-pointer rounded-xl border border-gray-100 bg-gray-50/60 p-3 hover:border-gray-200"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Users size={14} className="shrink-0 text-tennis-green" />
                <span className="text-sm font-semibold text-gray-800">
                  {t("group")} · {leader.studentName}
                </span>
                <Badge className="shrink-0 border-0 bg-tennis-green/10 text-tennis-green text-[11px]">
                  {t("members", { count: members.length })}
                </Badge>
                <MaxGroupSizeChip max={leader.maxGroupSize} own={members.length} />
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {formatEnrolledAt(leader.enrolledAt)}
              </p>
              <EnrollmentStatusBadge
                status={leader.status}
                paymentStatus={leader.paymentStatus}
                className="mt-1.5 text-xs"
              />
            </div>
            <div onClick={(e) => e.stopPropagation()} className="shrink-0">
              {groupActionsMenu}
            </div>
          </div>
        </div>
        {groupDialogs}
      </>
    );
  }

  return (
    <>
      <tr
        className="border-t border-gray-100 bg-gray-50/40 cursor-pointer hover:bg-gray-50"
        onClick={() => setDetailOpen(true)}
      >
        {/* Naam / groepskop */}
        <td className="px-4 py-2.5" colSpan={2}>
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen((v) => !v);
              }}
              aria-label={expanded ? t("collapseGroup") : t("expandGroup")}
              className="-m-1 shrink-0 rounded p-1 text-gray-400 hover:bg-gray-200/60 hover:text-gray-600"
            >
              {expanded ? (
                <ChevronDown size={15} />
              ) : (
                <ChevronRight size={15} />
              )}
            </button>
            <Users size={14} className="shrink-0 text-tennis-green" />
            <span className="truncate text-sm font-semibold text-gray-800">
              {t("group")} · {leader.studentName}
            </span>
            <Badge className="shrink-0 border-0 bg-tennis-green/10 text-tennis-green text-[11px]">
              {t("members", { count: members.length })}
            </Badge>
            <MaxGroupSizeChip max={leader.maxGroupSize} own={members.length} />
          </div>
        </td>

        {/* Leeftijd (leeg voor kop) */}
        <td className="px-4 py-2.5" />

        {/* Ingeschreven */}
        <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">
          {formatEnrolledAt(leader.enrolledAt)}
        </td>

        {/* Status (leider) */}
        <td className="px-4 py-2.5">
          <EnrollmentStatusBadge
            status={leader.status}
            paymentStatus={leader.paymentStatus}
            className="text-xs"
          />
        </td>

        {/* Acties — groepsniveau */}
        <td className="px-4 py-2.5 text-right whitespace-nowrap">
          {groupActionsMenu}
        </td>
      </tr>

      {expanded &&
        members.map((m) => (
          <MemberRow
            key={m.id}
            enrollment={m}
            seriesId={seriesId}
            canManage={canManage}
            isLeader={m.id === leader.id}
            isDuplicate={duplicateIds.has(m.id)}
            isMatch={matchedIds?.has(m.id) ?? false}
            openMenuId={openMenuId}
            setOpenMenuId={setOpenMenuId}
          />
        ))}
      {groupDialogs}
    </>
  );
}

// ─── Member row (read-only, binnen een uitgeklapte groep) ───────────────────────

function MemberRow({
  enrollment,
  seriesId,
  canManage,
  isLeader,
  isDuplicate,
  isMatch,
  openMenuId,
  setOpenMenuId,
}: {
  enrollment: LessonSeriesEnrollmentDto;
  seriesId: string;
  canManage: boolean;
  isLeader: boolean;
  isDuplicate: boolean;
  isMatch: boolean;
  openMenuId: string | null;
  setOpenMenuId: (id: string | null) => void;
}) {
  const t = useTranslations("enrollmentsTable");
  const queryClient = useQueryClient();
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  // Hoofdtrainer = read-only (geen betaalactie); bewerken is Admin-only. Reactief
  // zodat het na hydratie klopt (localStorage is null tijdens SSR).
  const [readOnly, setReadOnly] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReadOnly(isHeadTrainerViewer());
    setCanEdit(canEditEnrollment());
  }, []);
  const isCancelled = enrollment.status === "Cancelled";
  const age = computeAge(enrollment.dateOfBirth);

  const menuKey = `member:${enrollment.id}`;
  const showActionsMenu = openMenuId === menuKey;
  // Per lid afrekenen geldt voor een eigen (niet-online) betaling die nog openstaat of
  // mislukte. De gedeelde online leider-betaling wordt via "hele groep" afgehandeld.
  const canMarkPaid =
    !readOnly &&
    enrollment.paymentMethod !== "Online" &&
    (enrollment.paymentStatus === "Pending" ||
      enrollment.paymentStatus === "Failed");
  const canRemove = canManage && !isCancelled;
  const canEditMember = canEdit && !isCancelled;
  const hasActions = canMarkPaid || canRemove || canEditMember;

  const removeMemberMutation = useMutation({
    mutationFn: (cancel: boolean) =>
      removeGroupMember(seriesId, enrollment.enrollmentGroupId!, enrollment.id, cancel),
    onSuccess: (_data, cancel) => {
      toast.success(cancel ? t("removeFromGroupCancelSuccess") : t("removeFromGroupSuccess"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["planning", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
    onError: () => toast.error(t("removeFromGroupError")),
  });

  const markPaidMutation = useMutation({
    mutationFn: () => markEnrollmentCashPaid(enrollment.id),
    onSuccess: () => {
      toast.success(t("toastMarkedPaid"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
    },
  });

  return (
    <>
    <tr
      className={`border-t border-gray-50 ${isCancelled ? "opacity-50" : ""} ${
        isMatch ? "bg-tennis-lime/10" : ""
      }`}
    >
      <td className="px-4 py-2.5 pl-10">
        <div className="flex min-w-0 items-center gap-2">
          <User size={13} className="shrink-0 text-gray-300" />
          <span
            className={`truncate text-sm font-medium text-gray-800 ${
              isCancelled ? "line-through" : ""
            }`}
          >
            {enrollment.studentName}
          </span>
          {isLeader && (
            <span className="shrink-0 rounded bg-tennis-green/10 px-1.5 py-0.5 text-[10px] font-semibold text-tennis-green">
              {t("leader")}
            </span>
          )}
          {isDuplicate && (
            <Badge className="shrink-0 border-0 bg-amber-100 text-amber-700 text-[10px]">
              {t("possibleDuplicate")}
            </Badge>
          )}
        </div>
      </td>
      <td className="px-4 py-2.5">
        <span className="block max-w-[220px] truncate text-xs text-gray-500">
          {contactLine(enrollment, (email) => t("viaContact", { email }))}
        </span>
      </td>
      <td className="px-4 py-2.5 text-xs text-gray-600 whitespace-nowrap">
        {age != null ? t("ageYears", { count: age }) : t("unknown")}
      </td>
      <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">
        {formatEnrolledAt(enrollment.enrolledAt)}
      </td>
      <td className="px-4 py-2.5">
        <EnrollmentStatusBadge
          status={enrollment.status}
          paymentStatus={enrollment.paymentStatus}
          className="text-xs"
        />
      </td>
      <td className="px-4 py-2.5 text-right whitespace-nowrap">
        {hasActions && (
          <Popover
            open={showActionsMenu}
            onOpenChange={(o) => setOpenMenuId(o ? menuKey : null)}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={t("actionsLabel", { name: enrollment.studentName })}
                className="ml-auto flex h-8 w-8 items-center justify-center rounded-md border border-gray-100 text-gray-400 hover:bg-gray-50 hover:text-gray-700"
              >
                <MoreVertical size={15} />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-1 text-sm">
              {canMarkPaid && (
                <button
                  type="button"
                  disabled={markPaidMutation.isPending}
                  onClick={() => {
                    setOpenMenuId(null);
                    markPaidMutation.mutate();
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-tennis-green hover:bg-tennis-green/5 disabled:opacity-50"
                >
                  <Euro size={13} />
                  {t("markPaid")}
                </button>
              )}
              {canEditMember && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    setEditing(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-gray-700 hover:bg-tennis-green/5 hover:text-tennis-green"
                >
                  <Pencil size={13} />
                  {t("editAction")}
                </button>
              )}
              {canRemove && (
                <button
                  type="button"
                  disabled={removeMemberMutation.isPending}
                  onClick={() => {
                    setOpenMenuId(null);
                    setConfirmRemoveOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  <UserMinus size={13} />
                  {t("removeFromGroup")}
                </button>
              )}
            </PopoverContent>
          </Popover>
        )}
      </td>
    </tr>

    <AlertDialog open={confirmRemoveOpen} onOpenChange={setConfirmRemoveOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("removeFromGroupTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("removeFromGroupBody", { name: enrollment.studentName })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col gap-2 sm:flex-row">
          <AlertDialogCancel>{t("back")}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => removeMemberMutation.mutate(true)}
            className="bg-red-600 hover:bg-red-700"
          >
            {t("removeFromGroupCancel")}
          </AlertDialogAction>
          <AlertDialogAction
            onClick={() => removeMemberMutation.mutate(false)}
            className="bg-tennis-green hover:bg-tennis-green/90"
          >
            {t("removeFromGroupDetach")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <EditEnrollmentDialog
      enrollment={enrollment}
      seriesId={seriesId}
      open={editing}
      onOpenChange={setEditing}
    />
    </>
  );
}

// ─── Table ─────────────────────────────────────────────────────────────────────

function EnrollmentsTable({
  enrollments,
  seriesId,
}: {
  enrollments: LessonSeriesEnrollmentDto[];
  seriesId: string;
}) {
  const t = useTranslations("enrollmentsTable");
  const [query, setQuery] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  // Eén open acties-menu tegelijk (rij-id), gedeeld over alle rijen. Radix Popover
  // sluit zelf bij klik-buiten/Escape en portalt de inhoud buiten de scroll-container.
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const cancelledCount = useMemo(
    () => enrollments.filter((e) => e.status === "Cancelled").length,
    [enrollments],
  );

  // Mogelijke dubbels: zelfde contactadres + genormaliseerde naam > 1x.
  const duplicateIds = useMemo(() => {
    const keyed = enrollments.map((e) => ({
      id: e.id,
      key: `${e.contactEmail}|${e.studentName.trim().toLowerCase()}`,
    }));
    return new Set(
      keyed
        .filter((row) => keyed.filter((o) => o.key === row.key).length > 1)
        .map((row) => row.id),
    );
  }, [enrollments]);

  const visible = useMemo(
    () => (showCancelled ? enrollments : enrollments.filter((e) => e.status !== "Cancelled")),
    [enrollments, showCancelled],
  );

  const blocks = useMemo(() => buildBlocks(visible), [visible]);

  const q = query.trim().toLowerCase();
  const matches = (e: LessonSeriesEnrollmentDto) =>
    e.studentName.toLowerCase().includes(q);

  // Bij zoeken: enkel matchende blokken; groepen uitgeklapt; matchende leden gehighlight.
  const { filteredBlocks, matchedIds } = useMemo(() => {
    if (!q) return { filteredBlocks: blocks, matchedIds: null as Set<string> | null };
    const ids = new Set<string>();
    const kept = blocks.filter((b) => {
      if (b.kind === "solo") {
        if (matches(b.enrollment)) {
          ids.add(b.enrollment.id);
          return true;
        }
        return false;
      }
      const memberMatches = b.members.filter(matches);
      memberMatches.forEach((m) => ids.add(m.id));
      return memberMatches.length > 0;
    });
    return { filteredBlocks: kept, matchedIds: ids };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, q]);

  const groupBlocks = filteredBlocks.filter(
    (b): b is Extract<Block, { kind: "group" }> => b.kind === "group",
  );
  const soloBlocks = filteredBlocks.filter(
    (b): b is Extract<Block, { kind: "solo" }> => b.kind === "solo",
  );

  return (
    <div>
      {/* Zoekveld */}
      <div className="flex items-center gap-3 px-5 py-3 border-b border-gray-100">
        <div className="relative flex-1 max-w-xs">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-tennis-green focus:ring-2 focus:ring-tennis-green/20"
          />
        </div>
        {cancelledCount > 0 && (
          <button
            type="button"
            onClick={() => setShowCancelled((v) => !v)}
            className="text-xs font-medium text-gray-500 hover:text-gray-700"
          >
            {showCancelled ? t("hideCancelled") : t("showCancelled", { count: cancelledCount })}
          </button>
        )}
      </div>

      {filteredBlocks.length === 0 ? (
        <div className="py-10 text-center text-sm text-gray-400">
          {q ? t("noResults", { query }) : t("empty")}
        </div>
      ) : (
        <>
          {/* Mobiel: kaartenlijst i.p.v. tabel (geen horizontale scroll/overflow) */}
          <div className="space-y-5 p-4 sm:hidden">
            {soloBlocks.length > 0 && (
              <div>
                <SectionHeading
                  label={t("sectionIndividual")}
                  count={soloBlocks.length}
                />
                <div className="space-y-2">
                  {soloBlocks.map((block) => (
                    <PersonRow
                      key={block.enrollment.id}
                      enrollment={block.enrollment}
                      seriesId={seriesId}
                      isMember={false}
                      isLeader={false}
                      isDuplicate={duplicateIds.has(block.enrollment.id)}
                      isMatch={matchedIds?.has(block.enrollment.id) ?? false}
                      openMenuId={openMenuId}
                      setOpenMenuId={setOpenMenuId}
                      variant="card"
                    />
                  ))}
                </div>
              </div>
            )}
            {groupBlocks.length > 0 && (
              <div>
                <SectionHeading
                  label={t("sectionGroups")}
                  count={groupBlocks.length}
                />
                <div className="space-y-2">
                  {groupBlocks.map((block) => (
                    <GroupBlockRows
                      key={block.groupId}
                      block={block}
                      seriesId={seriesId}
                      forceExpanded={!!q}
                      duplicateIds={duplicateIds}
                      matchedIds={matchedIds}
                      openMenuId={openMenuId}
                      setOpenMenuId={setOpenMenuId}
                      variant="card"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Desktop: tabel */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[640px] table-fixed border-collapse text-left [&_td]:border-r [&_td]:border-gray-100 [&_th]:border-r [&_th]:border-gray-100 [&_td:last-child]:border-r-0 [&_th:last-child]:border-r-0">
            <colgroup>
              <col style={{ width: "36%" }} />
              <col style={{ width: "26%" }} />
              <col style={{ width: "8%" }} />
              <col style={{ width: "12%" }} />
              <col style={{ width: "12%" }} />
              <col style={{ width: "6%" }} />
            </colgroup>
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50/70 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                <th className="px-4 py-2 font-semibold">{t("colName")}</th>
                <th className="px-4 py-2 font-semibold">{t("colContact")}</th>
                <th className="px-4 py-2 font-semibold">{t("colAge")}</th>
                <th className="px-4 py-2 font-semibold">{t("colEnrolled")}</th>
                <th className="px-4 py-2 font-semibold">{t("colStatus")}</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {soloBlocks.length > 0 && (
                <SectionHeaderRow label={t("sectionIndividual")} count={soloBlocks.length} />
              )}
              {soloBlocks.map((block) => (
                <PersonRow
                  key={block.enrollment.id}
                  enrollment={block.enrollment}
                  seriesId={seriesId}
                  isMember={false}
                  isLeader={false}
                  isDuplicate={duplicateIds.has(block.enrollment.id)}
                  isMatch={matchedIds?.has(block.enrollment.id) ?? false}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                />
              ))}

              {groupBlocks.length > 0 && (
                <SectionHeaderRow label={t("sectionGroups")} count={groupBlocks.length} />
              )}
              {groupBlocks.map((block) => (
                <GroupBlockRows
                  key={block.groupId}
                  block={block}
                  seriesId={seriesId}
                  forceExpanded={!!q}
                  duplicateIds={duplicateIds}
                  matchedIds={matchedIds}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                />
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Section (fetch + kop + tabel) ─────────────────────────────────────────────

export function EnrollmentsSection({ seriesId }: { seriesId: string }) {
  const t = useTranslations("enrollmentsTable");
  const [copied, setCopied] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    // Auth staat alleen in localStorage; pas na hydration kunnen acties zichtbaar worden.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanManage(isEnrollmentManager());
  }, []);

  const { data: enrollments = [], isLoading } = useQuery({
    queryKey: ["enrollments", seriesId],
    queryFn: () => getLessonSeriesEnrollments(seriesId),
  });

  const activeCount = enrollments.filter(
    (e) => e.status === "Confirmed" || e.status === "Pending",
  ).length;

  function handleCopyLink() {
    const url = `${window.location.origin}/enroll/${seriesId}`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      id="enrollments"
      className="bg-white rounded-xl shadow-sm shadow-gray-100 overflow-visible scroll-mt-20"
    >
      <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-gray-800">{t("title")}</h2>
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-tennis-green/10 text-xs font-bold text-tennis-green">
            {activeCount}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {/* Desktop: knoppen inline */}
          {canManage && (
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="hidden rounded-lg bg-tennis-green px-3 py-1.5 text-xs font-semibold text-white hover:bg-tennis-green/90 sm:block"
            >
              {t("manualAdd")}
            </button>
          )}
          <button
            onClick={handleCopyLink}
            className="hidden items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 sm:flex"
          >
            {copied ? (
              <>
                <CheckCircle2 size={12} className="text-green-500" />
                {t("copied")}
              </>
            ) : (
              <>
                <Copy size={12} />
                {t("copyLink")}
              </>
            )}
          </button>

          {/* Mobiel: ⋮-menu met dezelfde acties */}
          <Popover open={headerMenuOpen} onOpenChange={setHeaderMenuOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Meer acties"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 sm:hidden"
              >
                <MoreVertical size={16} />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-1 text-sm">
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setManualOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-gray-700 hover:bg-gray-50"
                >
                  <UserPlus size={14} />
                  {t("manualAdd")}
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-gray-700 hover:bg-gray-50"
              >
                {copied ? (
                  <>
                    <CheckCircle2 size={14} className="text-green-500" />
                    {t("copied")}
                  </>
                ) : (
                  <>
                    <Copy size={14} />
                    {t("copyLink")}
                  </>
                )}
              </button>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {isLoading ? (
        <div className="p-8 text-center">
          <div className="mx-auto h-4 w-4 animate-spin rounded-full border-2 border-tennis-green/30 border-t-tennis-green" />
        </div>
      ) : enrollments.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-gray-100">
            <Users size={15} className="text-gray-400" />
          </div>
          <p className="text-sm text-gray-400">{t("empty")}</p>
        </div>
      ) : (
        <EnrollmentsTable enrollments={enrollments} seriesId={seriesId} />
      )}
      <ManualEnrollmentDialog
        seriesId={seriesId}
        open={manualOpen}
        onOpenChange={setManualOpen}
      />
    </div>
  );
}

// ─── Edit dialog (verplaatst uit page.tsx) ─────────────────────────────────────
