"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Cake, Plus } from "lucide-react";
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
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { saveAgeGroups, type AgeGroupDto } from "@/lib/api/ageGroups";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";
import { formatAgeLimits } from "@/lib/slot-age";
import {
  AGE_COLOR_DOT,
  AGE_COLOR_FRAME,
  AGE_COLOR_TONE,
  AGE_GROUP_COLORS,
  type AgeGroupColor,
} from "@/lib/slot-age-colors";
import { inputClass } from "@/lib/styles";

const MAX_GROUPS = 12;
const MAX_NAME_LENGTH = 40;
const MAX_AGE = 99;

/** Wat de admin in het venster typt. Leeftijden blijven tekst tot het opslaan, zodat een leeg veld leeg kan zijn. */
interface Draft {
  /** Positie in de lijst bij aanpassen, null bij een nieuwe groep. */
  index: number | null;
  name: string;
  minAge: string;
  maxAge: string;
  color: AgeGroupColor;
}

function parseAge(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  return parseInt(trimmed, 10);
}

/** Dezelfde regels als de backend; geeft de sleutel van de foutmelding, of null als alles klopt. */
function draftError(draft: Draft, others: AgeGroupDto[]): string | null {
  const name = draft.name.trim();
  if (name === "") return "nameRequired";
  if (name.length > MAX_NAME_LENGTH) return "nameTooLong";
  const min = parseAge(draft.minAge);
  const max = parseAge(draft.maxAge);
  if (min === undefined || max === undefined || (min !== null && min > MAX_AGE) || (max !== null && max > MAX_AGE)) {
    return "ageRange";
  }
  if (min === null && max === null) return "ageRequired";
  if (min !== null && max !== null && min > max) return "minAboveMax";
  if (others.some((g) => g.name.trim().toLowerCase() === name.toLowerCase())) return "nameTaken";
  if (others.some((g) => g.minAge === min && g.maxAge === max)) return "sameAges";
  return null;
}

