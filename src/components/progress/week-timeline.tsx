"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import {
  COMMON_STAGE_OPTIONS,
  DEFAULT_STAGE_BAR_COLOR,
  STAGE_BAR_COLORS,
  STAGE_BAR_COLOR_SWATCHES,
} from "@/lib/constants";
import { newClientDraftScheduleStageId } from "@/lib/schedule-persist-draft";
import {
  createScheduleItem,
  deleteScheduleItem,
  listSchedule,
  reorderStages,
  setAllBarColors,
  updateScheduleItem,
} from "@/lib/services/schedule";
import {
  findMatchingExistingName,
  isStageNameTaken,
  suggestNumberedStageName,
} from "@/lib/stage-name-duplicate";
import { ConfirmDialog } from "@/components/ui";
import type { Project, ScheduleItem } from "@/lib/types";
import {
  dateKeyFromWeekEnd,
  dateKeyFromWeekIndex,
  formatDate,
  getTimelineOrigin,
  getTimelineWeekCount,
  weekIndexFromOrigin,
} from "@/lib/utils";

/** Bars without a saved barColor keep showing the original default grey. */
function barColorFor(stage: ScheduleItem) {
  return stage.barColor || DEFAULT_STAGE_BAR_COLOR;
}

const CUSTOM_VALUE = "__custom__";

type DragMode = "move" | "resize-start" | "resize-end";

type DragState = {
  stageId: string;
  mode: DragMode;
  startX: number;
  startY: number;
  originStart: number;
  originEnd: number;
  trackWidth: number;
  weekCount: number;
  maxWeekIndex: number;
  moved: boolean;
  captureEl: HTMLElement | null;
  pointerId: number;
};

type Range = { start: number; end: number };

function stageRange(
  origin: string,
  stage: ScheduleItem,
  weekCount: number,
): Range {
  const start =
    weekIndexFromOrigin(origin, stage.plannedStartDate, weekCount) ??
    weekIndexFromOrigin(origin, stage.actualStartDate, weekCount) ??
    0;
  const endRaw =
    weekIndexFromOrigin(origin, stage.plannedEndDate, weekCount) ??
    weekIndexFromOrigin(origin, stage.actualEndDate, weekCount) ??
    start;
  return { start, end: Math.max(start, endRaw) };
}

