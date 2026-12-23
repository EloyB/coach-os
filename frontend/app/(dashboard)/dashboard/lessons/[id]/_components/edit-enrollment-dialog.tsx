"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/forms/field-error";
import { inputClass, btnPrimary, btnSecondary } from "@/lib/styles";
import { getLessonSeriesEnrollments, isPriceOptionLocked, updateBasicEnrollment } from "@/lib/api/enrollments";
import { getLessonSeriesById } from "@/lib/api/lessonSeries";
import { MaxGroupSizeField } from "@/components/forms/max-group-size-field";
import type { LessonSeriesEnrollmentDto } from "@/lib/api/enrollments";
import { getLessonSeriePrices } from "@/lib/api/lessonSeriePrices";

type Translate = (key: string) => string;

const createBasicEnrollmentSchema = (t: Translate) =>
  z.object({
    studentName: z.string().min(1, t("editNameRequired")),
    contactEmail: z.string().email(t("editEmailInvalid")),
    studentEmail: z.string().email(t("editEmailInvalid")).or(z.literal("")),
    studentPhone: z.string(),
    dateOfBirth: z.string().min(1, t("editBirthDateRequired")),
    maxGroupSize: z.number().int().min(1).max(4),
    selectedPriceOptionId: z.string().optional(),
  });

type BasicEnrollmentFormValues = z.infer<ReturnType<typeof createBasicEnrollmentSchema>>;

