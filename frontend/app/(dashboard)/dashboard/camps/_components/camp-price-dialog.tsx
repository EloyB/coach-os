"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { campPricesSchema } from "../new/_components/camp-prices-editor";
import type { CampPriceDraft } from "../new/_types";
import { FieldError } from "@/components/forms/field-error";
import { btnPrimary, btnSecondary, inputClass } from "@/lib/styles";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DescriptionEditor, keepDialogForLinkField } from "@/components/forms/rich-text-editor";

const priceSchema = campPricesSchema.element;

const EMPTY: CampPriceDraft = { label: "", description: "", amount: 0 };

interface CampPriceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Bestaande optie om te bewerken, of null om een nieuwe aan te maken. */
  price: CampPriceDraft | null;
  pending: boolean;
  errorMessages: string[];
  onSubmit: (price: CampPriceDraft) => void;
  onDelete?: () => void;
}

export function CampPriceDialog({
  open,
  onOpenChange,
  price,
  pending,
  errorMessages,
  onSubmit,
  onDelete,
}: CampPriceDialogProps) {
  const t = useTranslations("camps");
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CampPriceDraft>({
    resolver: zodResolver(priceSchema),
    defaultValues: price ?? EMPTY,
  });

  useEffect(() => {
    if (open) reset(price ?? EMPTY);
  }, [open, price, reset]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onEscapeKeyDown={keepDialogForLinkField}>
        <DialogHeader>
          <DialogTitle>
            {price ? t("priceDialogEditTitle") : t("priceDialogNewTitle")}
          </DialogTitle>
          <DialogDescription>{t("priceDialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-col gap-4">
          <DialogBody className="space-y-4">
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                {t("priceOptionLabel")}
              </label>
              <input
                {...register("label")}
                type="text"
                maxLength={120}
                placeholder={t("priceOptionLabelPlaceholder")}
                className={inputClass}
              />
              <FieldError message={errors.label?.message} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                {t("priceOptionAmount")}
              </label>
              <div className="relative sm:w-40">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 pointer-events-none">
                  €
                </span>
                <input
                  {...register("amount", { valueAsNumber: true })}
                  onFocus={(e) => e.currentTarget.select()}
                  type="number"
                  min={0}
                  step={0.01}
                  className={inputClass + " pl-7"}
                />
              </div>
              <FieldError message={errors.amount?.message} />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              {t("priceOptionDescription")}
            </label>
            <Controller
              control={control}
              name="description"
              render={({ field }) => (
                // initialValue uit `price`: de dialoog mount opnieuw bij elke opening, vóór reset().
                <DescriptionEditor
                  compact
                  initialValue={price?.description ?? ""}
                  onChange={field.onChange}
                  label={t("priceOptionDescription")}
                />
              )}
            />
            <FieldError message={errors.description?.message} />
          </div>

          </DialogBody>

          {errorMessages.length > 0 && (
            <div className="space-y-0.5 text-xs text-red-600">
              {errorMessages.map((msg, i) => (
                <p key={i}>{msg}</p>
              ))}
            </div>
          )}

          <DialogFooter className="sm:justify-between">
            {price && onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                disabled={pending}
                className="text-sm font-medium text-red-600 hover:underline disabled:opacity-60"
              >
                {t("priceOptionRemove")}
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={pending}
                className={btnSecondary}
              >
                {t("cancel")}
              </button>
              <button type="submit" disabled={pending} className={btnPrimary}>
                {pending ? t("saving") : t("save")}
              </button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
