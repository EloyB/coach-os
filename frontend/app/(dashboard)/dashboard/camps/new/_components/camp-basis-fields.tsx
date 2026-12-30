"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Controller,
  useController,
  useWatch,
  type Control,
  type FieldErrors,
  type UseFormRegister,
} from "react-hook-form";
import * as z from "zod";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DatePicker } from "@/components/ui/date-picker";
import { FieldError } from "@/components/forms/field-error";
import { inputClass } from "@/lib/styles";
import type { TennisClubDto } from "@/lib/api/tennisClubs";
import { DescriptionEditor } from "@/components/forms/rich-text-editor";
import {
  MOLLIE_CONNECTION_QUERY_KEY,
  getMollieConnectionStatus,
} from "@/lib/api/mollieConnect";

// ─── Shared schema for the camp basis fields ──────────────────────────────────

export const campBasisSchema = z
  .object({
    name: z
      .string()
      .min(1, "Naam is verplicht")
      .max(100, "Naam mag maximaal 100 karakters zijn")
      .refine((v) => !/[<>]|&#|javascript:|on\w+\s*=/i.test(v), {
        message: "Naam mag geen HTML of scripttekens bevatten",
      }),
    description: z.string().max(20000, "Omschrijving is te lang").optional(),
    tennisClubId: z.string().min(1, "Club is verplicht"),
    level: z.number().nullable(),
    dayPrice: z
      .number({ message: "Dagprijs is verplicht" })
      .min(0, "Prijs mag niet negatief zijn")
      .max(100000, "Prijs is onrealistisch hoog"),
    allowHalfDays: z.boolean(),
    halfDayPrice: z
      .number({ message: "Prijs voor een halve dag is verplicht" })
      .min(0, "Prijs mag niet negatief zijn")
      .max(100000, "Prijs is onrealistisch hoog"),
    maxParticipants: z
      .number()
      .min(1, "Minimaal 1 deelnemer")
      .max(500, "Maximum is 500 deelnemers")
      .nullable(),
    startDate: z.string().min(1, "Startdatum is verplicht"),
    endDate: z.string().min(1, "Einddatum is verplicht"),
    registrationDeadline: z.string().min(1, "Inschrijfdeadline is verplicht"),
    acceptOnlinePayment: z.boolean(),
    acceptManualPayment: z.boolean(),
  })
  .refine((d) => d.acceptOnlinePayment || d.acceptManualPayment, {
    message: "Kies minstens één betaalmethode",
    path: ["acceptManualPayment"],
  })
  .refine(
    (d) => !d.allowHalfDays || d.halfDayPrice <= d.dayPrice,
    {
      message:
        "De prijs van een halve dag mag niet hoger zijn dan die van een hele dag",
      path: ["halfDayPrice"],
    },
  )
  .refine(
    (d) => !d.allowHalfDays || d.dayPrice === 0 || d.halfDayPrice > 0,
    {
      message: "Geef een prijs voor een halve dag",
      path: ["halfDayPrice"],
    },
  )
  .refine((d) => !d.startDate || !d.endDate || d.endDate >= d.startDate, {
    message: "Einddatum moet op of na de startdatum zijn",
    path: ["endDate"],
  })
  .refine(
    (d) =>
      !d.registrationDeadline ||
      !d.startDate ||
      d.registrationDeadline <= d.startDate,
    {
      message: "Inschrijfdeadline moet voor of op de startdatum zijn",
      path: ["registrationDeadline"],
    },
  );

export type CampBasisFormValues = z.infer<typeof campBasisSchema>;

/**
 * De betaalmethodes van het kamp, zoals bij een lessenreeks: online via Mollie (enkel als de organisatie met
 * Mollie verbonden is) en overschrijving, met minstens één van de twee.
 */
