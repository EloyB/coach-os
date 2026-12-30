"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Pencil,
  X,
  Trash2,
  Plus,
  CalendarDays,
  Euro,
  AlertTriangle,
  Building2,
  ClipboardList,
  MoreVertical,
  Download,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getLessonSeriesById,
  updateLessonSeries,
  deleteLessonSeries,
  exportSeriePlanning,
  LessonDto,
} from "@/lib/api/lessonSeries";
import { downloadBlob } from "@/lib/download";
import {
  getEnrollmentForm,
  saveEnrollmentForm,
} from "@/lib/api/enrollments";
import type {
  SaveFormFieldRequest,
} from "@/lib/api/enrollments";

import { getTennisClubs } from "@/lib/api/tennisClubs";
import {
  MOLLIE_CONNECTION_QUERY_KEY,
  getMollieConnectionStatus,
} from "@/lib/api/mollieConnect";
import { useTranslations } from "next-intl";
import { getAuthUser } from "@/lib/auth";
import { useClientValue } from "@/lib/hooks/use-client-value";
import { FieldError } from "@/components/forms/field-error";
import { DescriptionEditor, DescriptionView } from "@/components/forms/rich-text-editor";
import { FormPrivacyWarning } from "@/components/forms/form-privacy-warning";
import { DatePicker } from "@/components/ui/date-picker";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { inputClass } from "@/lib/styles";
import { formatDateShort, formatDateNL } from "@/lib/date-utils";
import { PriceMatrixSection } from "./_components/price-matrix-section";
import { EnrollmentsSection } from "./_components/enrollments-table";

// ─── Edit Series Form ─────────────────────────────────────────────────────────

const editSchema = z
  .object({
    name: z.string().min(1, "Naam is verplicht").max(200),
    description: z.string().max(20000, "De omschrijving is te lang").optional(),
    tennisClubId: z.string().min(1, "Tennisclub is verplicht"),
    price: z.number().min(0),
    registrationDeadline: z.string().optional(),
    isActive: z.boolean(),
    minAge: z.number().int().min(0).max(120),
    maxAge: z.number().int().min(0).max(120),
    minimumAvailableSlots: z.number().int().min(1).max(50),
    allowSoloEnrollment: z.boolean(),
    allowGroupEnrollment: z.boolean(),
    showEnrollmentCount: z.boolean(),
    /** Geen invoerveld: gaat ongewijzigd mee, anders wist opslaan het maximum. */
    maxRegistrations: z.number().nullable(),
    acceptOnlinePayment: z.boolean(),
    acceptManualPayment: z.boolean(),
  })
  .refine((d) => d.minAge <= d.maxAge, {
    message: "Minimumleeftijd mag niet groter zijn dan de maximumleeftijd",
    path: ["maxAge"],
  })
  .refine((d) => d.allowSoloEnrollment || d.allowGroupEnrollment, {
    message: "Kies minstens één inschrijfwijze",
    path: ["allowGroupEnrollment"],
  })
  .refine((d) => d.acceptOnlinePayment || d.acceptManualPayment, {
    message: "Kies minstens één betaalmethode",
    path: ["acceptManualPayment"],
  });

type EditFormValues = z.infer<typeof editSchema>;

