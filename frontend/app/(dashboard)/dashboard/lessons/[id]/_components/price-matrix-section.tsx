"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Euro, Info, Plus, Trash2 } from "lucide-react";
import {
  getLessonSeriePrices,
  saveLessonSeriePrices,
  type LessonSeriePriceDto,
  type LessonSeriePriceRequest,
} from "@/lib/api/lessonSeriePrices";
import { inputClass, btnPrimary, btnSecondary } from "@/lib/styles";
import { localId } from "@/lib/local-id";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DescriptionEditor, keepDialogForLinkField } from "@/components/forms/rich-text-editor";

type PriceDraft = {
  id: string;
  label: string;
  description: string;
  totalPrice: string;
  isPublic: boolean;
};

function toDraft(p: LessonSeriePriceDto, index: number): PriceDraft {
  return {
    id: p.id || `saved-${index}`,
    label: p.label,
    description: p.description ?? "",
    totalPrice: String(p.totalPrice),
    isPublic: p.isPublic,
  };
}

/**
 * Prijsopties per lessenreeks. Bewust simpel gehouden: een reeks heeft een lijst
 * benoemde tarieven (naam + beschrijving + prijs). De speler kiest er bij het
 * inschrijven één; is er maar één, dan is die automatisch gekozen. Zonder opties
 * rekent de reeks de standaardprijs per deelnemer. De prijs geldt per deelnemer.
 */