function PaymentMethods({ control }: { control: Control<CampBasisFormValues> }) {
  const t = useTranslations("camps");
  const { data: mollie } = useQuery({
    queryKey: MOLLIE_CONNECTION_QUERY_KEY,
    queryFn: getMollieConnectionStatus,
  });
  const mollieConnected = mollie?.connected ?? false;
  const { field: online } = useController({ control, name: "acceptOnlinePayment" });
  const { field: manual, fieldState: manualState } = useController({ control, name: "acceptManualPayment" });

  // Online betalen kan nooit aangevinkt blijven zonder Mollie-koppeling. Pas forceren zodra de status echt geladen is,
  // anders zou de laadtoestand een verbonden organisatie onterecht uitvinken.
  useEffect(() => {
    if (mollie && !mollieConnected && online.value) online.onChange(false);
  }, [mollie, mollieConnected, online]);

  return (
    <fieldset>
      <legend className="block text-sm font-medium text-gray-700 mb-1.5">{t("paymentMethodsTitle")}</legend>
      <label
        className={`flex items-center gap-2 text-sm text-gray-700 ${!mollieConnected ? "opacity-50" : ""}`}
      >
        <input
          type="checkbox"
          checked={online.value && mollieConnected}
          disabled={!mollieConnected}
          onChange={(e) => online.onChange(e.target.checked)}
          className="w-4 h-4 accent-tennis-green"
        />
        {t("paymentOnline")}
      </label>
      {mollie && !mollieConnected && (
        <p className="text-xs text-gray-500 mt-1">
          {t("paymentOnlineNeedsMollie")}{" "}
          <Link href="/dashboard/settings" className="underline">
            {t("paymentConnectMollie")}
          </Link>
        </p>
      )}
      <label className="flex items-center gap-2 text-sm text-gray-700 mt-2">
        <input
          type="checkbox"
          checked={manual.value}
          onChange={(e) => manual.onChange(e.target.checked)}
          className="w-4 h-4 accent-tennis-green"
        />
        {t("paymentManual")}
      </label>
      <p className="text-[11px] text-gray-400 mt-1">{t("paymentMethodsHint")}</p>
      <FieldError message={manualState.error?.message} />
    </fieldset>
  );
}

function Label({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block text-sm font-medium text-gray-700 mb-1.5">
      {children}
      {required && <span className="text-red-400 ml-0.5">*</span>}
    </label>
  );
}

interface CampBasisFieldsProps {
  register: UseFormRegister<CampBasisFormValues>;
  control: Control<CampBasisFormValues>;
  errors: FieldErrors<CampBasisFormValues>;
  clubs: TennisClubDto[];
  clubsLoading?: boolean;
  /** Called whenever a date that affects the day list changes. */
  onDateRangeChange?: (startDate: string, endDate: string) => void;
  /** Current form values for the date range, so we can report both on change. */
  getDates: () => { startDate: string; endDate: string };
}

