"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  CalendarGrid,
  formatTime,
  parseTime,
  getSlotPosition,
  layoutDaySlots,
  START_HOUR,
  END_HOUR,
  DAY_NAMES_SHORT,
  type CalendarSlot,
} from "@/components/calendar/calendar-grid";
import { SLOT_ROW_HEIGHT_COMPACT } from "@/components/slots/slot-card";
import type { WizardSlot } from "../_types";
import { SlotEditPopover } from "./slot-edit-popover";
import { WizardSlotCardContent } from "./wizard-slot-card";
import { useAgeGroups } from "@/lib/hooks/use-age-groups";
import { localId } from "@/lib/local-id";

const DRAG_THRESHOLD = 5;

/** Pixels per uur in de wizard-kalender: hoog genoeg voor een volledige slotkaart. */
const WIZARD_ROW_HEIGHT = SLOT_ROW_HEIGHT_COMPACT;

// ─── Types ───────────────────────────────────────────────────────────────────

export type SlotDefaults = {
  trainerId: string | null;
  trainerName: string | null;
  courtName: string | null;
  maxStudents: number;
  level: number | null;
  /** Leeftijdsgrenzen die elk nieuw slot meekrijgt (leeg = open voor iedereen). */
  minAge: number | null;
  maxAge: number | null;
};

type DragState = {
  slotId: string;
  durationMin: number;
  offsetY: number;
  startX: number;
  startY: number;
  previewDay: number;
  previewStartMin: number;
  isValid: boolean;
  moved: boolean;
};

// ─── Component ───────────────────────────────────────────────────────────────

interface CalendarWeekViewProps {
  slots: WizardSlot[];
  onChange: (slots: WizardSlot[]) => void;
  defaults?: SlotDefaults;
  tennisClubId: string;
}