export function PriceMatrixSection({
  seriesId,
  legacyPrice,
}: {
  seriesId: string;
  legacyPrice: number;
}) {
  const t = useTranslations("lessonSeries");
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<PriceDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newAdminOnly, setNewAdminOnly] = useState(false);

  const { data: prices, isLoading } = useQuery({
    queryKey: ["lessonSeriePrices", seriesId],
    queryFn: () => getLessonSeriePrices(seriesId),
  });

  // Drafts opnieuw vullen zodra er (nieuwe) serverdata is; tijdens render i.p.v. in een
  // effect (https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes).
  const [syncedPrices, setSyncedPrices] = useState<typeof prices>(undefined);
  if (prices && prices !== syncedPrices) {
    setSyncedPrices(prices);
    setDrafts(prices.map(toDraft));
    setDirty(false);
  }

  function update(id: string, patch: Partial<PriceDraft>) {
    setDrafts((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    setDirty(true);
  }

  function remove(id: string) {
    setDrafts((prev) => prev.filter((p) => p.id !== id));
    setDirty(true);
  }

  // Slaat de volledige lijst op (de API vervangt alle opties in één keer).
  async function persist(list: PriceDraft[]): Promise<boolean> {
    const payload: LessonSeriePriceRequest[] = [];

    for (const [index, draft] of list.entries()) {
      if (!draft.label.trim()) {
        toast.error("Elke prijsoptie heeft een naam nodig.");
        return false;
      }
      const amount = Number(draft.totalPrice);
      if (Number.isNaN(amount) || amount < 0) {
        toast.error(`Ongeldig bedrag bij ${draft.label}.`);
        return false;
      }

      payload.push({
        id: draft.id.startsWith("new-") ? undefined : draft.id,
        label: draft.label.trim(),
        description: draft.description.trim() || null,
        totalPrice: amount,
        sortOrder: index,
        reusableKey: null,
        isPublic: draft.isPublic,
      });
    }

    setSaving(true);
    try {
      const saved = await saveLessonSeriePrices(seriesId, payload);
      toast.success(
        payload.length === 0
          ? "Prijsopties gewist — de reeks gebruikt weer de standaardprijs"
          : "Prijsopties opgeslagen",
      );
      queryClient.setQueryData(["lessonSeriePrices", seriesId], saved);
      setDirty(false);
      return true;
    } catch {
      // Foutmelding komt al van de axios interceptor
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    await persist(drafts);
  }

  // Nieuwe optie via dialog: voeg toe én sla meteen op, zodat je niet naar de
  // opslaan-knop in de header hoeft te scrollen.
  async function handleAddSubmit() {
    const label = newLabel.trim();
    if (!label) {
      toast.error("Geef de prijsoptie een naam.");
      return;
    }
    const amount = Number(newPrice);
    if (Number.isNaN(amount) || amount < 0) {
      toast.error("Geef een geldige prijs.");
      return;
    }

    const option: PriceDraft = {
      id: `new-${localId()}`,
      label,
      description: newDescription.trim(),
      totalPrice: newPrice,
      isPublic: !newAdminOnly,
    };
    const ok = await persist([...drafts, option]);
    if (ok) {
      setAddOpen(false);
      setNewLabel("");
      setNewPrice("");
      setNewDescription("");
      setNewAdminOnly(false);
    }
  }

  return (
    <div className="bg-white rounded-xl shadow-sm shadow-gray-100 overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-md bg-tennis-green/10 flex items-center justify-center shrink-0">
            <Euro size={13} className="text-tennis-green" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-gray-800">Prijsopties</h2>
            <p className="text-xs text-gray-500">
              Tarieven voor deze reeks — de speler kiest er één bij het inschrijven.
            </p>
          </div>
        </div>
        {dirty && (
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-3 py-1.5 rounded-lg bg-tennis-green text-white text-xs font-medium hover:bg-tennis-green/90 transition-colors disabled:opacity-50"
          >
            {saving ? "Bezig…" : "Opslaan"}
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="p-8 text-center">
          <div className="w-4 h-4 border-2 border-tennis-green/30 border-t-tennis-green rounded-full animate-spin mx-auto" />
        </div>
      ) : (
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-2 px-3 py-2 bg-blue-50 border border-blue-100 rounded-lg">
            <Info size={12} className="text-blue-600 shrink-0 mt-0.5" />
            <p className="text-xs text-blue-800">
              Voeg de tarieven toe die voor deze reeks gelden. De prijs geldt per deelnemer.
              Laat je de lijst leeg, dan rekent de reeks de standaardprijs van €{legacyPrice} per deelnemer.
            </p>
          </div>

          {drafts.length > 0 && (
            <div className="space-y-3">
              {drafts.map((option) => (
                <div
                  key={option.id}
                  className="rounded-lg border border-gray-200 bg-white p-3.5 space-y-3"
                >
                  {/* Regel 1 — naam + prijs + verwijderen */}
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-[180px]">
                      <label className="block text-xs font-medium text-gray-600 mb-1">Naam</label>
                      <input
                        className={inputClass}
                        value={option.label}
                        placeholder="bv. Standaardtarief, Jeugd, Duo"
                        onChange={(e) => update(option.id, { label: e.target.value })}
                      />
                    </div>
                    <div className="w-32">
                      <label className="block text-xs font-medium text-gray-600 mb-1">Prijs</label>
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">€</span>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          className={inputClass + " pl-6"}
                          value={option.totalPrice}
                          onChange={(e) => update(option.id, { totalPrice: e.target.value })}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(option.id)}
                      className="shrink-0 inline-flex items-center justify-center w-9 h-9 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                      aria-label={`Verwijder ${option.label || "prijsoptie"}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {/* Regel 2 — beschrijving over de volle breedte */}
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">Beschrijving</label>
                    <DescriptionEditor
                      compact
                      initialValue={option.description}
                      label="Beschrijving"
                      onChange={(description) => update(option.id, { description })}
                    />
                  </div>

                  <label className="flex items-start gap-2 text-xs text-gray-600">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={!option.isPublic}
                      onChange={(e) => update(option.id, { isPublic: !e.target.checked })}
                    />
                    {t("priceOptionAdminOnly")}
                  </label>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-tennis-green text-white text-xs font-semibold hover:bg-tennis-green/90 transition-colors"
          >
            <Plus size={14} /> Optie toevoegen
          </button>

          {drafts.length === 0 && (
            <p className="text-xs text-gray-500">
              Nog geen prijsopties. De reeks rekent nu <strong>€{legacyPrice} per deelnemer</strong>.
            </p>
          )}
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent
          className="sm:max-w-md"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={keepDialogForLinkField}
        >
          <DialogHeader>
            <DialogTitle>Prijsoptie toevoegen</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_8rem]">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">
                  Naam
                </label>
                <input
                  className={inputClass}
                  value={newLabel}
                  placeholder="bv. Standaardtarief, Jeugd, Duo"
                  onChange={(e) => setNewLabel(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">
                  Prijs
                </label>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-400">
                    €
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className={inputClass + " pl-6"}
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                Beschrijving
              </label>
              <DescriptionEditor
                compact
                initialValue={newDescription}
                label="Beschrijving"
                onChange={setNewDescription}
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-gray-600">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={newAdminOnly}
                onChange={(e) => setNewAdminOnly(e.target.checked)}
              />
              {t("priceOptionAdminOnly")}
            </label>
          </DialogBody>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className={btnSecondary}
            >
              Annuleren
            </button>
            <button
              type="button"
              onClick={handleAddSubmit}
              disabled={saving}
              className={btnPrimary}
            >
              {saving ? "Bezig…" : "Toevoegen"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