export function CampBasisFields({
  register,
  control,
  errors,
  clubs,
  clubsLoading = false,
  onDateRangeChange,
  getDates,
}: CampBasisFieldsProps) {
  const t = useTranslations("camps");
  // Reactive start-date value so the end-date picker disables earlier dates as
  // soon as a start date is picked (getValues is not reactive on its own).
  const watchedStartDate = useWatch({ control, name: "startDate" });
  const allowHalfDays = useWatch({ control, name: "allowHalfDays" });

  return (
    <div className="space-y-5">
      {/* Naam */}
      <div>
        <Label required>{t("fieldName")}</Label>
        <input
          {...register("name")}
          type="text"
          maxLength={100}
          placeholder={t("fieldNamePlaceholder")}
          className={inputClass}
        />
        <FieldError message={errors.name?.message} />
      </div>

      {/* Omschrijving */}
      <div>
        <Label>{t("fieldDescription")}</Label>
        <Controller
          control={control}
          name="description"
          render={({ field }) => (
            <DescriptionEditor
              initialValue={field.value ?? ""}
              onChange={field.onChange}
              label={t("fieldDescription")}
            />
          )}
        />
        <FieldError message={errors.description?.message} />
      </div>

      {/* Club + Niveau */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label required>{t("fieldClub")}</Label>
          <Controller
            control={control}
            name="tennisClubId"
            render={({ field }) => (
              <Select
                onValueChange={field.onChange}
                value={field.value ?? ""}
                disabled={clubsLoading}
              >
                <SelectTrigger className="w-full border border-gray-200 rounded-lg h-9 text-sm focus:ring-2 focus:ring-tennis-green/30 focus:border-tennis-green">
                  <SelectValue placeholder={t("selectClub")} />
                </SelectTrigger>
                <SelectContent>
                  {clubs.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                  {!clubsLoading && clubs.length === 0 && (
                    <div className="px-3 py-2 text-sm text-gray-400">
                      {t("noClubs")}
                    </div>
                  )}
                </SelectContent>
              </Select>
            )}
          />
          <FieldError message={errors.tennisClubId?.message} />
        </div>

        <div>
          <Label>{t("fieldLevel")}</Label>
          <Controller
            control={control}
            name="level"
            render={({ field }) => (
              <Select
                onValueChange={(v) =>
                  field.onChange(v === "none" ? null : Number(v))
                }
                value={field.value == null ? "none" : String(field.value)}
              >
                <SelectTrigger className="w-full border border-gray-200 rounded-lg h-9 text-sm focus:ring-2 focus:ring-tennis-green/30 focus:border-tennis-green">
                  <SelectValue placeholder={t("selectLevel")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("levelNone")}</SelectItem>
                  <SelectItem value="1">{t("level1")}</SelectItem>
                  <SelectItem value="2">{t("level2")}</SelectItem>
                  <SelectItem value="3">{t("level3")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
          <FieldError message={errors.level?.message} />
        </div>
      </div>

      {/* Prijzen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label required>{t("fieldDayPrice")}</Label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 pointer-events-none">
              €
            </span>
            <input
              {...register("dayPrice", { valueAsNumber: true })}
              onFocus={(e) => e.currentTarget.select()}
              type="number"
              min={0}
              step={0.01}
              className={inputClass + " pl-7"}
            />
          </div>
          <p className="text-[11px] text-gray-400 mt-1">
            {t("fieldDayPriceHint")}
          </p>
          <FieldError message={errors.dayPrice?.message} />
        </div>

        <div>
          <Label>{t("fieldAllowHalfDays")}</Label>
          <label className="flex items-center gap-2 h-9 text-sm text-gray-700 cursor-pointer">
            <input
              {...register("allowHalfDays")}
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 accent-tennis-green"
            />
            {t("fieldAllowHalfDaysLabel")}
          </label>
          <p className="text-[11px] text-gray-400 mt-1">
            {t("fieldAllowHalfDaysHint")}
          </p>
        </div>
      </div>

      {allowHalfDays && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label required>{t("fieldHalfDayPrice")}</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 pointer-events-none">
                €
              </span>
              <input
                {...register("halfDayPrice", { valueAsNumber: true })}
                onFocus={(e) => e.currentTarget.select()}
                type="number"
                min={0}
                step={0.01}
                className={inputClass + " pl-7"}
              />
            </div>
            <FieldError message={errors.halfDayPrice?.message} />
          </div>
        </div>
      )}

      {/* Max deelnemers per dagdeel */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label>{t("fieldMaxParticipants")}</Label>
          <input
            {...register("maxParticipants", {
              setValueAs: (v) =>
                v === "" || v === null || v === undefined ? null : Number(v),
            })}
            onFocus={(e) => e.currentTarget.select()}
            type="number"
            min={1}
            max={500}
            className={inputClass}
          />
          <p className="text-[11px] text-gray-400 mt-1">
            {t("fieldMaxParticipantsHint")}
          </p>
          <FieldError message={errors.maxParticipants?.message} />
        </div>
      </div>

      <PaymentMethods control={control} />

      {/* Startdatum + Einddatum */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label required>{t("fieldStartDate")}</Label>
          <Controller
            control={control}
            name="startDate"
            render={({ field }) => (
              <DatePicker
                value={field.value}
                onChange={(v) => {
                  field.onChange(v);
                  onDateRangeChange?.(v, getDates().endDate);
                }}
              />
            )}
          />
          <FieldError message={errors.startDate?.message} />
        </div>
        <div>
          <Label required>{t("fieldEndDate")}</Label>
          <Controller
            control={control}
            name="endDate"
            render={({ field }) => (
              <DatePicker
                value={field.value}
                minDate={watchedStartDate || undefined}
                onChange={(v) => {
                  field.onChange(v);
                  onDateRangeChange?.(getDates().startDate, v);
                }}
              />
            )}
          />
          <FieldError message={errors.endDate?.message} />
        </div>
      </div>

      {/* Inschrijfdeadline */}
      <div>
        <Label required>{t("fieldRegistrationDeadline")}</Label>
        <Controller
          control={control}
          name="registrationDeadline"
          render={({ field }) => (
            <DatePicker value={field.value} onChange={field.onChange} />
          )}
        />
        <FieldError message={errors.registrationDeadline?.message} />
      </div>
    </div>
  );
}