export function EditEnrollmentDialog({
  enrollment,
  seriesId,
  open,
  onOpenChange,
}: {
  enrollment: LessonSeriesEnrollmentDto;
  seriesId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("enrollmentsTable");
  const queryClient = useQueryClient();

  const { data: priceOptions = [] } = useQuery({
    queryKey: ["lessonSeriePrices", seriesId],
    queryFn: () => getLessonSeriePrices(seriesId),
  });

  const inGroup = enrollment.enrollmentGroupId !== null;
  // Ook de andere leden: de betaling van de groep staat bij de leider.
  const { data: enrollments = [] } = useQuery({
    queryKey: ["enrollments", seriesId],
    queryFn: () => getLessonSeriesEnrollments(seriesId),
    enabled: open && inGroup,
  });
  const priceLocked = isPriceOptionLocked(
    enrollment,
    inGroup ? enrollments.filter((e) => e.enrollmentGroupId === enrollment.enrollmentGroupId) : [],
  );

  // Keuzes voor het maximum: van de eigen groepsgrootte tot wat de reeks toelaat.
  const { data: series } = useQuery({
    queryKey: ["lessonSeries", seriesId],
    queryFn: () => getLessonSeriesById(seriesId),
    enabled: open,
  });
  const { data: seriesEnrollments } = useQuery({
    queryKey: ["enrollments", seriesId],
    queryFn: () => getLessonSeriesEnrollments(seriesId),
    enabled: open && inGroup,
  });
  const ownSize = inGroup
    ? Math.max(
        1,
        (seriesEnrollments ?? []).filter(
          (e) =>
            e.enrollmentGroupId === enrollment.enrollmentGroupId &&
            (e.status === "Confirmed" || e.status === "Pending" || e.status === "PendingPayment"),
        ).length,
      )
    : 1;
  // Zolang de reeks laadt, tonen we enkel wat al gekozen is (geen keuzes die daarna kunnen krimpen).
  const maxGroupSizeLimit = Math.max(series?.maxGroupSize ?? enrollment.maxGroupSize, ownSize, enrollment.maxGroupSize);

  const form = useForm<BasicEnrollmentFormValues>({
    resolver: zodResolver(createBasicEnrollmentSchema(t)),
    values: {
      studentName: enrollment.studentName,
      contactEmail: enrollment.contactEmail,
      studentEmail: enrollment.studentEmail ?? "",
      studentPhone: enrollment.studentPhone ?? "",
      dateOfBirth: enrollment.dateOfBirth ?? "",
      maxGroupSize: enrollment.maxGroupSize,
      selectedPriceOptionId: enrollment.selectedPriceOptionId ?? "",
    },
  });

  const maxGroupSizeValue = useWatch({ control: form.control, name: "maxGroupSize" });

  const mutation = useMutation({
    mutationFn: (values: BasicEnrollmentFormValues) =>
      updateBasicEnrollment(seriesId, enrollment.id, {
        studentName: values.studentName,
        contactEmail: values.contactEmail,
        studentEmail: values.studentEmail?.trim() ? values.studentEmail : null,
        studentPhone: values.studentPhone?.trim() ? values.studentPhone : null,
        dateOfBirth: values.dateOfBirth,
        maxGroupSize: values.maxGroupSize,
        selectedPriceOptionId: values.selectedPriceOptionId || undefined,
        applyPriceToGroup: false,
      }),
    onSuccess: () => {
      toast.success(t("toastUpdated"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["planning", seriesId] });
      onOpenChange(false);
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onClick={(e) => e.stopPropagation()}
        className="sm:max-w-lg"
        // Voorkom dat Radix bij openen het eerste veld autofocust — op gsm klapt
        // dan meteen het toetsenbord/dropdown open.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("editTitle")}</DialogTitle>
          <DialogDescription>
            {t("editDescription")}
          </DialogDescription>
        </DialogHeader>
        <p className="text-xs text-gray-500">
          {t("editEnrolledOn", { date: new Date(enrollment.enrolledAt).toLocaleDateString("nl-BE") })}
        </p>
        <form
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          className="flex min-h-0 flex-col gap-4"
        >
          {/* De velden scrollen binnen het venster; de knoppen onderaan blijven zichtbaar. */}
          <DialogBody className="-mx-1 space-y-4 px-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-gray-600">
                {t("editName")}
              </label>
              <input className={inputClass} {...form.register("studentName")} />
              <FieldError message={form.formState.errors.studentName?.message} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                {t("editContactEmail")}
              </label>
              <input type="email" className={inputClass} {...form.register("contactEmail")} />
              <FieldError message={form.formState.errors.contactEmail?.message} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                {t("editStudentEmail")}
              </label>
              <input type="email" className={inputClass} {...form.register("studentEmail")} />
              <FieldError message={form.formState.errors.studentEmail?.message} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">{t("editPhone")}</label>
              <input className={inputClass} {...form.register("studentPhone")} />
              <FieldError message={form.formState.errors.studentPhone?.message} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                {t("editBirthDate")}
              </label>
              <input type="date" className={inputClass + " appearance-none min-w-0"} {...form.register("dateOfBirth")} />
              <FieldError message={form.formState.errors.dateOfBirth?.message} />
            </div>
          </div>
          {priceOptions.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                {t("priceOptionLabel")}
              </label>
              {priceLocked ? (
                <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                  {priceOptions.find((o) => o.id === enrollment.selectedPriceOptionId)?.label
                    ?? t("priceOptionNone")}
                  <div className="mt-1 text-xs text-gray-400">{t("priceOptionLocked")}</div>
                </div>
              ) : (
                <>
                  <select
                    {...form.register("selectedPriceOptionId")}
                    className={inputClass}
                  >
                    <option value="" disabled={inGroup}>{t("priceOptionNone")}</option>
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
                  {inGroup && (
                    <p className="mt-1 text-xs text-gray-400">{t("priceOptionGroupHint")}</p>
                  )}
                </>
              )}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-600">
              {t("maxGroupSizeEdit")}
            </label>
            <MaxGroupSizeField
              name={`edit-max-group-size-${enrollment.id}`}
              value={maxGroupSizeValue}
              onChange={(value) => form.setValue("maxGroupSize", value, { shouldDirty: true })}
              min={ownSize}
              max={maxGroupSizeLimit}
              openEnded={series?.maxGroupSizeIsOpenEnded}
            />
            <p className="mt-1 text-xs text-gray-400">
              {inGroup ? `${t("maxGroupSizeGroupHint")} ` : ""}
              {t("maxGroupSizeLowerHint")}
            </p>
          </div>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
            {t("editNote")}
          </p>
          </DialogBody>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className={btnSecondary}
            >
              {t("editCancel")}
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className={btnPrimary}
            >
              {mutation.isPending ? t("editSaving") : t("editSave")}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
