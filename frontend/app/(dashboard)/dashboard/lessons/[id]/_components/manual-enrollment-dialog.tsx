"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { addGroupMember, createManualEnrollment, getEnrollmentForm } from "@/lib/api/enrollments";
import { getLessonSeriesById } from "@/lib/api/lessonSeries";
import { getLessonSeriePrices } from "@/lib/api/lessonSeriePrices";
import { MaxGroupSizeField } from "@/components/forms/max-group-size-field";
import { btnPrimary, btnSecondary, inputClass } from "@/lib/styles";
import { Input } from "@/components/ui/input";
import { FormFieldInputs } from "@/components/forms/form-field-inputs";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

export function ManualEnrollmentDialog({
  seriesId, open, onOpenChange, groupId,
}: {
  seriesId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId?: string;
}) {
  const t = useTranslations("enrollmentsTable");
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  // Standaard solo (1): de admin kan een hoger maximum kiezen. Een nieuw lid van een groep erft dat van de groep.
  const [maxGroupSize, setMaxGroupSize] = useState(1);
  const { data: series } = useQuery({
    queryKey: ["lessonSeries", seriesId],
    queryFn: () => getLessonSeriesById(seriesId),
    enabled: open && !groupId,
  });
  const maxGroupSizeLimit = Math.max(series?.maxGroupSize ?? 1, 1);
  const [priceOptionId, setPriceOptionId] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // De extra vragen van het inschrijfformulier. Dezelfde query als de formulierbouwer: meestal al in de cache.
  const { data: form } = useQuery({
    queryKey: ["enrollmentForm", seriesId],
    queryFn: () => getEnrollmentForm(seriesId),
    enabled: open,
  });
  // Een nieuw lid van een groep beantwoordt enkel de vragen per speler; de algemene vragen horen bij de leider.
  const fields = (form?.fields ?? []).filter((f) => !groupId || f.scope !== 1);
  const responses = fields
    .filter((f) => (answers[f.id] ?? "") !== "")
    .map((f) => ({ formFieldId: f.id, value: answers[f.id] }));
  // Een groepslid erft de prijsoptie van de leider, dus daar valt niets te kiezen.
  const { data: priceOptions = [] } = useQuery({
    queryKey: ["lessonSeriePrices", seriesId],
    queryFn: () => getLessonSeriePrices(seriesId),
    enabled: open && !groupId,
  });
  const mutation = useMutation({
    mutationFn: () => (groupId
      ? addGroupMember(seriesId, groupId, {
        studentName: name, contactEmail: email, studentPhone: phone.trim(), dateOfBirth, responses,
      })
      : createManualEnrollment(seriesId, {
        studentName: name, contactEmail: email, studentPhone: phone.trim(), dateOfBirth, maxGroupSize,
        selectedPriceOptionId: priceOptionId || null, responses,
      })),
    onSuccess: () => {
      toast.success(groupId ? t("addMemberSuccess") : t("manualSuccess"));
      queryClient.invalidateQueries({ queryKey: ["enrollments", seriesId] });
      queryClient.invalidateQueries({ queryKey: ["lessonSeries", seriesId] });
      if (groupId) {
        queryClient.invalidateQueries({ queryKey: ["planning", seriesId] });
      }
      onOpenChange(false);
      setName(""); setEmail(""); setPhone(""); setDateOfBirth(""); setMaxGroupSize(1); setPriceOptionId(""); setAnswers({});
    },
    onError: () => toast.error(t("manualError")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{groupId ? t("addMemberTitle") : t("manualTitle")}</DialogTitle>
          <DialogDescription>{groupId ? t("addMemberDescription") : t("manualDescription")}</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
          {/* De velden scrollen binnen het venster; de knoppen onderaan blijven zichtbaar. */}
          <DialogBody className="-mx-1 space-y-4 px-1">
          <label className="block text-sm font-medium">{t("manualName")}
            <Input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
          </label>
          <label className="block text-sm font-medium">{t("manualEmail")}
            <Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1" />
          </label>
          <label className="block text-sm font-medium">{t("manualPhone")} *
            <Input required value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1" />
          </label>
          <label className="block text-sm font-medium">{t("manualBirthDate")}
            <Input required type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} className="mt-1 appearance-none min-w-0" />
          </label>
          <FormFieldInputs
            fields={fields}
            values={answers}
            onChange={(fieldId, value) => setAnswers((prev) => ({ ...prev, [fieldId]: value }))}
            idPrefix={groupId ? "member" : "manual"}
          />
          {!groupId && priceOptions.length > 0 && (
            <label className="block text-sm font-medium">{t("priceOptionLabel")}
              <select value={priceOptionId} onChange={(e) => setPriceOptionId(e.target.value)} className={`${inputClass} mt-1`}>
                <option value="">{t("priceOptionNone")}</option>
                {priceOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label} — €{o.totalPrice}{o.isPublic ? "" : ` ${t("priceOptionHiddenSuffix")}`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!groupId && maxGroupSizeLimit > 1 && (
            <div>
              <div className="text-sm font-medium">{t("maxGroupSizeEdit")}</div>
              <div className="mt-1">
                <MaxGroupSizeField
                  name="manual-max-group-size"
                  value={maxGroupSize}
                  onChange={setMaxGroupSize}
                  min={1}
                  max={maxGroupSizeLimit}
                  openEnded={series?.maxGroupSizeIsOpenEnded}
                />
              </div>
            </div>
          )}
          </DialogBody>
          <DialogFooter>
            <button type="button" onClick={() => onOpenChange(false)} className={btnSecondary}>{t("back")}</button>
            <button type="submit" disabled={mutation.isPending} className={btnPrimary}>{groupId ? t("addMemberSubmit") : t("manualSubmit")}</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