export function CalendarWeekView({
  slots,
  onChange,
  defaults,
  tennisClubId,
}: CalendarWeekViewProps) {
  const t = useTranslations("lessonWizard");
  const { frameClass } = useAgeGroups();
  const gridBodyRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const justDraggedRef = useRef(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editAnchor, setEditAnchor] = useState<HTMLElement | null>(null);
  const [ghostStyle, setGhostStyle] = useState<React.CSSProperties | null>(null);

  // Mobiele weergave (< sm): dag-tabs + agenda-lijst i.p.v. de week-grid (drag werkt
  // niet op touch, en 7 kolommen zijn te smal op een gsm).
  const [isMobile, setIsMobile] = useState(false);
  const [selectedDay, setSelectedDay] = useState(0);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const slotsRef = useRef(slots);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    slotsRef.current = slots;
    onChangeRef.current = onChange;
    dragRef.current = drag;
  });

  // ─── Drag handlers ──────────────────────────────────────────────────────

  function handleSlotMouseDown(slot: CalendarSlot, e: React.MouseEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();

    const slotEl = e.currentTarget as HTMLElement;
    const slotRect = slotEl.getBoundingClientRect();

    setDrag({
      slotId: slot.id,
      durationMin: parseTime(slot.endTime) - parseTime(slot.startTime),
      offsetY: e.clientY - slotRect.top,
      startX: e.clientX,
      startY: e.clientY,
      previewDay: slot.dayOfWeek,
      previewStartMin: parseTime(slot.startTime),
      isValid: true,
      moved: false,
    });
  }

  const calcPosition = useCallback(
    (e: MouseEvent, currentDrag: DragState) => {
      const grid = gridBodyRef.current;
      if (!grid) return null;

      const gridRect = grid.getBoundingClientRect();
      const x = e.clientX - gridRect.left;
      const y = e.clientY - gridRect.top;

      const colWidth = (gridRect.width - 60) / 7;
      const dayIndex = Math.max(
        0,
        Math.min(6, Math.floor((x - 60) / colWidth))
      );

      const adjustedY = y - currentDrag.offsetY;
      const totalMin = START_HOUR * 60 + (adjustedY / WIZARD_ROW_HEIGHT) * 60;
      const snappedMin = Math.floor(totalMin / 30) * 30;
      const clampedStart = Math.max(
        START_HOUR * 60,
        Math.min(snappedMin, END_HOUR * 60 - currentDrag.durationMin)
      );

      return { previewDay: dayIndex, previewStartMin: clampedStart, isValid: true };
    },
    []
  );

  const isDragActive = drag !== null;

  useEffect(() => {
    if (!isDragActive) return;

    function handleMouseMove(e: MouseEvent) {
      setDrag((prev) => {
        if (!prev) return null;

        const dx = e.clientX - prev.startX;
        const dy = e.clientY - prev.startY;
        const moved =
          prev.moved || Math.abs(dx) + Math.abs(dy) >= DRAG_THRESHOLD;
        if (!moved) return { ...prev, moved };

        const pos = calcPosition(e, prev);
        if (!pos) return prev;

        return { ...prev, moved, ...pos };
      });
    }

    function handleMouseUp() {
      const prev = dragRef.current;
      setDrag(null);

      if (prev?.moved && prev.isValid) {
        const newStart = formatTime(prev.previewStartMin);
        const newEnd = formatTime(prev.previewStartMin + prev.durationMin);
        onChangeRef.current(
          slotsRef.current.map((s) =>
            s.id === prev.slotId
              ? {
                  ...s,
                  dayOfWeek: prev.previewDay,
                  startTime: newStart,
                  endTime: newEnd,
                }
              : s
          )
        );
        justDraggedRef.current = true;
        requestAnimationFrame(() => {
          justDraggedRef.current = false;
        });
      }
    }

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragActive, calcPosition]);

  // ─── Ghost position ─────────────────────────────────────────────────────
  useEffect(() => {
    let frame = 0;
    if (!drag?.moved || !gridBodyRef.current) {
      frame = requestAnimationFrame(() => setGhostStyle(null));
      return () => cancelAnimationFrame(frame);
    }

    const gridRect = gridBodyRef.current.getBoundingClientRect();
    const colWidth = (gridRect.width - 60) / 7;

    const nextStyle = {
      left: 60 + drag.previewDay * colWidth + 2,
      top: ((drag.previewStartMin - START_HOUR * 60) / 60) * WIZARD_ROW_HEIGHT,
      width: colWidth - 4,
      height: (drag.durationMin / 60) * WIZARD_ROW_HEIGHT,
    };

    frame = requestAnimationFrame(() => setGhostStyle(nextStyle));
    return () => cancelAnimationFrame(frame);
  }, [drag]);

  // ─── Click handlers ─────────────────────────────────────────────────────

  function handleSlotRemove(id: string) {
    setEditingSlotId(null);
    onChange(slots.filter((s) => s.id !== id));
  }

  function handleSlotClick(slot: CalendarSlot, e: React.MouseEvent) {
    if (justDraggedRef.current) return;
    if ((e.target as HTMLElement).closest("button")) return;

    const el = e.currentTarget as HTMLElement;
    setEditAnchor(el);
    setEditingSlotId(slot.id);
  }

  function handleSlotSave(updated: WizardSlot) {
    onChange(slots.map((s) => (s.id === updated.id ? updated : s)));
    setEditingSlotId(null);
  }

  function handleAddParallelSlot(slot: CalendarSlot, e: React.MouseEvent) {
    e.stopPropagation();
    onChange([
      ...slots,
      {
        id: localId(),
        dayOfWeek: slot.dayOfWeek,
        startTime: slot.startTime,
        endTime: slot.endTime,
        trainerId: defaults?.trainerId ?? null,
        trainerName: defaults?.trainerName ?? null,
        courtName: defaults?.courtName ?? null,
        maxStudents: defaults?.maxStudents ?? 4,
        level: defaults?.level ?? null,
        minAge: defaults?.minAge ?? null,
        maxAge: defaults?.maxAge ?? null,
      },
    ]);
  }

  function handleEmptyClick(dayIndex: number, e: React.MouseEvent<HTMLDivElement>) {
    if (justDraggedRef.current) return;
    if ((e.target as HTMLElement).closest("[data-slot-id]")) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const totalMinutes = START_HOUR * 60 + (y / WIZARD_ROW_HEIGHT) * 60;
    const snappedMinutes = Math.floor(totalMinutes / 30) * 30;

    const clampedStart = Math.max(
      START_HOUR * 60,
      Math.min(snappedMinutes, (END_HOUR - 1) * 60)
    );
    const clampedEnd = Math.min(END_HOUR * 60, clampedStart + 60);

    onChange([
      ...slots,
      {
        id: localId(),
        dayOfWeek: dayIndex,
        startTime: formatTime(clampedStart),
        endTime: formatTime(clampedEnd),
        trainerId: defaults?.trainerId ?? null,
        trainerName: defaults?.trainerName ?? null,
        courtName: defaults?.courtName ?? null,
        maxStudents: defaults?.maxStudents ?? 4,
        level: defaults?.level ?? null,
        minAge: defaults?.minAge ?? null,
        maxAge: defaults?.maxAge ?? null,
      },
    ]);
  }

  // Mobiel: voeg een lesmoment toe aan de gekozen dag. Standaard 17:00–18:00, of
  // aansluitend op het laatste slot van die dag.
  function handleAddSlotMobile(dayIndex: number) {
    const daySlots = slots.filter((s) => s.dayOfWeek === dayIndex);
    const lastEnd = daySlots.reduce(
      (max, s) => Math.max(max, parseTime(s.endTime)),
      0
    );
    const startMin =
      lastEnd > 0 && lastEnd <= END_HOUR * 60 - 60 ? lastEnd : 17 * 60;
    const clampedStart = Math.min(startMin, END_HOUR * 60 - 60);

    onChange([
      ...slots,
      {
        id: localId(),
        dayOfWeek: dayIndex,
        startTime: formatTime(clampedStart),
        endTime: formatTime(clampedStart + 60),
        trainerId: defaults?.trainerId ?? null,
        trainerName: defaults?.trainerName ?? null,
        courtName: defaults?.courtName ?? null,
        maxStudents: defaults?.maxStudents ?? 4,
        level: defaults?.level ?? null,
        minAge: defaults?.minAge ?? null,
        maxAge: defaults?.maxAge ?? null,
      },
    ]);
  }

  function renderMobileDay() {
    const daySlots = slots
      .filter((s) => s.dayOfWeek === selectedDay)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    return (
      <div>
        {/* Dag-tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-2">
          {DAY_NAMES_SHORT.map((label, d) => {
            const count = slots.filter((s) => s.dayOfWeek === d).length;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setSelectedDay(d)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  d === selectedDay
                    ? "bg-tennis-green text-white"
                    : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                {label}
                {count > 0 && (
                  <span
                    className={`rounded-full px-1.5 text-[10px] font-bold ${
                      d === selectedDay
                        ? "bg-white/25 text-white"
                        : "bg-tennis-green/10 text-tennis-green"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Agenda-lijst voor de gekozen dag */}
        <div className="mt-3 space-y-2">
          {daySlots.length === 0 && (
            <p className="rounded-lg border border-dashed border-gray-200 bg-gray-50/60 px-4 py-6 text-center text-sm text-gray-400">
              {t("dayEmpty")}
            </p>
          )}
          {daySlots.map((slot) => (
            <div
              key={slot.id}
              data-slot-id={slot.id}
              onClick={(e) => handleSlotClick(slot as CalendarSlot, e)}
              className={`group relative cursor-pointer overflow-hidden rounded-xl border ${frameClass(slot)}`}
            >
              <WizardSlotCardContent slot={slot} />
              <button
                type="button"
                aria-label={t("removeSlot")}
                title={t("removeSlot")}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSlotRemove(slot.id);
                }}
                className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-md text-gray-500 hover:bg-white/70 hover:text-red-600"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}

          {/* Toevoeg-knop */}
          <button
            type="button"
            onClick={() => handleAddSlotMobile(selectedDay)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 px-4 py-3 text-sm font-semibold text-gray-500 hover:border-tennis-green/40 hover:bg-tennis-green/5 hover:text-tennis-green"
          >
            <Plus size={16} />
            {t("addSlot")}
          </button>
        </div>

        <p className="mt-3 px-1 text-xs text-gray-400">{t("calendarHintMobile")}</p>
      </div>
    );
  }

  // ─── Render ─────────────────────────────────────────────────────────────

  const isDragging = drag?.moved ?? false;

  if (isMobile) {
    return (
      <>
        {renderMobileDay()}
        {editingSlotId &&
          editAnchor &&
          (() => {
            const editingSlot = slots.find((s) => s.id === editingSlotId);
            if (!editingSlot) return null;
            return (
              <SlotEditPopover
                slot={editingSlot}
                anchorRef={editAnchor}
                tennisClubId={tennisClubId}
                asDialog
                onSave={handleSlotSave}
                onClose={() => setEditingSlotId(null)}
              />
            );
          })()}
      </>
    );
  }

  return (
    <>
      <CalendarGrid
        slots={slots}
        gridBodyRef={gridBodyRef}
        slotRightPadding={24}
        rowHeight={WIZARD_ROW_HEIGHT}
        scrollMaxHeight="75vh"
        renderSlot={(calendarSlot, { isNarrow }) => {
          const slot = slots.find((s) => s.id === calendarSlot.id);
          if (!slot) return null;
          return {
            frameClass: frameClass(slot),
            content: <WizardSlotCardContent slot={slot} isNarrow={isNarrow} />,
          };
        }}
        className={isDragging ? "cursor-grabbing" : ""}
        onSlotMouseDown={handleSlotMouseDown}
        onSlotClick={handleSlotClick}
        onSlotRemove={handleSlotRemove}
        renderDayOverlay={(dayIndex) => {
          // Add-parallel buttons for slot clusters
          const daySlots = slots
            .filter((s) => s.dayOfWeek === dayIndex)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          const layout = layoutDaySlots(daySlots);

          // Compute clusters
          const clusters: { slots: CalendarSlot[]; top: number; height: number }[] = [];
          for (const slot of daySlots) {
            const pos = getSlotPosition(slot, START_HOUR, WIZARD_ROW_HEIGHT);
            const last = clusters[clusters.length - 1];
            if (last && pos.top < last.top + last.height) {
              last.slots.push(slot);
              const endY = pos.top + pos.height + 2;
              last.height = Math.max(last.height, endY - last.top);
            } else {
              clusters.push({ slots: [slot], top: pos.top, height: pos.height + 2 });
            }
          }

          return (
            <>
              {/* Click-to-add handler */}
              <div
                className="absolute inset-0 z-0"
                onClick={(e) => handleEmptyClick(dayIndex, e)}
              />

              {/* Dragged slot opacity */}
              {isDragging &&
                daySlots
                  .filter((s) => s.id === drag?.slotId)
                  .map((slot) => {
                    const pos = getSlotPosition(slot, START_HOUR, WIZARD_ROW_HEIGHT);
                    const col = layout.get(slot.id) ?? { colIndex: 0, totalCols: 1 };
                    const colWidthPct = 100 / col.totalCols;
                    return (
                      <div
                        key={`drag-overlay-${slot.id}`}
                        className="absolute bg-white/60 z-20 pointer-events-none"
                        style={{
                          top: pos.top,
                          height: pos.height,
                          left: `calc(${col.colIndex * colWidthPct}% + 1px)`,
                          width: `calc(${colWidthPct}% - 2px)`,
                        }}
                      />
                    );
                  })}

              {/* Add-parallel buttons */}
              {clusters.map((cluster) => (
                <button
                  key={`add-${cluster.slots[0].id}`}
                  type="button"
                  aria-label={t("addParallelSlot")}
                  title={t("addParallelSlot")}
                  data-slot-id="add-parallel"
                  onClick={(e) => handleAddParallelSlot(cluster.slots[0], e)}
                  className="absolute right-0 flex items-center justify-center rounded-md border border-dashed border-gray-200 bg-gray-50/80 text-gray-300 opacity-0 group-hover/day:opacity-100 hover:!border-tennis-green/40 hover:!text-tennis-green hover:!bg-tennis-green/5 transition-all z-10"
                  style={{
                    top: cluster.top,
                    height: cluster.height - 2,
                    width: 22,
                  }}
                >
                  <Plus size={14} strokeWidth={2} />
                  <span className="sr-only">{t("addParallelSlot")}</span>
                </button>
              ))}
            </>
          );
        }}
        renderGridOverlay={() => {
          if (!ghostStyle || !drag) return null;

          const draggedSlot = slots.find((s) => s.id === drag.slotId);
          if (!draggedSlot) return null;

          // Het spoor volgt de slotkaart, met het tijdstip waar het slot terechtkomt.
          const ghostSlot: WizardSlot = {
            ...draggedSlot,
            startTime: formatTime(drag.previewStartMin),
            endTime: formatTime(drag.previewStartMin + drag.durationMin),
          };

          return (
            <div
              data-testid="slot-drag-ghost"
              className={`absolute pointer-events-none z-30 overflow-hidden rounded-lg border opacity-90 shadow-lg ring-2 ring-tennis-green/40 ${frameClass(ghostSlot)}`}
              style={ghostStyle}
            >
              <WizardSlotCardContent slot={ghostSlot} />
            </div>
          );
        }}
      />

      {/* Hint */}
      <p className="text-xs text-gray-400 mt-2 px-1">{t("calendarHint")}</p>

      {/* Edit popover */}
      {editingSlotId &&
        editAnchor &&
        (() => {
          const editingSlot = slots.find((s) => s.id === editingSlotId);
          if (!editingSlot) return null;
          return (
            <SlotEditPopover
              slot={editingSlot}
              anchorRef={editAnchor}
              tennisClubId={tennisClubId}
              onSave={handleSlotSave}
              onClose={() => setEditingSlotId(null)}
            />
          );
        })()}
    </>
  );
}