export function AgeGroupsSection() {
  const t = useTranslations("ageGroups");
  const tAge = useTranslations("slotAge");
  const queryClient = useQueryClient();
  const { groups, isCustom, isLoading } = useAgeGroups();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);

  const stored: AgeGroupDto[] = groups.map((g) => ({
    name: g.label,
    minAge: g.minAge,
    maxAge: g.maxAge,
    color: g.color as AgeGroupColor,
  }));

  const saveMutation = useMutation({
    mutationFn: saveAgeGroups,
    onSuccess: (data) => {
      queryClient.setQueryData(["ageGroups"], data);
      setDraft(null);
      setConfirmRestore(false);
    },
  });

  function openNew() {
    const used = new Set(stored.map((g) => g.color));
    const color = AGE_GROUP_COLORS.find((c) => !used.has(c)) ?? AGE_GROUP_COLORS[0];
    setDraft({ index: null, name: "", minAge: "", maxAge: "", color });
  }

  function openEdit(index: number) {
    const g = stored[index];
    setDraft({
      index,
      name: g.name,
      minAge: g.minAge === null ? "" : String(g.minAge),
      maxAge: g.maxAge === null ? "" : String(g.maxAge),
      color: g.color,
    });
  }

  function save() {
    if (!draft) return;
    const group: AgeGroupDto = {
      name: draft.name.trim(),
      minAge: parseAge(draft.minAge) ?? null,
      maxAge: parseAge(draft.maxAge) ?? null,
      color: draft.color,
    };
    const next = draft.index === null ? [...stored, group] : stored.map((g, i) => (i === draft.index ? group : g));
    saveMutation.mutate(next);
  }

  function remove() {
    if (draft?.index == null) return;
    saveMutation.mutate(stored.filter((_, i) => i !== draft.index));
  }

  const others = draft ? stored.filter((_, i) => i !== draft.index) : [];
  const errorKey = draft ? draftError(draft, others) : null;
  const previewLimits = draft
    ? formatAgeLimits({ minAge: parseAge(draft.minAge) ?? null, maxAge: parseAge(draft.maxAge) ?? null })
    : null;
  const atLimit = stored.length >= MAX_GROUPS;

  return (
    <>
      <div className="mb-6 overflow-hidden rounded-xl bg-white shadow-sm shadow-gray-100" data-testid="age-groups-section">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-6 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-tennis-green/10">
              <Cake size={14} className="text-tennis-green" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-gray-800">{t("title")}</h2>
              <p className="text-xs text-gray-400">{t("subtitle")}</p>
            </div>
          </div>
          {isCustom && (
            <button
              type="button"
              onClick={openNew}
              disabled={atLimit}
              title={atLimit ? t("tooMany", { max: MAX_GROUPS }) : undefined}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-tennis-green px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-tennis-green/90 disabled:opacity-50"
            >
              <Plus size={13} />
              {t("add")}
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="h-24 animate-pulse bg-gray-50" />
        ) : !isCustom ? (
          <div className="space-y-4 p-5" data-testid="age-groups-defaults">
            <p className="text-sm text-gray-600">{t("defaultsIntro")}</p>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <span
                  key={g.key}
                  className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${AGE_COLOR_TONE[g.color]}`}
                >
                  {g.label} · {formatAgeLimits(g)}
                </span>
              ))}
              <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${AGE_COLOR_TONE.grey}`}>
                {tAge("groupOpen")} · {tAge("allAges")}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => saveMutation.mutate(stored)}
                disabled={saveMutation.isPending}
                className="rounded-lg bg-tennis-green px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-tennis-green/90 disabled:opacity-50"
              >
                {t("startCustom")}
              </button>
              <span className="text-xs text-gray-400">{t("startCustomHelp")}</span>
            </div>
            {saveMutation.isError && <p className="text-xs text-red-500">{t("saveError")}</p>}
          </div>
        ) : (
          <div>
            <ul className="divide-y divide-gray-100">
              {stored.map((g, index) => (
                <li key={g.name} className="flex items-center gap-3 px-6 py-3" data-testid="age-group-row">
                  <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${AGE_COLOR_DOT[g.color]}`} aria-hidden />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800">{g.name}</span>
                  <span className="font-mono text-xs tabular-nums text-gray-500">{formatAgeLimits(g)}</span>
                  <button
                    type="button"
                    onClick={() => openEdit(index)}
                    aria-label={t("editNamed", { name: g.name })}
                    className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    {t("edit")}
                  </button>
                </li>
              ))}
              <li className="flex items-center gap-3 bg-gray-50/70 px-6 py-3">
                <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${AGE_COLOR_DOT.grey}`} aria-hidden />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-600">{tAge("groupOpen")}</span>
                <span className="font-mono text-xs text-gray-500">{tAge("allAges")}</span>
                <span className="w-[68px] text-center text-xs text-gray-400">{t("fixed")}</span>
              </li>
            </ul>
            <div className="flex flex-wrap items-start justify-between gap-3 border-t border-gray-100 px-6 py-4">
              <p className="max-w-xl text-xs leading-relaxed text-gray-400">{t("note")}</p>
              <button
                type="button"
                onClick={() => setConfirmRestore(true)}
                className="text-xs font-medium text-gray-500 underline-offset-2 hover:text-gray-700 hover:underline"
              >
                {t("restore")}
              </button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.index === null ? t("dialogAddTitle") : t("dialogEditTitle")}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-xl bg-gray-50 p-3">
                <div
                  data-testid="age-group-preview"
                  className={`w-36 shrink-0 overflow-hidden rounded-lg border ${AGE_COLOR_FRAME[draft.color]}`}
                >
                  <div className={`px-2.5 py-1 text-[11px] font-semibold ${AGE_COLOR_TONE[draft.color]}`}>
                    {previewLimits ?? tAge("everyone")}
                  </div>
                  <div className="px-2.5 pb-2 pt-1.5">
                    <p className="text-[13px] font-bold text-gray-900">16:00 – 17:00</p>
                    <p className="text-[11px] text-gray-500">{t("previewCourt")}</p>
                  </div>
                </div>
                <p className="text-xs text-gray-500">{t("previewHint")}</p>
              </div>

              <div>
                <label htmlFor="age-group-name" className="mb-1 block text-xs font-medium text-gray-600">
                  {t("name")}
                </label>
                <input
                  id="age-group-name"
                  type="text"
                  value={draft.name}
                  maxLength={MAX_NAME_LENGTH + 10}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className={inputClass}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="age-group-min" className="mb-1 block text-xs font-medium text-gray-600">
                    {t("min")}
                  </label>
                  <input
                    id="age-group-min"
                    type="text"
                    inputMode="numeric"
                    value={draft.minAge}
                    placeholder="–"
                    onChange={(e) => setDraft({ ...draft, minAge: e.target.value })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="age-group-max" className="mb-1 block text-xs font-medium text-gray-600">
                    {t("max")}
                  </label>
                  <input
                    id="age-group-max"
                    type="text"
                    inputMode="numeric"
                    value={draft.maxAge}
                    placeholder="–"
                    onChange={(e) => setDraft({ ...draft, maxAge: e.target.value })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-gray-600">{t("color")}</p>
                <div role="group" aria-label={t("color")} className="flex flex-wrap gap-2">
                  {AGE_GROUP_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-pressed={draft.color === color}
                      aria-label={t(`colors.${color}`)}
                      title={t(`colors.${color}`)}
                      data-testid={`age-group-color-${color}`}
                      onClick={() => setDraft({ ...draft, color })}
                      className={`h-8 w-8 rounded-full border-2 p-0.5 transition-colors ${
                        draft.color === color ? "border-gray-800" : "border-transparent hover:border-gray-300"
                      }`}
                    >
                      <span className={`block h-full w-full rounded-full ${AGE_COLOR_DOT[color]}`} />
                    </button>
                  ))}
                </div>
              </div>

              {errorKey && draft.name + draft.minAge + draft.maxAge !== "" && (
                <p role="alert" className="text-xs text-red-600">
                  {t(`errors.${errorKey}`)}
                </p>
              )}
              {saveMutation.isError && <p className="text-xs text-red-600">{t("saveError")}</p>}
            </div>
          )}
          <DialogFooter className="sm:justify-between">
            <span>
              {draft?.index !== null && (
                <button
                  type="button"
                  onClick={remove}
                  disabled={saveMutation.isPending}
                  className="rounded-lg px-3 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                >
                  {t("delete")}
                </button>
              )}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={save}
                disabled={errorKey !== null || saveMutation.isPending}
                className="rounded-lg bg-tennis-green px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-tennis-green/90 disabled:opacity-50"
              >
                {saveMutation.isPending ? t("saving") : t("save")}
              </button>
            </span>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmRestore} onOpenChange={setConfirmRestore}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("restoreTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("restoreBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => saveMutation.mutate([])}
              className="bg-tennis-green text-white hover:bg-tennis-green/90"
            >
              {t("restoreConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