export function WeekTimeline({
  project,
  stages,
  editable = false,
  deferWrites = false,
  onChanged,
}: {
  project: Project;
  stages: ScheduleItem[];
  editable?: boolean;
  /** When true, timeline edits stay local until parent Save flushes. */
  deferWrites?: boolean;
  onChanged?: (stages: ScheduleItem[]) => void;
}) {
  const workspaceId = project.workspaceId || project.companyId;
  const [localStages, setLocalStages] = useState(stages);
  const [customEditingId, setCustomEditingId] = useState<string | null>(null);
  const [customName, setCustomName] = useState("");
  const [customNameError, setCustomNameError] = useState("");
  const [duplicateDialog, setDuplicateDialog] = useState<{
    stage: ScheduleItem;
    enteredName: string;
    existingLabel: string;
    suggestedName: string;
  } | null>(null);
  const customInputRef = useRef<HTMLInputElement | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const [applyingAllColor, setApplyingAllColor] = useState(false);
  const [dragRowId, setDragRowId] = useState<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const liveRangeRef = useRef<Record<string, Range>>({});
  const [liveRange, setLiveRange] = useState<Record<string, Range>>({});
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLocalStages(stages);
  }, [stages]);

  useEffect(() => {
    if (!customEditingId) return;
    const id = requestAnimationFrame(() => {
      const el = customInputRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
    return () => cancelAnimationFrame(id);
  }, [customEditingId]);

  useEffect(() => {
    if (!colorPickerId) return;
    function onDocPointerDown(e: PointerEvent) {
      const root = rootRef.current;
      if (!root) return;
      const target = e.target as Node;
      if (root.contains(target)) {
        const el = target as HTMLElement;
        if (
          el.closest(".site-week-timeline-color-pop") ||
          el.closest(".site-week-timeline-bar")
        ) {
          return;
        }
      }
      setColorPickerId(null);
    }
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [colorPickerId]);

  const origin = useMemo(
    () => getTimelineOrigin(project, localStages),
    [project, localStages],
  );
  const weekCount = useMemo(
    () => getTimelineWeekCount(project, localStages),
    [
      project.startDate,
      project.forecastCompletionDate,
      project.contractCompletionDate,
      localStages,
      origin,
      project,
    ],
  );
  const maxWeekIndex = weekCount - 1;
  const weekIndexes = useMemo(
    () => Array.from({ length: weekCount }, (_, i) => i),
    [weekCount],
  );

  const publishLocal = useCallback(
    (next: ScheduleItem[]) => {
      setLocalStages(next);
      onChanged?.(next);
    },
    [onChanged],
  );

  const refresh = useCallback(async () => {
    const next = await listSchedule(project.id, { workspaceId });
    publishLocal(next);
  }, [project.id, workspaceId, publishLocal]);

  function setRangeFor(stageId: string, range: Range | null) {
    if (!range) {
      delete liveRangeRef.current[stageId];
    } else {
      liveRangeRef.current[stageId] = range;
    }
    setLiveRange({ ...liveRangeRef.current });
  }

  async function addStageRow() {
    if (!editable || adding) return;
    setAdding(true);
    try {
      const used = new Set(localStages.map((s) => s.name.toLowerCase()));
      const preset = COMMON_STAGE_OPTIONS.find(
        (name) => !used.has(name.toLowerCase()),
      );
      const name = preset || `Custom stage ${localStages.length + 1}`;
      const plannedStartDate = dateKeyFromWeekIndex(origin, 0, weekCount);
      const plannedEndDate = dateKeyFromWeekEnd(origin, 0, weekCount);
      const barColor =
        STAGE_BAR_COLORS[localStages.length % STAGE_BAR_COLORS.length].value;
      if (deferWrites) {
        const now = new Date().toISOString();
        const ws = workspaceId || project.workspaceId || project.companyId || "";
        const row: ScheduleItem = {
          id: newClientDraftScheduleStageId(),
          projectId: project.id,
          companyId: ws,
          name,
          source: preset ? "preset" : "custom",
          plannedStartDate,
          plannedEndDate,
          status: "not_started",
          barColor,
          clientVisible: true,
          sortOrder: localStages.length,
          createdAt: now,
          updatedAt: now,
        };
        publishLocal([...localStages, row]);
        return;
      }
      await createScheduleItem(
        project.id,
        {
          name,
          source: preset ? "preset" : "custom",
          plannedStartDate,
          plannedEndDate,
          status: "not_started",
          barColor,
          sortOrder: localStages.length,
        },
        workspaceId,
      );
      await refresh();
    } finally {
      setAdding(false);
    }
  }

  async function setBarColor(stage: ScheduleItem, barColor: string) {
    setSavingId(stage.id);
    try {
      const next = localStages.map((s) =>
        s.id === stage.id ? { ...s, barColor } : s,
      );
      if (deferWrites) {
        publishLocal(next);
        setColorPickerId(null);
        return;
      }
      await updateScheduleItem(
        project.id,
        stage.id,
        { barColor },
        workspaceId,
      );
      publishLocal(next);
      setColorPickerId(null);
      await refresh();
    } finally {
      setSavingId(null);
    }
  }

  async function applyColorToAll(barColor: string) {
    if (!localStages.length) return;
    setApplyingAllColor(true);
    try {
      const next = localStages.map((s) => ({ ...s, barColor }));
      if (deferWrites) {
        publishLocal(next);
        setColorPickerId(null);
        return;
      }
      await setAllBarColors(
        project.id,
        localStages.map((s) => s.id),
        barColor,
        workspaceId,
      );
      publishLocal(next);
      setColorPickerId(null);
      await refresh();
    } finally {
      setApplyingAllColor(false);
    }
  }

  async function persistStageName(stage: ScheduleItem, rawName: string) {
    const others = localStages
      .filter((s) => s.id !== stage.id)
      .map((s) => s.name);
    let name = rawName.trim();
    if (isStageNameTaken(name, others)) {
      name = suggestNumberedStageName(name, others);
    }
    if (!name || name === stage.name) return;
    setSavingId(stage.id);
    try {
      const isPreset = (COMMON_STAGE_OPTIONS as readonly string[]).includes(
        name,
      );
      const next = localStages.map((s) =>
        s.id === stage.id
          ? {
              ...s,
              name,
              source: (isPreset ? "preset" : "custom") as
                | "preset"
                | "custom",
            }
          : s,
      );
      if (deferWrites) {
        publishLocal(next);
        return;
      }
      await updateScheduleItem(
        project.id,
        stage.id,
        {
          name,
          source: isPreset ? "preset" : "custom",
        },
        workspaceId,
      );
      await refresh();
    } finally {
      setSavingId(null);
    }
  }

  async function renameStage(stage: ScheduleItem, nextName: string) {
    const name = nextName.trim();
    if (!name || name === stage.name) return;
    const others = localStages
      .filter((s) => s.id !== stage.id)
      .map((s) => s.name);
    if (isStageNameTaken(name, others)) return;
    await persistStageName(stage, name);
  }

  async function commitCustomStageName(stage: ScheduleItem) {
    const name = customName.trim();
    if (!name) {
      setCustomNameError("Enter a stage name.");
      return;
    }
    setCustomNameError("");
    if (name === stage.name) {
      setCustomEditingId(null);
      return;
    }
    const others = localStages
      .filter((s) => s.id !== stage.id)
      .map((s) => s.name);
    if (!isStageNameTaken(name, others)) {
      await persistStageName(stage, name);
      setCustomEditingId(null);
      return;
    }
    const existingLabel =
      findMatchingExistingName(name, others) ??
      name;
    const suggestedName = suggestNumberedStageName(name, others);
    setDuplicateDialog({
      stage,
      enteredName: name,
      existingLabel,
      suggestedName,
    });
  }

  function cancelCustomStageEdit() {
    setCustomEditingId(null);
    setCustomName("");
    setCustomNameError("");
  }

  function resumeCustomNameEdit() {
    setDuplicateDialog(null);
    requestAnimationFrame(() => {
      const el = customInputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    });
  }

  async function confirmDuplicateStageName() {
    if (!duplicateDialog) return;
    const { stage, suggestedName } = duplicateDialog;
    setDuplicateDialog(null);
    await persistStageName(stage, suggestedName);
    setCustomEditingId(null);
    setCustomName("");
    setCustomNameError("");
  }

  async function applyOrder(next: ScheduleItem[]) {
    if (deferWrites) {
      publishLocal(next);
      return;
    }
    publishLocal(next);
    await reorderStages(
      project.id,
      next.map((s) => s.id),
      workspaceId,
    );
    await refresh();
  }

  async function moveStage(id: string, direction: -1 | 1) {
    const index = localStages.findIndex((s) => s.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= localStages.length) return;
    const next = [...localStages];
    const [row] = next.splice(index, 1);
    next.splice(target, 0, row);
    await applyOrder(next);
  }

  async function onDropOnRow(targetId: string) {
    const sourceId = dragRowId;
    setDragRowId(null);
    if (!sourceId || sourceId === targetId) return;
    const from = localStages.findIndex((s) => s.id === sourceId);
    const to = localStages.findIndex((s) => s.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...localStages];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    await applyOrder(next);
  }

  async function deleteStage(stage: ScheduleItem) {
    if (!editable) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Delete "${stage.name}"? This cannot be undone.`)
    ) {
      return;
    }
    setSavingId(stage.id);
    try {
      if (deferWrites) {
        publishLocal(localStages.filter((s) => s.id !== stage.id));
        return;
      }
      await deleteScheduleItem(project.id, stage.id, workspaceId);
      await refresh();
    } finally {
      setSavingId(null);
    }
  }

  async function persistRange(stageId: string, start: number, end: number) {
    const plannedStartDate = dateKeyFromWeekIndex(origin, start, weekCount);
    const plannedEndDate = dateKeyFromWeekEnd(origin, end, weekCount);
    setSavingId(stageId);
    try {
      const next = localStages.map((s) =>
        s.id === stageId ? { ...s, plannedStartDate, plannedEndDate } : s,
      );
      if (deferWrites) {
        publishLocal(next);
        return;
      }
      await updateScheduleItem(
        project.id,
        stageId,
        {
          plannedStartDate,
          plannedEndDate,
        },
        workspaceId,
      );
      publishLocal(next);
      await refresh();
    } finally {
      setSavingId(null);
      setRangeFor(stageId, null);
    }
  }

  function weekFromPointer(
    track: HTMLElement,
    clientX: number,
    totalWeeks: number,
    maxIndex: number,
  ) {
    const rect = track.getBoundingClientRect();
    const x = Math.min(Math.max(clientX - rect.left, 0), rect.width - 0.001);
    return Math.min(
      maxIndex,
      Math.max(0, Math.floor((x / rect.width) * totalWeeks)),
    );
  }

  function onBarPointerDown(
    e: ReactPointerEvent<Element>,
    stage: ScheduleItem,
    mode: DragMode,
  ) {
    if (!editable) return;
    const track = (e.currentTarget as HTMLElement).closest(
      ".site-week-timeline-track",
    ) as HTMLElement | null;
    if (!track) return;
    e.stopPropagation();
    const { start, end } = stageRange(origin, stage, weekCount);
    if (mode === "move") {
      setColorPickerId(null);
    }
    dragRef.current = {
      stageId: stage.id,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      originStart: start,
      originEnd: end,
      trackWidth: track.getBoundingClientRect().width || 1,
      weekCount,
      maxWeekIndex,
      moved: false,
      captureEl: e.currentTarget as HTMLElement,
      pointerId: e.pointerId,
    };
    setRangeFor(stage.id, { start, end });
  }

  function onBarPointerMove(e: ReactPointerEvent<Element>) {
    const drag = dragRef.current;
    if (!drag) return;
    const track = (e.currentTarget as HTMLElement).closest(
      ".site-week-timeline-track",
    ) as HTMLElement | null;
    if (!track) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);
    if (!drag.moved) {
      if (dist <= 6) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        dragRef.current = null;
        setRangeFor(drag.stageId, null);
        return;
      }
      drag.moved = true;
      if (drag.captureEl) {
        try {
          drag.captureEl.setPointerCapture(drag.pointerId);
        } catch {
          /* ignore */
        }
      }
      e.preventDefault();
    }

    const week = weekFromPointer(
      track,
      e.clientX,
      drag.weekCount,
      drag.maxWeekIndex,
    );
    let start = drag.originStart;
    let end = drag.originEnd;

    if (drag.mode === "resize-start") {
      start = Math.min(week, end);
    } else if (drag.mode === "resize-end") {
      end = Math.max(week, start);
    } else {
      const deltaWeeks = Math.round(
        ((e.clientX - drag.startX) / drag.trackWidth) * drag.weekCount,
      );
      const span = drag.originEnd - drag.originStart;
      start = drag.originStart + deltaWeeks;
      end = start + span;
      if (start < 0) {
        end -= start;
        start = 0;
      }
      if (end > drag.maxWeekIndex) {
        start -= end - drag.maxWeekIndex;
        end = drag.maxWeekIndex;
      }
      start = Math.max(0, start);
      end = Math.min(drag.maxWeekIndex, end);
    }

    setRangeFor(drag.stageId, { start, end });
  }

  async function onBarPointerUp(e: ReactPointerEvent<Element>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    try {
      const el = drag.captureEl || (e.currentTarget as HTMLElement);
      el.releasePointerCapture(drag.pointerId);
    } catch {
      /* ignore */
    }
    const range = liveRangeRef.current[drag.stageId];
    if (!range) return;

    const unchanged =
      range.start === drag.originStart && range.end === drag.originEnd;

    if (unchanged) {
      setRangeFor(drag.stageId, null);
      if (drag.mode === "move" && !drag.moved) {
        setColorPickerId((id) =>
          id === drag.stageId ? null : drag.stageId,
        );
      }
      return;
    }
    setColorPickerId(null);
    await persistRange(drag.stageId, range.start, range.end);
  }

  return (
    <div
      className="site-week-timeline"
      ref={rootRef}
      style={{ ["--timeline-weeks" as string]: String(weekCount) }}
    >
      {editable ? (
        <p className="site-week-timeline-hint">
          Add stages as needed. Drag bars to move/resize; click a bar to change
          its color.
        </p>
      ) : null}

      <div className="site-week-timeline-h-scroll">
        <div className="site-week-timeline-canvas">
          <div className="site-week-timeline-header">
            <div className="site-week-timeline-name-spacer" aria-hidden />
            <div className="site-week-timeline-header-weeks">
              {weekIndexes.map((weekIndex) => (
                <div key={weekIndex} className="site-week-timeline-col-label">
                  <span>Week {weekIndex + 1}</span>
                  <span className="site-week-timeline-col-range">
                    {formatDate(
                      dateKeyFromWeekIndex(origin, weekIndex, weekCount),
                      "d MMM",
                    )}
                    {" – "}
                    {formatDate(
                      dateKeyFromWeekEnd(origin, weekIndex, weekCount),
                      "d MMM",
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>

      {!localStages.length ? (
        <div className="site-empty" style={{ marginTop: 12 }}>
          <strong>No stages yet</strong>
          <p style={{ marginTop: 8 }}>
            Add stages one by one — there is no fixed limit.
          </p>
          {editable ? (
            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="site-btn site-btn-accent"
                onClick={() => void addStageRow()}
                disabled={adding}
              >
                {adding ? "Adding…" : "+ Add stage"}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="site-week-timeline-body">
          {localStages.map((stage, rowIndex) => {
            const base = stageRange(origin, stage, weekCount);
            const range = liveRange[stage.id] || base;
            const span = range.end - range.start + 1;
            const popBelow = rowIndex < 2;
            const usedNames = new Set(
              localStages
                .filter((s) => s.id !== stage.id)
                .map((s) => s.name.toLowerCase()),
            );
            const selectOptions = COMMON_STAGE_OPTIONS.filter(
              (name) => !usedNames.has(name.toLowerCase()),
            );
            const nameInPresets = (
              COMMON_STAGE_OPTIONS as readonly string[]
            ).includes(stage.name);
            const selectValue =
              customEditingId === stage.id
                ? CUSTOM_VALUE
                : nameInPresets
                  ? stage.name
                  : CUSTOM_VALUE;

            return (
              <div
                key={stage.id}
                className="site-week-timeline-row"
                data-row-dragging={dragRowId === stage.id}
                onDragOver={
                  editable ? (e: ReactDragEvent) => e.preventDefault() : undefined
                }
                onDrop={editable ? () => void onDropOnRow(stage.id) : undefined}
              >
                <div className="site-week-timeline-name">
                  {editable ? (
                    <>
                      <div className="site-week-timeline-name-row">
                        <div className="site-week-timeline-name-controls">
                          <span
                            className="site-week-timeline-drag-handle"
                            draggable
                            onDragStart={(e: ReactDragEvent) => {
                              e.stopPropagation();
                              setDragRowId(stage.id);
                            }}
                            onDragEnd={() => setDragRowId(null)}
                            title="Drag to reorder"
                            aria-label="Drag to reorder"
                          >
                            <GripVertical size={12} />
                          </span>
                          <button
                            type="button"
                            className="site-week-timeline-icon-btn"
                            onClick={() => void moveStage(stage.id, -1)}
                            disabled={rowIndex === 0 || savingId === stage.id}
                            title="Move up"
                            aria-label="Move up"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            className="site-week-timeline-icon-btn"
                            onClick={() => void moveStage(stage.id, 1)}
                            disabled={
                              rowIndex === localStages.length - 1 ||
                              savingId === stage.id
                            }
                            title="Move down"
                            aria-label="Move down"
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            className="site-week-timeline-icon-btn site-week-timeline-icon-btn-danger"
                            onClick={() => void deleteStage(stage)}
                            disabled={savingId === stage.id}
                            title="Delete stage"
                            aria-label="Delete stage"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        <select
                          className="site-week-timeline-select"
                          value={selectValue}
                          disabled={savingId === stage.id}
                          onChange={(e) => {
                            const value = e.target.value;
                            if (value === CUSTOM_VALUE) {
                              setCustomNameError("");
                              setCustomEditingId(stage.id);
                              setCustomName(nameInPresets ? "" : stage.name);
                              return;
                            }
                            setCustomEditingId(null);
                            void renameStage(stage, value);
                          }}
                          aria-label="Stage"
                        >
                          {!nameInPresets && customEditingId !== stage.id ? (
                            <option value={CUSTOM_VALUE}>{stage.name}</option>
                          ) : null}
                          {selectOptions.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                          <option value={CUSTOM_VALUE}>Custom stage…</option>
                        </select>
                      </div>
                      {customEditingId === stage.id ? (
                        <div className="site-week-timeline-custom">
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <input
                              ref={
                                customEditingId === stage.id
                                  ? customInputRef
                                  : undefined
                              }
                              className="site-input"
                              value={customName}
                              placeholder="Custom stage name"
                              aria-invalid={Boolean(customNameError)}
                              onChange={(e) => {
                                setCustomName(e.target.value);
                                if (customNameError) setCustomNameError("");
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  e.preventDefault();
                                  cancelCustomStageEdit();
                                  return;
                                }
                                if (
                                  e.key === "Enter" &&
                                  !e.nativeEvent.isComposing
                                ) {
                                  e.preventDefault();
                                  void commitCustomStageName(stage);
                                }
                              }}
                            />
                            {customNameError ? (
                              <p
                                className="site-week-timeline-custom-error"
                                role="alert"
                              >
                                {customNameError}
                              </p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            className="site-chip"
                            onClick={() => void commitCustomStageName(stage)}
                          >
                            Save
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    stage.name
                  )}
                </div>

                <div className="site-week-timeline-track" data-editable={editable}>
                  <div
                    className="site-week-timeline-bar"
                    data-editable={editable}
                    data-dragging={Boolean(liveRange[stage.id])}
                    data-color-open={colorPickerId === stage.id}
                    style={{
                      gridColumn: `${range.start + 1} / span ${span}`,
                      background: barColorFor(stage),
                    }}
                    title={`${stage.name} · Week ${range.start + 1}–${range.end + 1}. Click to change color.`}
                    onPointerDown={
                      editable
                        ? (e) => onBarPointerDown(e, stage, "move")
                        : undefined
                    }
                    onPointerMove={editable ? onBarPointerMove : undefined}
                    onPointerUp={editable ? onBarPointerUp : undefined}
                    onPointerCancel={editable ? onBarPointerUp : undefined}
                  >
                    {editable ? (
                      <>
                        <span
                          className="site-week-timeline-handle site-week-timeline-handle-start"
                          onPointerDown={(e) =>
                            onBarPointerDown(e, stage, "resize-start")
                          }
                          aria-label="Resize start"
                        />
                        <span
                          className="site-week-timeline-handle site-week-timeline-handle-end"
                          onPointerDown={(e) =>
                            onBarPointerDown(e, stage, "resize-end")
                          }
                          aria-label="Resize end"
                        />
                      </>
                    ) : null}
                    {editable && colorPickerId === stage.id ? (
                      <div
                        className="site-week-timeline-color-pop"
                        data-placement={popBelow ? "below" : "above"}
                        onPointerDown={(e) => e.stopPropagation()}
                        role="dialog"
                        aria-label="Bar color"
                      >
                        <span className="site-week-timeline-color-pop-label">
                          Color
                        </span>
                        <div className="site-week-timeline-color-pop-swatches">
                          {STAGE_BAR_COLOR_SWATCHES.map((swatch) => {
                            const active = barColorFor(stage) === swatch.value;
                            return (
                              <button
                                key={swatch.id}
                                type="button"
                                className="site-day-work-swatch"
                                data-active={active}
                                style={{ background: swatch.value }}
                                title={swatch.label}
                                aria-label={swatch.label}
                                aria-pressed={active}
                                disabled={savingId === stage.id || applyingAllColor}
                                onClick={() =>
                                  void setBarColor(stage, swatch.value)
                                }
                              />
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          className="site-chip site-week-timeline-color-pop-apply-all"
                          disabled={savingId === stage.id || applyingAllColor}
                          onClick={() =>
                            void applyColorToAll(barColorFor(stage))
                          }
                        >
                          {applyingAllColor
                            ? "Applying to all bars…"
                            : "Apply to all bars"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
          {editable ? (
            <div className="site-week-timeline-add-row">
              <button
                type="button"
                className="site-day-work-add"
                onClick={() => void addStageRow()}
                disabled={adding}
              >
                {adding ? "Adding…" : "+ Add stage"}
              </button>
            </div>
          ) : null}
        </div>
      )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(duplicateDialog)}
        title="Stage already exists"
        description={
          duplicateDialog ? (
            <>
              A stage named &ldquo;{duplicateDialog.existingLabel}&rdquo; already
              exists.
              <br />
              <br />
              Would you like to create another stage as &ldquo;
              {duplicateDialog.suggestedName}&rdquo;?
            </>
          ) : null
        }
        cancelLabel="Edit name"
        confirmLabel="Create anyway"
        busy={Boolean(
          duplicateDialog && savingId === duplicateDialog.stage.id,
        )}
        onCancel={resumeCustomNameEdit}
        onConfirm={() => void confirmDuplicateStageName()}
      />
    </div>
  );
}