function EditSeriesForm({
  seriesId,
  defaultValues,
  onCancel,
  onSaved,
}: {
  seriesId: string;
  defaultValues: EditFormValues;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("lessonSeries");
  const queryClient = useQueryClient();
  const { data: tennisClubs } = useQuery({
    queryKey: ["tennisClubs"],
    queryFn: getTennisClubs,
  });
  const { data: mollie } = useQuery({
    queryKey: MOLLIE_CONNECTION_QUERY_KEY,
    queryFn: getMollieConnectionStatus,
  });
  const mollieConnected = mollie?.connected ?? false;

  const mutation = useMutation({
    mutationFn: (data: EditFormValues) =>
      updateLessonSeries(seriesId, {
        tennisClubId: data.tennisClubId,
        name: data.name,
        description: data.description,
        price: data.price,
        registrationDeadline: data.registrationDeadline || undefined,
        isActive: data.isActive,
        minAge: data.minAge,
        maxAge: data.maxAge,
        minimumAvailableSlots: data.minimumAvailableSlots,
        allowSoloEnrollment: data.allowSoloEnrollment,
        allowGroupEnrollment: data.allowGroupEnrollment,
        showEnrollmentCount: data.showEnrollmentCount,
        maxRegistrations: data.maxRegistrations,
        acceptOnlinePayment: data.acceptOnlinePayment,
        acceptManualPayment: data.acceptManualPayment,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries"] });
      onSaved();
    },
  });

  const {
    register,
    control,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<EditFormValues>({
    resolver: zodResolver(editSchema),
    defaultValues,
  });

  // Als de Mollie-koppeling niet (meer) actief is, kan online betalen nooit
  // aangevinkt staan — forceer dit zodra de status binnen is.
  useEffect(() => {
    if (mollie && !mollieConnected) {
      setValue("acceptOnlinePayment", false);
    }
  }, [mollie, mollieConnected, setValue]);

  return (
    <form
      onSubmit={handleSubmit((d) => mutation.mutate(d))}
      className="space-y-4 pt-4 border-t border-gray-100"
    >
      <div className="grid grid-cols-1 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Naam
          </label>
          <input {...register("name")} className={inputClass} />
          <FieldError message={errors.name?.message} />
        </div>
        <div>
          <span className="block text-xs font-medium text-gray-600 mb-1">
            {t("description")}
          </span>
          <Controller
            control={control}
            name="description"
            render={({ field }) => (
              <DescriptionEditor
                initialValue={field.value ?? ""}
                onChange={field.onChange}
                label={t("description")}
              />
            )}
          />
          <FieldError message={errors.description?.message} />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            Tennisclub
          </label>
          <Controller
            control={control}
            name="tennisClubId"
            render={({ field }) => (
              <Select onValueChange={field.onChange} value={field.value}>
                <SelectTrigger className="border border-gray-200 rounded-lg h-9 text-sm">
                  <SelectValue placeholder="Kies tennisclub" />
                </SelectTrigger>
                <SelectContent>
                  {tennisClubs?.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FieldError message={errors.tennisClubId?.message} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Prijs (€)
            </label>
            <input
              {...register("price", { valueAsNumber: true })}
              type="number"
              min={0}
              step={0.01}
              className={inputClass}
            />
            <FieldError message={errors.price?.message} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Inschrijfdeadline
            </label>
            <Controller
              control={control}
              name="registrationDeadline"
              render={({ field }) => (
                <DatePicker
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  placeholder="Optioneel"
                />
              )}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Min. leeftijd
            </label>
            <input
              {...register("minAge", { valueAsNumber: true })}
              type="number"
              min={0}
              max={120}
              className={inputClass}
            />
            <FieldError message={errors.minAge?.message} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Max. leeftijd
            </label>
            <input
              {...register("maxAge", { valueAsNumber: true })}
              type="number"
              min={0}
              max={120}
              className={inputClass}
            />
            <FieldError message={errors.maxAge?.message} />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-600 mb-1">
            {t("minimumAvailableSlots")}
          </label>
          <input
            {...register("minimumAvailableSlots", { valueAsNumber: true })}
            type="number"
            min={1}
            max={50}
            className={inputClass}
          />
          <p className="text-xs text-gray-400 mt-1">
            {t("minimumAvailableSlotsHint")}
          </p>
          <FieldError message={errors.minimumAvailableSlots?.message} />
        </div>
        <div className="flex items-center gap-2">
          <input
            {...register("isActive")}
            type="checkbox"
            id="isActive"
            className="w-4 h-4 accent-tennis-green"
          />
          <label htmlFor="isActive" className="text-sm text-gray-700">
            Actief
          </label>
        </div>

        {/* Inschrijfwijze */}
        <fieldset>
          <legend className="block text-xs font-medium text-gray-600 mb-1">
            Inschrijfwijze
          </legend>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              {...register("allowSoloEnrollment")}
              className="w-4 h-4 accent-tennis-green"
            />
            Solo inschrijven
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-700 mt-1">
            <input
              type="checkbox"
              {...register("allowGroupEnrollment")}
              className="w-4 h-4 accent-tennis-green"
            />
            In groep inschrijven
          </label>
          <FieldError message={errors.allowGroupEnrollment?.message} />
        </fieldset>

        {/* Aantal inschrijvingen op de publieke pagina */}
        <div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              {...register("showEnrollmentCount")}
              aria-describedby="showEnrollmentCountHint"
              className="w-4 h-4 accent-tennis-green"
            />
            {t("showEnrollmentCount")}
          </label>
          <p id="showEnrollmentCountHint" className="text-xs text-gray-400 mt-1">
            {t("showEnrollmentCountHint")}
          </p>
        </div>

        {/* Betaalmethodes */}
        <fieldset>
          <legend className="block text-xs font-medium text-gray-600 mb-1">
            Betaalmethodes
          </legend>
          <label
            className={`flex items-center gap-2 text-sm text-gray-700 ${!mollieConnected ? "opacity-50" : ""}`}
          >
            <input
              type="checkbox"
              disabled={!mollieConnected}
              {...register("acceptOnlinePayment")}
              className="w-4 h-4 accent-tennis-green"
            />
            Online betalen (Mollie)
          </label>
          {!mollieConnected && (
            <p className="text-xs text-gray-500 mt-1">
              Online betalen kan pas nadat je met Mollie verbonden bent.{" "}
              <Link href="/dashboard/settings" className="underline">
                Verbind Mollie in instellingen
              </Link>
            </p>
          )}
          <label className="flex items-center gap-2 text-sm text-gray-700 mt-2">
            <input
              type="checkbox"
              {...register("acceptManualPayment")}
              className="w-4 h-4 accent-tennis-green"
            />
            Overschrijving
          </label>
          <FieldError message={errors.acceptManualPayment?.message} />
        </fieldset>
      </div>

      {mutation.isError && (
        <p className="text-xs text-red-500">
          Er ging iets mis. Probeer opnieuw.
        </p>
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={mutation.isPending}
          className="flex items-center gap-1.5 px-4 py-2 bg-tennis-green text-white text-xs font-semibold rounded-lg hover:bg-tennis-green/90 transition-colors disabled:opacity-60"
        >
          {mutation.isPending ? "Opslaan..." : "Opslaan"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex items-center gap-1.5 px-4 py-2 bg-gray-100 text-gray-600 text-xs font-medium rounded-lg hover:bg-gray-200 transition-colors"
        >
          Annuleren
        </button>
      </div>
    </form>
  );
}

// ─── Lesson Week View (paginated calendar) ───────────────────────────────────

import {
  CalendarGrid,
  getSlotPosition,
  layoutDaySlots,
  parseTime,
  type CalendarSlot,
} from "@/components/calendar/calendar-grid";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";
import { slotFrameClass } from "@/components/slots/slot-assign-mode";
import { SLOT_ROW_HEIGHT_COMPACT, SlotCardContent } from "@/components/slots/slot-card";
import { SlotLegend } from "@/components/slots/slot-legend";
import { hasAgeLimits } from "@/lib/slot-age";
import { getTrainers, isAssignableTrainer } from "@/lib/api/trainers";
import type { TrainerDto } from "@/lib/api/trainers";

function toLocalISODate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface WeekInfo {
  index: number;
  startDate: string;
  endDate: string;
  days: string[];
}

function computeWeeks(startDate: string, endDate: string): WeekInfo[] {
  const start = new Date(startDate + "T00:00:00");
  const end = new Date(endDate + "T00:00:00");

  const dow = start.getDay();
  const daysBack = dow === 0 ? 6 : dow - 1;
  const firstMonday = new Date(start);
  firstMonday.setDate(firstMonday.getDate() - daysBack);

  const weeks: WeekInfo[] = [];
  const current = new Date(firstMonday);
  let index = 0;

  while (current <= end) {
    const sunday = new Date(current);
    sunday.setDate(sunday.getDate() + 6);

    weeks.push({
      index,
      startDate: toLocalISODate(current),
      endDate: toLocalISODate(sunday),
      days: Array.from({ length: 7 }, (_, i) => {
        const d = new Date(current);
        d.setDate(d.getDate() + i);
        return toLocalISODate(d);
      }),
    });

    current.setDate(current.getDate() + 7);
    index++;
  }

  return weeks;
}

function dayOfWeekFromDate(dateStr: string, weekDays: string[]): number {
  const idx = weekDays.indexOf(dateStr);
  return idx >= 0 ? idx : new Date(dateStr + "T00:00:00").getDay();
}

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { updateLesson } from "@/lib/api/lessonSeries";
import { SlotAgeFields, slotAgeErrorKey, type SlotAgeValue } from "@/components/forms/slot-age-fields";
import { rescheduleLesson } from "@/lib/api/lessons";
import type { UpdateLessonRequest, WeeklyTemplateEntryDto } from "@/lib/api/lessonSeries";

function EditLessonDialog({
  lesson,
  seriesId,
  weekSlot,
  seriesAgeRange,
  trainers,
  isAdmin,
  onClose,
  onSaved,
}: {
  lesson: LessonDto;
  seriesId: string;
  /** Het weekslot waar de les uit komt: daar staat de leeftijd. */
  weekSlot: WeeklyTemplateEntryDto | undefined;
  seriesAgeRange: { minAge: number; maxAge: number } | undefined;
  trainers: TrainerDto[];
  /** Admin mag alles; een trainer past enkel zijn eigen les aan (geen trainerwissel, geen weekslot, geen verwijderen). */
  isAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const tAge = useTranslations("slotAge");
  const [date, setDate] = useState(lesson.date);
  const [trainerId, setTrainerId] = useState(lesson.trainerId ?? "");
  const [courtName, setCourtName] = useState(lesson.courtName ?? "");
  const [startTime, setStartTime] = useState(lesson.startTime);
  const [endTime, setEndTime] = useState(lesson.endTime);
  const [maxStudents, setMaxStudents] = useState(lesson.maxStudents);
  const [notes, setNotes] = useState(lesson.notes ?? "");
  // De leeftijd hoort bij het weekslot, niet bij één les. Enkel admins passen die aan, en enkel voor een les uit een weekslot.
  const [age, setAge] = useState<SlotAgeValue>({ minAge: weekSlot?.minAge ?? null, maxAge: weekSlot?.maxAge ?? null });
  const ageChanged = age.minAge !== (weekSlot?.minAge ?? null) || age.maxAge !== (weekSlot?.maxAge ?? null);
  const ageError = slotAgeErrorKey(age, seriesAgeRange);
  // Komt de les uit een weekslot, dan vraagt "Opslaan" eerst of de wijziging voor het
  // hele weekslot geldt of enkel deze les. Datum blijft altijd per les.
  const belongsToWeekSlot = Boolean(lesson.weeklyTemplateEntryId);
  const [confirmScopeOpen, setConfirmScopeOpen] = useState(false);
  const [confirmDeleteScopeOpen, setConfirmDeleteScopeOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const [activeAction, setActiveAction] = useState<"cancel" | "delete" | "reschedule" | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [rescheduleDate, setRescheduleDate] = useState(lesson.date);
  const [rescheduleStart, setRescheduleStart] = useState(lesson.startTime);
  const [rescheduleEnd, setRescheduleEnd] = useState(lesson.endTime);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [rescheduling, setRescheduling] = useState(false);

  async function doSave(applyTo: "lesson" | "slot" | undefined) {
    setSaving(true);
    try {
      const request: UpdateLessonRequest = {
        date,
        // Een trainer kan de toewijzing niet wijzigen; de server negeert/weigert een andere waarde.
        trainerId: isAdmin ? trainerId || null : (lesson.trainerId ?? null),
        courtName,
        startTime,
        endTime,
        maxStudents,
        notes,
        applyTo,
        // Een andere leeftijd geldt voor het hele weekslot (zie handleSave).
        ...(ageChanged ? { slotAge: age } : {}),
      };

      await updateLesson(seriesId, lesson.id, request);
      toast.success("Lesmoment opgeslagen");
      onSaved();
    } catch {
      // Error toast is already shown by axios interceptor
    } finally {
      setSaving(false);
    }
  }

  function handleSave() {
    // Een trainer wijzigt enkel deze les (het hele weekslot aanpassen is voorbehouden aan admins).
    if (!isAdmin) {
      void doSave("lesson");
      return;
    }
    // Een andere leeftijd geldt voor het hele weekslot: dan gelden alle wijzigingen in dit venster voor het slot.
    if (ageChanged) {
      void doSave("slot");
      return;
    }
    // Komt de les uit een weekslot, vraag eerst de reikwijdte; anders meteen opslaan.
    if (belongsToWeekSlot) {
      setConfirmScopeOpen(true);
      return;
    }
    void doSave(undefined);
  }

  async function doDelete(wholeSlot: boolean) {
    setDeleting(true);
    try {
      const { deleteLesson } = await import("@/lib/api/lessonSeries");
      await deleteLesson(seriesId, lesson.id, wholeSlot);
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
      onClose();
    } finally {
      setDeleting(false);
    }
  }

  async function handleCancel() {
    setCancelling(true);
    try {
      await updateLesson(seriesId, lesson.id, {
        isCancelled: true,
        cancellationReason: cancellationReason.trim() || undefined,
      });
      toast.success("Lesmoment geannuleerd");
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
      onSaved();
    } catch {
      // Error toast shown by axios interceptor
    } finally {
      setCancelling(false);
    }
  }

  async function handleReschedule() {
    setRescheduling(true);
    try {
      const result = await rescheduleLesson(lesson.id, {
        newDate: rescheduleDate,
        newStartTime: rescheduleStart,
        newEndTime: rescheduleEnd,
        reason: rescheduleReason.trim() || undefined,
      });
      toast.success(
        `Lesmoment verplaatst — ${result.notifiedCount} student(en) genotifieerd`,
      );
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
      onSaved();
    } catch {
      // Error toast shown by axios interceptor
    } finally {
      setRescheduling(false);
    }
  }

  async function handleUndoCancel() {
    setCancelling(true);
    try {
      await updateLesson(seriesId, lesson.id, { isCancelled: false });
      toast.success("Annulatie ongedaan gemaakt");
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
      onSaved();
    } catch {
      // Error toast shown by axios interceptor
    } finally {
      setCancelling(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Lesmoment bewerken</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Datum
            </label>
            <DatePicker value={date} onChange={setDate} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Starttijd
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className={inputClass + " appearance-none min-w-0"}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Eindtijd
              </label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className={inputClass + " appearance-none min-w-0"}
              />
            </div>
          </div>

          {isAdmin && (
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Trainer
            </label>
            <NativeSelect
              value={trainerId}
              onChange={(e) => setTrainerId(e.target.value)}
              className="w-full"
            >
              <option value="">Geen trainer</option>
              {trainers
                .filter((t) => isAssignableTrainer(t) || t.id === trainerId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.firstName} {t.lastName}
                  </option>
                ))}
            </NativeSelect>
          </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Baan
            </label>
            <input
              type="text"
              value={courtName}
              onChange={(e) => setCourtName(e.target.value)}
              placeholder="Baan 1"
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Max. leerlingen
            </label>
            <input
              type="number"
              min={1}
              value={maxStudents}
              onChange={(e) => setMaxStudents(parseInt(e.target.value) || 1)}
              className={inputClass}
            />
          </div>

          {isAdmin && belongsToWeekSlot && weekSlot && (
            <div>
              <p className="mb-1 text-xs font-medium text-gray-600">{tAge("weekSlotTitle")}</p>
              <SlotAgeFields value={age} onChange={setAge} series={seriesAgeRange} idPrefix="lesson-slot-age" />
              {ageChanged && !ageError && (
                <p role="status" className="mt-1 text-xs text-amber-700">
                  {tAge("weekSlotNote")}
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              Notities
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className={inputClass + " resize-none"}
            />
          </div>
        </div>

        {/* Geannuleerd banner */}
        {lesson.isCancelled && (
          <div className="flex items-center gap-2 px-3 py-2 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-700">
            <AlertTriangle size={12} className="shrink-0" />
            <span className="flex-1">
              Geannuleerd{lesson.cancellationReason && ` — ${lesson.cancellationReason}`}
            </span>
            <button
              type="button"
              onClick={handleUndoCancel}
              disabled={cancelling}
              className="font-medium underline underline-offset-2 hover:no-underline disabled:opacity-60"
            >
              Ongedaan maken
            </button>
          </div>
        )}

        {/* Actie bevestiging inline */}
        {activeAction === "cancel" && (
          <div className="border border-orange-200 rounded-lg p-3 space-y-2 bg-orange-50/50">
            <p className="text-xs font-medium text-orange-800">Les annuleren</p>
            <textarea
              value={cancellationReason}
              onChange={(e) => setCancellationReason(e.target.value)}
              placeholder="Reden (optioneel) — wordt meegezonden in de mail aan studenten"
              rows={2}
              className={inputClass + " resize-none text-xs"}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling}
                className="px-3 py-1.5 bg-orange-600 text-white text-xs font-semibold rounded-lg hover:bg-orange-700 disabled:opacity-60"
              >
                {cancelling ? "Bezig..." : "Annuleer les"}
              </button>
              <button
                type="button"
                onClick={() => { setActiveAction(null); setCancellationReason(""); }}
                className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-700"
              >
                Terug
              </button>
            </div>
          </div>
        )}

        {activeAction === "reschedule" && (
          <div className="border border-tennis-green/30 rounded-lg p-3 space-y-2 bg-tennis-green/5">
            <p className="text-xs font-medium text-tennis-green">Lesmoment verplaatsen</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">
                  Nieuwe datum
                </label>
                <DatePicker value={rescheduleDate} onChange={setRescheduleDate} />
              </div>
              <div className="grid grid-cols-2 gap-1">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">
                    Start
                  </label>
                  <input
                    type="time"
                    value={rescheduleStart}
                    onChange={(e) => setRescheduleStart(e.target.value)}
                    className={inputClass + " appearance-none min-w-0"}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">
                    Eind
                  </label>
                  <input
                    type="time"
                    value={rescheduleEnd}
                    onChange={(e) => setRescheduleEnd(e.target.value)}
                    className={inputClass + " appearance-none min-w-0"}
                  />
                </div>
              </div>
            </div>
            <textarea
              value={rescheduleReason}
              onChange={(e) => setRescheduleReason(e.target.value)}
              placeholder="Reden (optioneel) — wordt meegezonden in de mail aan studenten"
              rows={2}
              className={inputClass + " resize-none text-xs"}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleReschedule}
                disabled={rescheduling}
                className="px-3 py-1.5 bg-tennis-green text-white text-xs font-semibold rounded-lg hover:bg-tennis-green/90 disabled:opacity-60"
              >
                {rescheduling ? "Bezig..." : "Verplaats les"}
              </button>
              <button
                type="button"
                onClick={() => { setActiveAction(null); setRescheduleReason(""); }}
                className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-700"
              >
                Terug
              </button>
            </div>
          </div>
        )}

        {activeAction === "delete" && (
          <div className="border border-red-200 rounded-lg p-3 bg-red-50/50">
            <p className="text-xs font-medium text-red-800 mb-2">Lesmoment permanent verwijderen?</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => doDelete(false)}
                disabled={deleting}
                className="px-3 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700 disabled:opacity-60"
              >
                {deleting ? "Bezig..." : "Verwijder"}
              </button>
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-700"
              >
                Terug
              </button>
            </div>
          </div>
        )}

        {/* Footer: opslaan + ⋮ menu */}
        {!activeAction && (
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || ageError !== null}
              className="flex-1 px-4 py-2 bg-tennis-green text-white text-sm font-semibold rounded-lg hover:bg-tennis-green/90 disabled:opacity-60"
            >
              {saving ? "Opslaan..." : "Opslaan"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-gray-200 text-sm font-medium text-gray-600 rounded-lg hover:bg-gray-50"
            >
              Sluiten
            </button>

            {/* ⋮ acties menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowActionsMenu((v) => !v)}
                className="w-9 h-9 flex items-center justify-center border border-gray-200 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors"
              >
                <MoreVertical size={15} />
              </button>
              {showActionsMenu && (
                <div className="absolute bottom-full right-0 mb-1 bg-white border border-gray-100 rounded-lg shadow-lg z-50 min-w-44 py-1 text-sm">
                  {!lesson.isCancelled && (
                    <>
                      <button
                        type="button"
                        onClick={() => { setShowActionsMenu(false); setActiveAction("reschedule"); }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-tennis-green hover:bg-tennis-green/5 text-left"
                      >
                        <CalendarDays size={13} />
                        Verplaatsen
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowActionsMenu(false); setActiveAction("cancel"); }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-orange-600 hover:bg-orange-50 text-left"
                      >
                        <AlertTriangle size={13} />
                        Les annuleren
                      </button>
                    </>
                  )}
                  {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionsMenu(false);
                      // Weekslot-les: vraag de reikwijdte; losse les: inline bevestiging.
                      if (belongsToWeekSlot) {
                        setConfirmDeleteScopeOpen(true);
                      } else {
                        setActiveAction("delete");
                      }
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-red-600 hover:bg-red-50 text-left"
                  >
                    <Trash2 size={13} />
                    Verwijderen
                  </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Reikwijdte-bevestiging: enkel als de les uit een weekslot komt */}
        <AlertDialog open={confirmScopeOpen} onOpenChange={setConfirmScopeOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Wil je dit toepassen voor elk van deze weekslots?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Tijd, trainer, baan en capaciteit gelden dan voor alle lessen van dit
                weekslot én de planning. De datum blijft altijd enkel voor deze les.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <button
                type="button"
                onClick={() => {
                  setConfirmScopeOpen(false);
                  void doSave("lesson");
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
              >
                Enkel dit weekslot
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmScopeOpen(false);
                  void doSave("slot");
                }}
                className="rounded-lg bg-tennis-green px-4 py-2 text-sm font-semibold text-white hover:bg-tennis-green/90"
              >
                Ja
              </button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Reikwijdte-bevestiging bij verwijderen (enkel weekslot-lessen) */}
        <AlertDialog open={confirmDeleteScopeOpen} onOpenChange={setConfirmDeleteScopeOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Wil je dit verwijderen voor elk van deze weekslots?
              </AlertDialogTitle>
              <AlertDialogDescription>
                &ldquo;Ja&rdquo; verwijdert het hele weekslot: alle lessen ervan én de
                planning-plaatsing verdwijnen. De inschrijvingen zelf blijven bestaan.
                Kies &ldquo;Enkel dit weekslot&rdquo; om alleen deze les te verwijderen.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setConfirmDeleteScopeOpen(false);
                  void doDelete(false);
                }}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-60"
              >
                Enkel dit weekslot
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setConfirmDeleteScopeOpen(false);
                  void doDelete(true);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                Ja
              </button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

      </DialogContent>
    </Dialog>
  );
}

function LessonWeekView({
  lessons,
  weeklyTemplate,
  seriesAgeRange,
  startDate,
  endDate,
  trainers,
  seriesId,
  isAdmin,
  userId,
}: {
  lessons: LessonDto[];
  /** De leeftijdsgrens van de reeks: een weekslot kan niet ruimer zijn. */
  seriesAgeRange: { minAge: number; maxAge: number } | undefined;
  /** De weekslots van de reeks: daaruit komen de leeftijdsgrenzen van een les. */
  weeklyTemplate: WeeklyTemplateEntryDto[];
  startDate: string;
  endDate: string;
  trainers: TrainerDto[];
  seriesId: string;
  isAdmin: boolean;
  /** Id van de ingelogde gebruiker; een trainer kan enkel zijn eigen lessen openen om aan te passen. */
  userId: string | null;
}) {
  const { frameClass } = useAgeGroups();
  const weeks = computeWeeks(startDate, endDate);
  const initialWeekIndex = (() => {
    if (lessons.length === 0) return 0;
    const firstLessonDate = lessons
      .map((l) => l.date)
      .sort()[0];
    const idx = weeks.findIndex(
      (w) => firstLessonDate >= w.startDate && firstLessonDate <= w.endDate,
    );
    return idx === -1 ? 0 : idx;
  })();
  const [weekIndex, setWeekIndex] = useState(initialWeekIndex);
  const [editingLesson, setEditingLesson] = useState<LessonDto | null>(null);
  const queryClient = useQueryClient();
  const currentWeek = weeks[weekIndex];
  const canEditLesson = (l: LessonDto) =>
    isAdmin || (userId !== null && l.trainerId === userId);
  const openLesson = (l: LessonDto) => {
    if (canEditLesson(l)) setEditingLesson(l);
  };

  if (!currentWeek) return null;

  // Build trainer name lookup
  const trainerMap = new Map(
    trainers.map((t) => [t.id, `${t.firstName} ${t.lastName}`]),
  );

  // Een les erft de leeftijdsgrenzen van het weekslot waaruit ze komt; losse lessen hebben er geen.
  const slotLimitsByEntry = new Map(weeklyTemplate.map((e) => [e.id, { minAge: e.minAge, maxAge: e.maxAge }]));
  const lessonSlot = (l: LessonDto) => ({
    startTime: l.startTime,
    endTime: l.endTime,
    courtName: l.courtName || null,
    trainerName: l.trainerId ? (trainerMap.get(l.trainerId) ?? null) : null,
    maxCapacity: l.maxStudents,
    ...(l.weeklyTemplateEntryId ? slotLimitsByEntry.get(l.weeklyTemplateEntryId) : undefined),
  });
  const lessonById = new Map(lessons.map((l) => [l.id, l]));

  // Convert lessons for the current week into CalendarSlots
  const weekSlots: CalendarSlot[] = lessons
    .filter(
      (l) => l.date >= currentWeek.startDate && l.date <= currentWeek.endDate,
    )
    .map((l) => ({
      id: l.id,
      dayOfWeek: dayOfWeekFromDate(l.date, currentWeek.days),
      startTime: l.startTime,
      endTime: l.endTime,
      trainerId: l.trainerId ?? null,
      trainerName: l.trainerId ? (trainerMap.get(l.trainerId) ?? null) : null,
      courtName: l.courtName,
      maxStudents: l.maxStudents,
      isCancelled: l.isCancelled,
    }));

  const dayDates = currentWeek.days.map(formatDateShort);

  // Compute dynamic hour range from all lessons
  let calStartHour: number | undefined;
  let calEndHour: number | undefined;
  if (lessons.length > 0) {
    let minMin = Infinity;
    let maxMin = -Infinity;
    for (const l of lessons) {
      const start = parseTime(l.startTime);
      const end = parseTime(l.endTime);
      if (start < minMin) minMin = start;
      if (end > maxMin) maxMin = end;
    }
    calStartHour = Math.max(0, Math.floor(minMin / 60) - 1) + 0.5;
    calEndHour = Math.min(24, Math.ceil(maxMin / 60) + 1);
  }

  // Mobiele agenda: lessen van de huidige week gegroepeerd per dag (chronologisch).
  const agendaDays = currentWeek.days
    .map((date) => ({
      date,
      heading: new Date(`${date}T00:00:00`)
        .toLocaleDateString("nl-BE", {
          weekday: "long",
          day: "numeric",
          month: "short",
        })
        .replace(/\./g, ""),
      dayLessons: lessons
        .filter((l) => l.date === date)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    }))
    .filter((d) => d.dayLessons.length > 0);

  return (
    <div>
      {/* Header with pagination */}
      <div className="flex items-start justify-between mb-4 gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-gray-800">Lesmomenten</h2>
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-tennis-green/10 text-tennis-green text-xs font-bold">
              {lessons.length}
            </span>
          </div>
          {/* Datumbereik onder de titel — enkel op gsm */}
          <span className="sm:hidden block text-xs text-gray-400 whitespace-nowrap mt-1">
            {formatDateShort(currentWeek.startDate)} –{" "}
            {formatDateShort(currentWeek.endDate)}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-gray-500 whitespace-nowrap">
            <span className="sm:hidden">
              {weekIndex + 1}/{weeks.length}
            </span>
            <span className="hidden sm:inline">
              Week {weekIndex + 1} van {weeks.length}
            </span>
          </span>
          {/* Datumbereik naast Week x van x — enkel op desktop */}
          <span className="hidden sm:inline text-xs text-gray-400 whitespace-nowrap">
            {formatDateShort(currentWeek.startDate)} –{" "}
            {formatDateShort(currentWeek.endDate)}
          </span>
          <div className="flex items-center gap-1 ml-1">
            <button
              type="button"
              onClick={() => setWeekIndex((i) => Math.max(0, i - 1))}
              disabled={weekIndex === 0}
              className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={() =>
                setWeekIndex((i) => Math.min(weeks.length - 1, i + 1))
              }
              disabled={weekIndex === weeks.length - 1}
              className="w-7 h-7 flex items-center justify-center rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Mobiel: agenda-lijst per dag (native, verticaal scrollen) */}
      <div className="sm:hidden">
        {agendaDays.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400">
            Geen lesmomenten deze week.
          </p>
        ) : (
          <div className="space-y-4">
            {agendaDays.map((d) => (
              <div key={d.date}>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                  {d.heading}
                </p>
                <div className="space-y-2">
                  {d.dayLessons.map((l) => {
                    const slot = lessonSlot(l);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => openLesson(l)}
                        className={`block w-full overflow-hidden rounded-xl border text-left transition-shadow ${slotFrameClass(
                          null,
                          frameClass(slot),
                          canEditLesson(l),
                        )} ${l.isCancelled ? "opacity-60" : ""}`}
                      >
                        <SlotCardContent slot={slot} isCancelled={l.isCancelled} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Desktop: kalender-grid — klik een slot om te bewerken */}
      <div className="hidden sm:block">
        <CalendarGrid
          slots={[]}
          readOnly
          dayDates={dayDates}
          startHour={calStartHour}
          endHour={calEndHour}
          rowHeight={SLOT_ROW_HEIGHT_COMPACT}
          renderDayOverlay={(dayIndex) => {
            const daySlots = weekSlots.filter((s) => s.dayOfWeek === dayIndex);
            const layout = layoutDaySlots(daySlots);

            return daySlots.map((calendarSlot) => {
              const lesson = lessonById.get(calendarSlot.id);
              if (!lesson) return null;
              const slot = lessonSlot(lesson);
              const pos = getSlotPosition(calendarSlot, calStartHour, SLOT_ROW_HEIGHT_COMPACT);
              const col = layout.get(calendarSlot.id) ?? { colIndex: 0, totalCols: 1 };

              return (
                <div
                  key={lesson.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openLesson(lesson)}
                  className={`absolute z-10 overflow-hidden rounded-lg border shadow-sm transition-shadow ${slotFrameClass(
                    null,
                    frameClass(slot),
                    canEditLesson(lesson),
                  )} ${lesson.isCancelled ? "opacity-60" : ""}`}
                  style={{
                    top: pos.top,
                    height: pos.height,
                    left: `calc(${(col.colIndex * 100) / col.totalCols}% + 1px)`,
                    width: `calc(${100 / col.totalCols}% - 2px)`,
                  }}
                >
                  <SlotCardContent slot={slot} isCancelled={lesson.isCancelled} isNarrow={col.totalCols > 1} />
                </div>
              );
            });
          }}
        />
      </div>

      {/* Add week-slot dialog */}
      {/* Edit lesson dialog */}
      {editingLesson && (
        <EditLessonDialog
          lesson={editingLesson}
          seriesId={seriesId}
          weekSlot={weeklyTemplate.find((w) => w.id === editingLesson.weeklyTemplateEntryId)}
          seriesAgeRange={seriesAgeRange}
          trainers={trainers}
          isAdmin={isAdmin}
          onClose={() => setEditingLesson(null)}
          onSaved={() => {
            setEditingLesson(null);
            queryClient.invalidateQueries({
              queryKey: ["lessonSeries", seriesId],
            });
          }}
        />
      )}

      {/* Legende: de kleur van een tegel is de leeftijdsgroep van het weekslot */}
      {weeklyTemplate.some(hasAgeLimits) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-gray-500">
          <SlotLegend slots={weeklyTemplate} showStatus={false} />
        </div>
      )}
    </div>
  );
}

// ─── Form Builder Section ─────────────────────────────────────────────────────

const FIELD_TYPES = [
  { value: 1, label: "Vrije tekst" },
  { value: 2, label: "Meerkeuze" },
  { value: 3, label: "Ja/Nee" },
];

interface DraftField extends SaveFormFieldRequest {
  _key: string;
}

function FormBuilderSection({ seriesId }: { seriesId: string }) {
  const t = useTranslations("formBuilder");
  const queryClient = useQueryClient();
  const [fields, setFields] = useState<DraftField[]>([]);
  const [loaded, setLoaded] = useState(false);

  const { data: existingForm } = useQuery({
    queryKey: ["enrollmentForm", seriesId],
    queryFn: () => getEnrollmentForm(seriesId),
  });

  // Initialise draft fields from loaded form (eenmalig, tijdens render i.p.v. in een effect:
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes)
  if (!loaded && existingForm !== undefined) {
    setLoaded(true);
    if (existingForm) {
      setFields(
        existingForm.fields.map((f) => ({
          _key: f.id,
          id: f.id,
          label: f.label,
          type: f.type,
          isRequired: f.isRequired,
          scope: f.scope,
          order: f.order,
          options: f.options ?? undefined,
        })),
      );
    }
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload: SaveFormFieldRequest[] = fields.map((f, i) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        isRequired: f.isRequired,
        scope: f.scope,
        order: i,
        options: f.type === 2 ? f.options : undefined,
      }));
      return saveEnrollmentForm(seriesId, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["enrollmentForm", seriesId] });
    },
  });

  function addField(scope: number) {
    setFields((prev) => [
      ...prev,
      {
        _key: Math.random().toString(36).slice(2),
        label: "",
        type: 1,
        isRequired: false,
        scope,
        order: prev.length,
      },
    ]);
  }

  function updateField(key: string, updates: Partial<DraftField>) {
    setFields((prev) =>
      prev.map((f) => (f._key === key ? { ...f, ...updates } : f)),
    );
  }

  function removeField(key: string) {
    setFields((prev) => prev.filter((f) => f._key !== key));
  }

  // Verplaatst een vraag binnen haar eigen lijst (per speler of algemeen): ze wisselt met de
  // dichtstbijzijnde vraag van hetzelfde bereik.
  function moveField(key: string, direction: -1 | 1) {
    setFields((prev) => {
      const idx = prev.findIndex((f) => f._key === key);
      if (idx < 0) return prev;
      let newIdx = idx + direction;
      while (newIdx >= 0 && newIdx < prev.length && prev[newIdx].scope !== prev[idx].scope) {
        newIdx += direction;
      }
      if (newIdx < 0 || newIdx >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
      return next;
    });
  }

  function addOption(key: string) {
    setFields((prev) =>
      prev.map((f) =>
        f._key === key ? { ...f, options: [...(f.options ?? []), ""] } : f,
      ),
    );
  }

  function updateOption(key: string, optIdx: number, value: string) {
    setFields((prev) =>
      prev.map((f) => {
        if (f._key !== key) return f;
        const opts = [...(f.options ?? [])];
        opts[optIdx] = value;
        return { ...f, options: opts };
      }),
    );
  }

  function removeOption(key: string, optIdx: number) {
    setFields((prev) =>
      prev.map((f) => {
        if (f._key !== key) return f;
        const opts = (f.options ?? []).filter((_, i) => i !== optIdx);
        return { ...f, options: opts };
      }),
    );
  }

  const perParticipantFields = fields.filter((f) => f.scope !== 1);
  const generalFields = fields.filter((f) => f.scope === 1);

  function renderFieldRow(field: DraftField, idx: number, listLength: number) {
    const isGeneral = field.scope === 1;
    const iconBtn =
      "w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-30 transition-colors";
    return (
      <div
        key={field._key}
        className="border border-gray-100 rounded-xl bg-[#FAFAF8]"
      >
        {/* De vraag als titel, met de acties ernaast */}
        <div className="flex items-center gap-1 pl-3 pr-2 pt-2.5">
          <input
            type="text"
            aria-label={t("questionLabel")}
            placeholder={t("questionPlaceholder")}
            value={field.label}
            onChange={(e) => updateField(field._key, { label: e.target.value })}
            className="flex-1 min-w-0 px-2 py-1.5 text-[15px] font-semibold text-gray-800 bg-transparent border border-transparent rounded-lg hover:border-gray-200 focus:outline-none focus:border-tennis-green focus:bg-white"
          />
          <button
            type="button"
            aria-label={t("moveUp")}
            onClick={() => moveField(field._key, -1)}
            disabled={idx === 0}
            className={iconBtn}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            aria-label={t("moveDown")}
            onClick={() => moveField(field._key, 1)}
            disabled={idx === listLength - 1}
            className={iconBtn}
          >
            <ChevronDown size={14} />
          </button>
          <button
            type="button"
            aria-label={t("remove")}
            onClick={() => removeField(field._key)}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>

        {/* Elke instelling met een eigen label: type, verplicht, voor wie */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-3 pt-1 pb-3">
          <label className="flex items-center gap-2 text-xs text-gray-500">
            {t("fieldType")}
            <div className="w-36">
              <NativeSelect
                value={field.type}
                onChange={(e) =>
                  updateField(field._key, {
                    type: parseInt(e.target.value),
                    options: undefined,
                  })
                }
              >
                {FIELD_TYPES.map((ft) => (
                  <option key={ft.value} value={ft.value}>
                    {ft.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </label>

          <label className="relative flex items-center gap-2 text-xs text-gray-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={field.isRequired}
              onChange={(e) =>
                updateField(field._key, { isRequired: e.target.checked })
              }
              className="peer sr-only"
            />
            <span className="relative w-8 h-[18px] rounded-full bg-gray-200 transition-colors peer-checked:bg-tennis-green peer-focus-visible:ring-2 peer-focus-visible:ring-tennis-green peer-focus-visible:ring-offset-2 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-3.5 after:h-3.5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-3.5" />
            {t("field_required")}
          </label>

          <div className="flex items-center gap-2 text-xs text-gray-500">
            {t("forWho")}
            <div
              role="group"
              aria-label={t("forWho")}
              className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white"
            >
              {[
                { scope: 0, label: t("perParticipantShort") },
                { scope: 1, label: t("generalShort") },
              ].map((option) => (
                <button
                  key={option.scope}
                  type="button"
                  aria-pressed={isGeneral === (option.scope === 1)}
                  onClick={() => updateField(field._key, { scope: option.scope })}
                  className={
                    "px-2.5 py-1.5 text-[12.5px] border-r border-gray-200 last:border-r-0 transition-colors " +
                    (isGeneral === (option.scope === 1)
                      ? "bg-tennis-green/10 text-tennis-green font-semibold"
                      : "text-gray-600 hover:bg-gray-50")
                  }
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {existingForm?.fields.some(
          (f) => f.id === field.id && f.scope !== field.scope,
        ) && (
          <p className="mx-3 mb-3 text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
            {t("scopeChangedHint")}
          </p>
        )}

        {/* Options for MultipleChoice */}
        {field.type === 2 && (
          <div className="space-y-2 mx-3 mb-3 pt-3 border-t border-gray-100">
            {(field.options ?? []).map((opt, optIdx) => (
              <div key={optIdx} className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder={`Optie ${optIdx + 1}`}
                  value={opt}
                  onChange={(e) =>
                    updateOption(field._key, optIdx, e.target.value)
                  }
                  className={inputCls + " flex-1"}
                />
                <button
                  type="button"
                  aria-label={t("remove")}
                  onClick={() => removeOption(field._key, optIdx)}
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => addOption(field._key)}
              className="flex items-center gap-1 text-xs text-tennis-green hover:underline"
            >
              <Plus size={11} />
              {t("add_option")}
            </button>
          </div>
        )}
      </div>
    );
  }

  const inputCls =
    "w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:border-tennis-green bg-white";

  return (
    <div className="bg-white rounded-xl shadow-sm shadow-gray-100 overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-2.5">
        <div className="w-6 h-6 rounded-md bg-tennis-green/10 flex items-center justify-center">
          <ClipboardList size={13} className="text-tennis-green" />
        </div>
        <h2 className="text-sm font-semibold text-gray-800">
          Inschrijfformulier
        </h2>
      </div>

      <div className="p-5 space-y-4">
        <FormPrivacyWarning />

        {/* Predefined fields badge list */}
        <div>
          <p className="text-xs text-gray-400 mb-2">
            Vaste velden (altijd zichtbaar)
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              "Voornaam",
              "Achternaam",
              "E-mailadres",
              "Inschrijvingstype",
              "Beschikbaarheid",
            ].map((f) => (
              <span
                key={f}
                className="inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-tennis-green/10 text-tennis-green font-medium"
              >
                {f}
              </span>
            ))}
          </div>
        </div>

        {/* Custom fields */}
        {fields.length === 0 && (
          <p className="text-xs text-gray-400 py-2">
            {t("no_fields")}
          </p>
        )}

        <div className="max-w-3xl space-y-6">
        <div className="space-y-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t("perParticipantTitle")}
            </h3>
            <p className="text-xs text-gray-400">{t("perParticipantHint")}</p>
          </div>
          <div className="space-y-3">
            {perParticipantFields.map((field, idx) =>
              renderFieldRow(field, idx, perParticipantFields.length),
            )}
          </div>
          <button
            type="button"
            onClick={() => addField(0)}
            className="flex w-full items-center justify-center gap-1.5 px-3 py-2 border border-dashed border-gray-200 text-xs font-medium text-tennis-green rounded-lg hover:border-tennis-green transition-colors"
          >
            <Plus size={12} />
            {t("addPerParticipant")}
          </button>
        </div>

        <div className="space-y-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {t("generalTitle")}
            </h3>
            <p className="text-xs text-gray-400">{t("generalHint")}</p>
          </div>
          <div className="space-y-3">
            {generalFields.map((field, idx) =>
              renderFieldRow(field, idx, generalFields.length),
            )}
          </div>
          <button
            type="button"
            onClick={() => addField(1)}
            className="flex w-full items-center justify-center gap-1.5 px-3 py-2 border border-dashed border-gray-200 text-xs font-medium text-tennis-green rounded-lg hover:border-tennis-green transition-colors"
          >
            <Plus size={12} />
            {t("addGeneral")}
          </button>
        </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending}
            className="flex items-center gap-1.5 px-4 py-2 bg-tennis-green text-white text-xs font-semibold rounded-lg hover:bg-tennis-green/90 transition-colors disabled:opacity-60"
          >
            {saveMutation.isPending
              ? "Opslaan..."
              : saveMutation.isSuccess
                ? "Opgeslagen ✓"
                : "Formulier opslaan"}
          </button>
        </div>

        {saveMutation.isError && (
          <p className="text-xs text-red-500">
            Opslaan mislukt. Probeer opnieuw.
          </p>
        )}
      </div>
    </div>
  );
}


// ─── Page Skeleton ────────────────────────────────────────────────────────────

function PageSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="bg-white rounded-xl p-6">
        <div className="h-6 bg-gray-200 rounded w-1/3 mb-3" />
        <div className="h-4 bg-gray-100 rounded w-1/4 mb-2" />
        <div className="flex gap-2 mt-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-6 bg-gray-100 rounded-full w-20" />
          ))}
        </div>
      </div>
      <div className="bg-white rounded-xl p-6 space-y-3">
        <div className="h-5 bg-gray-200 rounded w-1/4" />
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-12 bg-gray-100 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function LessonSeriesDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const t = useTranslations("lessonSeries");
  const [editing, setEditing] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);

  // Auth staat enkel in localStorage: pas na hydration bekend (null tot dan).
  const role = useClientValue(() => getAuthUser()?.role ?? "");
  const userId = useClientValue(() => getAuthUser()?.userId ?? "");
  const headClubIds = useClientValue(() => (getAuthUser()?.headTrainerClubIds ?? []).join(","));
  const isAdmin = role === "Admin";

  const {
    data: series,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["lessonSeries", id],
    queryFn: () => getLessonSeriesById(id),
  });

  // De trainerlijst is admin-only (403 voor trainers): enkel nodig voor namen/trainerkeuze bij beheer.
  const { data: trainers = [] } = useQuery({
    queryKey: ["trainers"],
    queryFn: getTrainers,
    enabled: isAdmin,
  });

  const deleteSeriesMutation = useMutation({
    mutationFn: () => deleteLessonSeries(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lessonSeries"] });
      router.push("/dashboard/lessons");
    },
  });

  const exportMutation = useMutation({
    mutationFn: () => exportSeriePlanning(id),
    onSuccess: (blob) => {
      downloadBlob(blob, `${series?.name ?? "lessenreeks"}-planning.xlsx`);
      toast.success("Planning geëxporteerd");
    },
    onError: () => {
      toast.error("Kon de planning niet exporteren");
    },
  });

  // Planning en inschrijvingen: admin, of hoofdtrainer van de club van déze reeks (alleen-lezen).
  const isHeadTrainerOfSeries =
    !!series && (headClubIds ?? "").split(",").includes(series.tennisClubId);
  const canViewPlanning = isAdmin || isHeadTrainerOfSeries;

  return (
    <>
      {/* Back */}
      <Link
        href="/dashboard/lessons"
        className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-600 transition-colors mb-6"
      >
        <ChevronLeft size={15} />
        Terug naar lessen
      </Link>

      {isLoading && <PageSkeleton />}

      {isError && (
        <div className="bg-red-50 border border-red-100 rounded-xl p-5 text-sm text-red-600">
          Kon de lesreeks niet laden.{" "}
          <Link href="/dashboard/lessons" className="underline font-medium">
            Terug naar overzicht
          </Link>
        </div>
      )}

      {series && (
        <div className="space-y-5">
          {/* ── Section 1: Series info card ── */}
          <div className="bg-white rounded-xl shadow-sm shadow-gray-100 p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap mb-1.5">
                  <h1 className="text-xl font-bold text-gray-900 leading-tight">
                    {series.name}
                  </h1>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                      series.isActive
                        ? "bg-green-50 text-green-700"
                        : "bg-gray-100 text-gray-500"
                    }`}
                  >
                    {series.isActive ? "Actief" : "Inactief"}
                  </span>
                </div>
                {series.description && (
                  <div className="mb-3">
                    <DescriptionView text={series.description} />
                  </div>
                )}

                {!editing && (
                  <div className="flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5F4F1] text-xs text-gray-600">
                      <Euro size={11} className="text-tennis-green" />
                      {series.price}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5F4F1] text-xs text-gray-600">
                      <CalendarDays size={11} className="text-tennis-green" />
                      {formatDateNL(series.startDate)} – {formatDateNL(series.endDate)}
                    </span>
                    {series.tennisClubName && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5F4F1] text-xs text-gray-600">
                        <Building2 size={11} className="text-tennis-green" />
                        {series.tennisClubName}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!editing ? (
                <div className="flex items-center gap-2 sm:shrink-0">
                  {canViewPlanning && (
                    <Link
                      href={`/dashboard/lessons/${id}/planning`}
                      className="flex flex-1 justify-center sm:flex-none sm:justify-start items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tennis-green text-white text-xs font-medium hover:bg-tennis-green/90 transition-colors"
                    >
                      <CalendarDays size={12} />
                      {isAdmin ? "Plan lessen" : t("viewPlanning")}
                    </Link>
                  )}

                  {/* Desktop: secundaire acties inline */}
                  {canViewPlanning && (
                    <button
                      onClick={() => exportMutation.mutate()}
                      disabled={exportMutation.isPending}
                      className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <Download size={12} />
                      {exportMutation.isPending ? "Exporteren…" : "Exporteer naar Excel"}
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      onClick={() => setEditing(true)}
                      className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors"
                    >
                      <Pencil size={12} />
                      Bewerken
                    </button>
                  )}

                  {/* Mobiel: secundaire acties in een ⋯-menu (enkel als er acties zijn) */}
                  {canViewPlanning && (
                  <Popover open={actionsMenuOpen} onOpenChange={setActionsMenuOpen}>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label="Meer acties"
                        className="sm:hidden flex items-center justify-center w-8 h-8 shrink-0 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 transition-colors"
                      >
                        <MoreVertical size={16} />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-52 p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActionsMenuOpen(false);
                          exportMutation.mutate();
                        }}
                        disabled={exportMutation.isPending}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm text-gray-700 hover:bg-gray-50 text-left disabled:opacity-60"
                      >
                        <Download size={14} />
                        {exportMutation.isPending ? "Exporteren…" : "Exporteer naar Excel"}
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionsMenuOpen(false);
                            setEditing(true);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-sm text-gray-700 hover:bg-gray-50 text-left"
                        >
                          <Pencil size={14} />
                          Bewerken
                        </button>
                      )}
                    </PopoverContent>
                  </Popover>
                  )}
                </div>
              ) : (
                <button
                  onClick={() => setEditing(false)}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-500 hover:bg-gray-50 transition-colors"
                >
                  <X size={12} />
                  Sluiten
                </button>
              )}
            </div>

            {isAdmin && editing && (
              <EditSeriesForm
                seriesId={id}
                defaultValues={{
                  name: series.name,
                  description: series.description ?? "",
                  tennisClubId: series.tennisClubId,
                  price: series.price,
                  registrationDeadline:
                    series.registrationDeadline?.split("T")[0] ?? "",
                  isActive: series.isActive,
                  minAge: series.minAge ?? 3,
                  maxAge: series.maxAge ?? 99,
                  minimumAvailableSlots: series.minimumAvailableSlots ?? 1,
                  allowSoloEnrollment: series.allowSoloEnrollment,
                  allowGroupEnrollment: series.allowGroupEnrollment,
                  showEnrollmentCount: series.showEnrollmentCount,
                  maxRegistrations: series.maxRegistrations,
                  acceptOnlinePayment: series.acceptOnlinePayment,
                  acceptManualPayment: series.acceptManualPayment,
                }}
                onCancel={() => setEditing(false)}
                onSaved={() => setEditing(false)}
              />
            )}
          </div>

          {/* ── Section 2: Lesmomenten (paginated week view) ── */}
          <LessonWeekView
            lessons={series.lessons}
            weeklyTemplate={series.weeklyTemplate}
            seriesAgeRange={{ minAge: series.minAge, maxAge: series.maxAge }}
            startDate={series.startDate}
            endDate={series.endDate}
            trainers={trainers}
            seriesId={id}
            isAdmin={isAdmin}
            userId={userId || null}
          />

          {/* ── Section 4: Prijzen per categorie en groepsgrootte (admin only) ── */}
          {isAdmin && (
            <PriceMatrixSection seriesId={id} legacyPrice={series.price} />
          )}

          {/* ── Section 5: Form builder (admin only) ── */}
          {isAdmin && <FormBuilderSection seriesId={id} />}

          {/* ── Section 5: Enrollments (admin of hoofdtrainer van de club) ── */}
          {canViewPlanning && <EnrollmentsSection seriesId={id} />}

          {/* ── Section 6: Danger zone (admin only) ── */}
          {isAdmin && (
          <div className="border border-red-200 rounded-xl bg-red-50/30 p-5">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-red-100 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle size={15} className="text-red-500" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-gray-800 mb-1">
                  Lesreeks verwijderen
                </h3>
                <p className="text-xs text-gray-500 mb-4 leading-relaxed">
                  Deze actie verwijdert de lesreeks inclusief alle lesmomenten
                  permanent. Dit is niet mogelijk als er actieve inschrijvingen
                  zijn.
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700 transition-colors">
                      <Trash2 size={13} />
                      Lesreeks verwijderen
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Lesreeks verwijderen?</AlertDialogTitle>
                      <AlertDialogDescription>
                        <strong>&ldquo;{series.name}&rdquo;</strong> en alle
                        bijhorende lesmomenten worden permanent verwijderd. Dit
                        kan niet ongedaan worden gemaakt.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Annuleren</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => deleteSeriesMutation.mutate()}
                        disabled={deleteSeriesMutation.isPending}
                        className="bg-red-600 hover:bg-red-700 text-white"
                      >
                        {deleteSeriesMutation.isPending
                          ? "Verwijderen..."
                          : "Definitief verwijderen"}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {deleteSeriesMutation.isError && (
                  <p className="text-xs text-red-600 mt-3">
                    Verwijderen mislukt. Mogelijk zijn er nog actieve
                    inschrijvingen.
                  </p>
                )}
              </div>
            </div>
          </div>
          )}
        </div>
      )}
    </>
  );
}
