"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  applyForeColorInEditor,
  clearSavedCalendarSelection,
  saveCalendarEditorSelection,
  toggleBoldInEditor,
  toolbarPreserveSelection,
} from "@/lib/calendar-editor-format";
import {
  cellFormatToCss,
  compactCalendarHtml,
  htmlToPlainText,
  normalizeCellFormat,
  calendarCellContentHtml,
  sanitizeCalendarHtml,
} from "@/lib/calendar-rich-text";
import { buildCalendarContentFromSchedule } from "@/lib/calendar-schedule-generate";
import { listWorkCategories } from "@/lib/services/categories";
import {
  computeCalendarPrefetchWindow,
  monthKeyFromParts,
} from "@/lib/calendar-prefetch";
import {
  listDailyPlans,
  listDailyPlansInDateRange,
  saveDailyPlan,
} from "@/lib/services/daily-plans";
import { useAuth } from "@/lib/auth-context";
import type {
  DailyPlan,
  DailyPlanCellFormat,
  Project,
  ScheduleItem,
} from "@/lib/types";
import { Button } from "@/components/ui";
import { useInlineSaveFeedback } from "@/components/ui/inline-save-feedback";
import { SiteSaveButton } from "@/components/ui/site-save-button";
import {
  buildMonthGrid,
  singaporeDateKey,
  singaporeYearMonth,
} from "@/lib/utils";
import { SiteSelect } from "./primitives";
import { MonthCalendarFormatToolbar } from "./month-calendar-toolbar";
import {
  peekCalendarRangeCache,
  setCalendarRangeCache,
} from "@/lib/cache/calendar-memory-cache";
import { WorkPrintMonthPicker } from "@/components/work-print/WorkPrintMonthPicker";
import {
  buildCalendarMonthFromDrafts,
  dateRangeForMonthKeys,
  mergeMissingMonthKeys,
} from "@/lib/work-print-pdf/calendar-month-model";

function placeCaretAtEnd(editor: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(editor);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

function setCaretFromPoint(editor: HTMLElement, x: number, y: number): boolean {
  const doc = document;
  if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(x, y);
    if (range && editor.contains(range.startContainer)) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      return true;
    }
  }
  const caretPositionFromPoint = (
    doc as Document & {
      caretPositionFromPoint?: (
        px: number,
        py: number,
      ) => { offsetNode: Node; offset: number } | null;
    }
  ).caretPositionFromPoint;
  if (typeof caretPositionFromPoint === "function") {
    const pos = caretPositionFromPoint(x, y);
    if (pos && editor.contains(pos.offsetNode)) {
      const range = doc.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      return true;
    }
  }
  return false;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type CellDraft = {
  html: string;
  format: DailyPlanCellFormat;
  clientVisible: boolean;
  reminder?: string;
  note?: string;
};

type HistorySnapshot = Record<string, CellDraft>;

function planToDraft(plan: DailyPlan | undefined): CellDraft {
  if (!plan) {
    return {
      html: "",
      format: normalizeCellFormat(null),
      clientVisible: true,
    };
  }
  return {
    html: calendarCellContentHtml(plan),
    format: normalizeCellFormat(plan.cellFormat),
    clientVisible: plan.clientVisible !== false,
    reminder: plan.reminder,
    note: plan.note,
  };
}

function cloneSnapshot(map: Record<string, CellDraft>): HistorySnapshot {
  const out: HistorySnapshot = {};
  for (const [k, v] of Object.entries(map)) {
    out[k] = cloneCellDraft(v);
  }
  return out;
}

function cloneCellDraft(v: CellDraft): CellDraft {
  return { ...v, format: { ...v.format } };
}

type SaveUiState = "saved" | "dirty" | "saving" | "error";

const AUTO_SAVE_MS = 60_000;
const EDIT_DEBOUNCE_MS = 500;

function rangeBetweenKeys(keys: string[], a: string, b: string) {
  const ia = keys.indexOf(a);
  const ib = keys.indexOf(b);
  if (ia < 0 || ib < 0) return [a];
  const start = Math.min(ia, ib);
  const end = Math.max(ia, ib);
  return keys.slice(start, end + 1);
}

export function MonthWorkCalendar({
  project,
  projectId,
  workspaceId,
  stages,
  projectCommenceDate = "",
  projectHandoverDate = "",
  editable = true,
  clientVisibleOnly = false,
  showSectionHeading = false,
  beforeGenerateFromSchedule,
}: {
  project: Pick<Project, "address" | "name">;
  projectId: string;
  workspaceId?: string;
  stages: ScheduleItem[];
  projectCommenceDate?: string;
  projectHandoverDate?: string;
  editable?: boolean;
  clientVisibleOnly?: boolean;
  showSectionHeading?: boolean;
  /** Flush deferred project schedule edits before reading stage dates. */
  beforeGenerateFromSchedule?: () => Promise<void>;
}) {
  const today = singaporeDateKey();
  const initial = singaporeYearMonth();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const { user } = useAuth();
  const [initialLoading, setInitialLoading] = useState(true);
  const [cellMap, setCellMap] = useState<Record<string, CellDraft>>({});
  const [saveUiState, setSaveUiState] = useState<SaveUiState>("saved");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(12);
  const [formatPainter, setFormatPainter] = useState(false);
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const [generating, setGenerating] = useState(false);
  const [printPickerOpen, setPrintPickerOpen] = useState(false);
  const [calendarPrintBusy, setCalendarPrintBusy] = useState(false);
  const clipboardRef = useRef<{ html: string; format: DailyPlanCellFormat } | null>(
    null,
  );
  const editorRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragSelectRef = useRef<{ start: string; active: boolean } | null>(null);
  const editDebounceTimers = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const allCellsRef = useRef<Record<string, CellDraft>>({});
  const cellMapRef = useRef<Record<string, CellDraft>>({});
  const loadedMonthsRef = useRef<Set<string>>(new Set());
  const dirtyRevisionRef = useRef<Map<string, number>>(new Map());
  const dirtyDraftRef = useRef<Map<string, CellDraft>>(new Map());
  const dirtyRevCounterRef = useRef(0);
  const savingRef = useRef(false);
  const fetchGenRef = useRef(0);
  const monthFetchGenRef = useRef<Record<string, number>>({});
  const editingKeyRef = useRef<string | null>(null);
  const pendingEditCaretRef = useRef<{ x: number; y: number } | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const yearMonthRef = useRef({ year: initial.year, month: initial.month });
  const [saveError, setSaveError] = useState("");
  const calendarSaveFeedback = useInlineSaveFeedback();

  const cacheScope = `${user?.uid ?? ""}|${workspaceId ?? ""}|${projectId}|${clientVisibleOnly ? "c" : "s"}`;

  const cells = useMemo(() => buildMonthGrid(year, month), [year, month]);
  const inMonthKeys = useMemo(
    () => cells.filter((c) => c.inMonth).map((c) => c.key),
    [cells],
  );
  const monthLabel = new Date(year, month - 1, 1).toLocaleString("en-SG", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Singapore",
  });

  const sliceMonthView = useCallback((y: number, m: number) => {
    const grid = buildMonthGrid(y, m);
    const view: Record<string, CellDraft> = {};
    for (const cell of grid) {
      if (!cell.inMonth) continue;
      const draft = allCellsRef.current[cell.key];
      if (draft) view[cell.key] = draft;
    }
    return view;
  }, []);

  const applyMonthView = useCallback(
    (y: number, m: number) => {
      const view = sliceMonthView(y, m);
      cellMapRef.current = view;
      setCellMap(view);
    },
    [sliceMonthView],
  );

  const ingestPlans = useCallback(
    (plans: DailyPlan[], { respectDirty }: { respectDirty: boolean }) => {
      const all = { ...allCellsRef.current };
      for (const p of plans) {
        if (
          clientVisibleOnly &&
          !p.items?.length &&
          !p.contentHtml &&
          !p.note
        ) {
          continue;
        }
        if (respectDirty && dirtyDraftRef.current.has(p.date)) continue;
        all[p.date] = planToDraft(p);
      }
      allCellsRef.current = all;
    },
    [clientVisibleOnly],
  );

  const syncSaveUi = useCallback(() => {
    if (savingRef.current) {
      setSaveUiState("saving");
      return;
    }
    if (dirtyDraftRef.current.size > 0) {
      setSaveUiState(saveError ? "error" : "dirty");
      return;
    }
    setSaveUiState("saved");
  }, [saveError]);

  const markDirty = useCallback(
    (key: string, draft: CellDraft) => {
      dirtyRevCounterRef.current += 1;
      const rev = dirtyRevCounterRef.current;
      dirtyRevisionRef.current.set(key, rev);
      dirtyDraftRef.current.set(key, cloneCellDraft(draft));
      allCellsRef.current[key] = cloneCellDraft(draft);
      syncSaveUi();
    },
    [syncSaveUi],
  );

  const cancelEditDebounce = useCallback((key: string) => {
    const t = editDebounceTimers.current[key];
    if (t) {
      clearTimeout(t);
      delete editDebounceTimers.current[key];
    }
  }, []);

  const cancelAllEditDebounces = useCallback(() => {
    for (const key of Object.keys(editDebounceTimers.current)) {
      cancelEditDebounce(key);
    }
  }, [cancelEditDebounce]);

  const scheduleDirtyFinalize = useCallback(
    (key: string) => {
      cancelEditDebounce(key);
      editDebounceTimers.current[key] = setTimeout(() => {
        delete editDebounceTimers.current[key];
        const draft = allCellsRef.current[key];
        if (draft) markDirty(key, draft);
      }, EDIT_DEBOUNCE_MS);
    },
    [cancelEditDebounce, markDirty],
  );

  const saveDirtyDates = useCallback(
    async (options?: { blocking?: boolean }) => {
      if (!editable || savingRef.current) return;
      commitActiveEditorToMemory();
      flushPendingEditDebouncesToDirty();
      const entries = [...dirtyDraftRef.current.entries()];
      if (!entries.length) {
        syncSaveUi();
        return;
      }
      savingRef.current = true;
      syncSaveUi();
      let failed = false;
      for (const [key, draft] of entries) {
        const revAtStart = dirtyRevisionRef.current.get(key);
        if (revAtStart === undefined) continue;
        try {
          await persistCell(key, draft);
          if (dirtyRevisionRef.current.get(key) === revAtStart) {
            dirtyRevisionRef.current.delete(key);
            dirtyDraftRef.current.delete(key);
          }
        } catch {
          failed = true;
        }
      }
      savingRef.current = false;
      if (failed) {
        setSaveUiState("error");
      } else {
        setSaveError("");
        syncSaveUi();
      }
      if (options?.blocking && failed) throw new Error("save failed");
    },
    // commitActiveEditorToMemory + persistCell defined below — eslint satisfied via stable refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editable, syncSaveUi],
  );

  const ensureMonthLoaded = useCallback(
    async (y: number, m: number) => {
      const mk = monthKeyFromParts(y, m);
      if (loadedMonthsRef.current.has(mk)) return;
      loadedMonthsRef.current.add(mk);
      const gen = (monthFetchGenRef.current[mk] = fetchGenRef.current + 1);
      try {
        const plans = await listDailyPlans(projectId, {
          year: y,
          month: m,
          workspaceId,
          clientOnly: clientVisibleOnly,
        });
        if (monthFetchGenRef.current[mk] !== gen) return;
        if (yearMonthRef.current.year !== y || yearMonthRef.current.month !== m) {
          ingestPlans(plans, { respectDirty: true });
          return;
        }
        ingestPlans(plans, { respectDirty: true });
        applyMonthView(y, m);
      } catch (err) {
        loadedMonthsRef.current.delete(mk);
        console.error("[MonthWorkCalendar] month load", mk, err);
      }
    },
    [
      applyMonthView,
      clientVisibleOnly,
      ingestPlans,
      projectId,
      workspaceId,
    ],
  );

  useEffect(() => {
    yearMonthRef.current = { year, month };
  }, [year, month]);

  useEffect(() => {
    cellMapRef.current = cellMap;
  }, [cellMap]);

  useEffect(() => {
    editingKeyRef.current = editingKey;
  }, [editingKey]);

  useLayoutEffect(() => {
    if (!editingKey) return;
    const editor = editorRefs.current[editingKey];
    if (!editor) return;
    if (document.activeElement !== editor) {
      editor.focus({ preventScroll: true });
    }
    const pending = pendingEditCaretRef.current;
    pendingEditCaretRef.current = null;
    if (pending) {
      if (!setCaretFromPoint(editor, pending.x, pending.y)) {
        placeCaretAtEnd(editor);
      }
      saveCalendarEditorSelection(editor);
    }
  }, [editingKey]);

  useEffect(() => {
    let cancelled = false;
    allCellsRef.current = {};
    loadedMonthsRef.current = new Set();
    dirtyRevisionRef.current = new Map();
    dirtyDraftRef.current = new Map();
    fetchGenRef.current += 1;
    const gen = fetchGenRef.current;
    const window = computeCalendarPrefetchWindow({
      projectCommenceDate,
      viewYear: year,
      viewMonth: month,
    });

    (async () => {
      if (!cancelled) {
        setSaveError("");
        setSaveUiState("saved");
      }
      const cached = peekCalendarRangeCache(
        cacheScope,
        window.startDate,
        window.endDate,
      );
      if (cached && !cancelled) {
        ingestPlans(cached.entry.plans, { respectDirty: true });
        for (const mk of cached.entry.monthKeys) {
          loadedMonthsRef.current.add(mk);
        }
        applyMonthView(year, month);
        setInitialLoading(false);
        if (cached.fresh) return;
      } else {
        setInitialLoading(true);
      }
      try {
        const plans = await listDailyPlansInDateRange(projectId, {
          startDate: window.startDate,
          endDate: window.endDate,
          workspaceId,
          clientOnly: clientVisibleOnly,
        });
        if (cancelled || fetchGenRef.current !== gen) return;
        setCalendarRangeCache(cacheScope, {
          plans,
          startDate: window.startDate,
          endDate: window.endDate,
          monthKeys: window.monthKeys,
        });
        ingestPlans(plans, { respectDirty: true });
        for (const mk of window.monthKeys) {
          loadedMonthsRef.current.add(mk);
        }
        applyMonthView(year, month);
      } catch (err) {
        if (!cancelled) console.error("[MonthWorkCalendar] prefetch", err);
      } finally {
        if (!cancelled) setInitialLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset cache on scope / commence only
  }, [cacheScope, projectCommenceDate]);

  useEffect(() => {
    if (!editable) return;
    const id = window.setInterval(() => {
      void saveDirtyDates();
    }, AUTO_SAVE_MS);
    return () => window.clearInterval(id);
  }, [editable, saveDirtyDates, cacheScope]);

  useEffect(() => {
    return () => {
      void saveDirtyDates({ blocking: false });
    };
  }, [saveDirtyDates, cacheScope]);

  useEffect(() => {
    if (!editable) return;
    function onVis() {
      if (document.visibilityState === "hidden") {
        void saveDirtyDates();
      }
    }
    function onPageHide() {
      void saveDirtyDates();
    }
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (dirtyDraftRef.current.size > 0) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [editable, saveDirtyDates]);

  const activeEditorKey = useCallback((): string | null => {
    if (editingKey) return editingKey;
    if (activeKey) return activeKey;
    if (selected.size === 1) return [...selected][0];
    return null;
  }, [editingKey, activeKey, selected]);

  const getActiveEditor = useCallback(() => {
    const key = activeEditorKey();
    return key ? editorRefs.current[key] : null;
  }, [activeEditorKey]);

  useEffect(() => {
    function onSelectionChange() {
      const editor = getActiveEditor();
      if (!editor) return;
      saveCalendarEditorSelection(editor);
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [getActiveEditor]);

  function beforeRichFormat(e: { preventDefault: () => void }) {
    toolbarPreserveSelection(e, getActiveEditor());
  }

  function pushHistory() {
    setUndoStack((prev) => [...prev.slice(-49), cloneSnapshot(cellMap)]);
    setRedoStack([]);
  }

  function applySnapshot(snap: HistorySnapshot) {
    const all = { ...allCellsRef.current, ...snap };
    allCellsRef.current = all;
    const view = sliceMonthView(year, month);
    cellMapRef.current = view;
    setCellMap(view);
    for (const key of Object.keys(snap)) {
      markDirty(key, snap[key]!);
      const editor = editorRefs.current[key];
      if (editor && editingKey !== key) {
        editor.innerHTML = snap[key]?.html || "";
      }
    }
  }

  function undo() {
    if (!undoStack.length) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, cloneSnapshot(cellMap)]);
    setUndoStack((u) => u.slice(0, -1));
    applySnapshot(prev);
  }

  function redo() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, cloneSnapshot(cellMap)]);
    setRedoStack((r) => r.slice(0, -1));
    applySnapshot(next);
  }

  function emptyDraft(): CellDraft {
    return {
      html: "",
      format: normalizeCellFormat(null),
      clientVisible: true,
    };
  }

  function getDraft(key: string): CellDraft {
    return (
      allCellsRef.current[key] ||
      cellMapRef.current[key] ||
      cellMap[key] ||
      emptyDraft()
    );
  }

  function flushPendingEditDebouncesToDirty() {
    for (const key of Object.keys(editDebounceTimers.current)) {
      cancelEditDebounce(key);
      const draft = allCellsRef.current[key];
      if (draft) markDirty(key, draft);
    }
  }

  function commitActiveEditorToMemory() {
    const key = editingKeyRef.current;
    if (!key) return;
    cancelEditDebounce(key);
    const editor = editorRefs.current[key];
    if (editor) {
      const html = sanitizeCalendarHtml(editor.innerHTML);
      const draft = { ...getDraft(key), html };
      allCellsRef.current[key] = cloneCellDraft(draft);
      const view = { ...cellMapRef.current, [key]: draft };
      cellMapRef.current = view;
      setCellMap(view);
      markDirty(key, draft);
    }
    editingKeyRef.current = null;
    setEditingKey(null);
    clearSavedCalendarSelection();
  }

  function keysForCellOps(): string[] {
    const raw = selected.size
      ? [...selected]
      : activeKey
        ? [activeKey]
        : [];
    return raw.filter((k) => inMonthKeys.includes(k));
  }

  function isTextCaretInActiveEditor(): boolean {
    const key = editingKeyRef.current ?? editingKey;
    if (!key) return false;
    const editor = editorRefs.current[key];
    const sel = window.getSelection();
    if (!editor || !sel?.rangeCount) return false;
    return editor.contains(sel.getRangeAt(0).commonAncestorContainer);
  }

  function shouldClearCellsOnDelete(): boolean {
    const keys = keysForCellOps();
    if (keys.length > 1) return true;
    const editing = editingKeyRef.current ?? editingKey;
    if (keys.length === 1 && !(editing && isTextCaretInActiveEditor())) {
      return true;
    }
    return false;
  }

  function handleDeleteKey(e: { preventDefault: () => void }) {
    if (!shouldClearCellsOnDelete()) return;
    e.preventDefault();
    clearCellContent();
  }

  function updateCells(
    keys: string[],
    updater: (draft: CellDraft) => CellDraft,
    recordHistory = true,
  ) {
    if (!keys.length) return;
    if (recordHistory) pushHistory();
    setCellMap((prev) => {
      const next = { ...prev };
      const all = { ...allCellsRef.current };
      for (const key of keys) {
        const draft = updater(getDraft(key));
        next[key] = draft;
        all[key] = cloneCellDraft(draft);
        markDirty(key, draft);
      }
      allCellsRef.current = all;
      cellMapRef.current = next;
      return next;
    });
  }

  async function persistCell(key: string, draft?: CellDraft) {
    if (!editable) return;
    const data = draft || getDraft(key);
    const html = sanitizeCalendarHtml(data.html);
    const isEmpty = !html.trim();
    try {
      await saveDailyPlan({
        projectId,
        date: key,
        contentHtml: isEmpty ? null : html,
        items: isEmpty ? [] : undefined,
        cellFormat: data.format,
        clientVisible: data.clientVisible,
        reminder: data.reminder,
        note: isEmpty ? null : data.note ?? undefined,
        workspaceId,
      });
      setSaveError("");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save calendar changes.";
      console.error("[saveDailyPlan]", key, err);
      setSaveError(message);
      throw err;
    }
  }


  function syncEditorHtml(key: string, html: string) {
    const editor = editorRefs.current[key];
    if (editor && document.activeElement !== editor) {
      editor.innerHTML = html;
    }
  }

  function selectCells(keys: string[], anchor?: string) {
    const set = new Set(keys);
    setSelected(set);
    if (anchor) setAnchorKey(anchor);
    if (keys.length === 1) setActiveKey(keys[0]);
  }

  function focusEditor(key: string) {
    const editor = editorRefs.current[key];
    if (editor) {
      editingKeyRef.current = key;
      setEditingKey(key);
    }
  }

  function exitEditMode(save = true) {
    const key = editingKey;
    if (!key) return;
    const editor = editorRefs.current[key];
    if (editor && document.activeElement === editor) {
      editor.blur();
    }
    if (save) commitActiveEditorToMemory();
    else {
      editingKeyRef.current = null;
      setEditingKey(null);
      clearSavedCalendarSelection();
    }
  }

  function onCellClick(
    key: string,
    inMonth: boolean,
    e: React.MouseEvent,
  ) {
    if (!inMonth) {
      const cell = cells.find((c) => c.key === key);
      if (cell) {
        navigateMonth(cell.date.getFullYear(), cell.date.getMonth() + 1);
      }
      return;
    }
    const editing = editingKeyRef.current ?? editingKey;
    if (editing === key) {
      return;
    }
    if (editing && editing !== key) {
      exitEditMode(true);
    }
    if (!editable) {
      selectCells([key], key);
      return;
    }
    if (e.shiftKey && anchorKey) {
      selectCells(rangeBetweenKeys(inMonthKeys, anchorKey, key), anchorKey);
      gridRef.current?.focus();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      selectCells([...next], key);
      gridRef.current?.focus();
      return;
    }
    selectCells([key], key);
    gridRef.current?.focus();
  }

  function onCellDoubleClick(
    key: string,
    inMonth: boolean,
    e: ReactMouseEvent<HTMLElement>,
  ) {
    if (!inMonth || !editable) return;
    selectCells([key], key);
    pendingEditCaretRef.current = { x: e.clientX, y: e.clientY };
    focusEditor(key);
  }

  function onEditorInput(key: string) {
    const editor = editorRefs.current[key];
    if (!editor) return;
    const html = sanitizeCalendarHtml(editor.innerHTML);
    const draft = { ...getDraft(key), html };
    allCellsRef.current[key] = cloneCellDraft(draft);
    const view = { ...cellMapRef.current, [key]: draft };
    cellMapRef.current = view;
    setCellMap(view);
    scheduleDirtyFinalize(key);
  }

  function applyToSelection(
    fn: (draft: CellDraft, editor?: HTMLDivElement | null) => CellDraft,
    alsoExec?: (editor: HTMLDivElement) => void,
  ) {
    const keys = selected.size ? [...selected] : activeKey ? [activeKey] : [];
    if (!keys.length) return;
    pushHistory();
    updateCells(keys, (d) => fn(d, null), false);
    for (const key of keys) {
      const editor = editorRefs.current[key];
      if (editor) {
        if (alsoExec) {
          editor.focus();
          alsoExec(editor);
        }
        const html = sanitizeCalendarHtml(editor.innerHTML);
        const nextDraft = fn({ ...getDraft(key), html }, editor);
        allCellsRef.current[key] = cloneCellDraft(nextDraft);
        markDirty(key, nextDraft);
        setCellMap((prev) => ({ ...prev, [key]: nextDraft }));
        cellMapRef.current = { ...cellMapRef.current, [key]: nextDraft };
      }
    }
  }

  function runBold() {
    const key = activeEditorKey();
    if (!key) return;
    const editor = editorRefs.current[key];
    if (!editor) return;
    pushHistory();
    toggleBoldInEditor(editor);
    onEditorInput(key);
  }

  function runFontSize(size: number) {
    setFontSize(size);
    applyToSelection((d) => ({
      ...d,
      format: { ...d.format, fontSize: size },
    }));
  }

  function runFontColor(color: string) {
    const key = activeEditorKey();
    if (!key) return;
    const editor = editorRefs.current[key];
    if (!editor) return;
    pushHistory();
    applyForeColorInEditor(editor, color);
    onEditorInput(key);
  }

  function runFillColor(color: string) {
    applyToSelection((d) => ({
      ...d,
      format: { ...d.format, fillColor: color },
    }));
  }

  function runAlign(align: "left" | "center" | "right") {
    applyToSelection((d) => ({
      ...d,
      format: { ...d.format, textAlign: align },
    }));
  }

  function runClearFormatting() {
    applyToSelection((d) => ({
      html: htmlToPlainText(d.html),
      format: normalizeCellFormat(null),
      clientVisible: d.clientVisible,
      reminder: d.reminder,
      note: d.note,
    }));
    const keys = selected.size ? [...selected] : activeKey ? [activeKey] : [];
    for (const key of keys) {
      const editor = editorRefs.current[key];
      if (editor) {
        editor.innerHTML = htmlToPlainText(getDraft(key).html);
      }
    }
  }

  function copyCells() {
    const key = activeKey || [...selected][0];
    if (!key) return;
    const d = getDraft(key);
    clipboardRef.current = {
      html: compactCalendarHtml(d.html),
      format: { ...d.format },
    };
  }

  function pasteCells(plainOnly: boolean) {
    const keys = selected.size ? [...selected] : activeKey ? [activeKey] : [];
    if (!keys.length) return;
    pushHistory();
    const clip = clipboardRef.current;
    void (async () => {
      let html = clip?.html || "";
      if (!plainOnly && typeof navigator !== "undefined" && navigator.clipboard) {
        try {
          const text = await navigator.clipboard.readText();
          if (!clip && text) html = text.replace(/\n/g, "<br/>");
        } catch {
          /* use internal clip */
        }
      }
      if (plainOnly && html) html = htmlToPlainText(html).replace(/\n/g, "<br/>");
      if (html) html = compactCalendarHtml(html);
      const format = clip?.format || normalizeCellFormat(null);
      updateCells(
        keys,
        (d) => ({
          ...d,
          html: html || d.html,
          format: plainOnly ? d.format : { ...format },
        }),
        false,
      );
      for (const key of keys) {
        syncEditorHtml(key, html);
      }
    })();
  }

  function cutCells() {
    copyCells();
    clearCellContent();
  }

  function clearCellContent() {
    const keys = keysForCellOps();
    if (!keys.length) return;
    for (const key of keys) cancelEditDebounce(key);
    pushHistory();
    updateCells(keys, (d) => ({ ...d, html: "" }), false);
    for (const key of keys) {
      syncEditorHtml(key, "");
    }
  }

  function onGridKeyDown(e: ReactKeyboardEvent) {
    const editing = editingKeyRef.current ?? editingKey;

    if (e.key === "Delete") {
      handleDeleteKey(e);
      if (shouldClearCellsOnDelete()) return;
    }

    if (editing) {
      if (
        (e.ctrlKey || e.metaKey) &&
        ["c", "v", "x", "a"].includes(e.key.toLowerCase())
      ) {
        return;
      }
      const editor = editorRefs.current[editing];
      if (!editor) return;
      if (e.key === "Enter" && e.altKey) {
        e.preventDefault();
        document.execCommand("insertLineBreak");
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        exitEditMode(true);
        gridRef.current?.focus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleBoldInEditor(editor);
        onEditorInput(editing);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      selectCells(inMonthKeys, inMonthKeys[0]);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "v") {
      e.preventDefault();
      pasteCells(true);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      e.preventDefault();
      copyCells();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      e.preventDefault();
      pasteCells(false);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
      e.preventDefault();
      cutCells();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      runBold();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }

    if (
      activeKey &&
      !editing &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key.length === 1 &&
      editable
    ) {
      e.preventDefault();
      pushHistory();
      const html = compactCalendarHtml(
        e.key.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
      );
      updateCells([activeKey], (d) => ({ ...d, html }), false);
      syncEditorHtml(activeKey, html);
      focusEditor(activeKey);
      requestAnimationFrame(() => {
        const editor = editorRefs.current[activeKey];
        if (!editor) return;
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      });
      return;
    }

    if (!activeKey) return;
    const idx = inMonthKeys.indexOf(activeKey);
    if (idx < 0) return;
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = Math.min(inMonthKeys.length - 1, idx + 1);
    if (e.key === "ArrowLeft") nextIdx = Math.max(0, idx - 1);
    if (e.key === "ArrowDown") nextIdx = Math.min(inMonthKeys.length - 1, idx + 7);
    if (e.key === "ArrowUp") nextIdx = Math.max(0, idx - 7);
    if (nextIdx !== idx) {
      e.preventDefault();
      const nextKey = inMonthKeys[nextIdx];
      if (e.shiftKey && anchorKey) {
        selectCells(rangeBetweenKeys(inMonthKeys, anchorKey, nextKey), anchorKey);
      } else {
        selectCells([nextKey], nextKey);
      }
      gridRef.current?.focus();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      focusEditor(activeKey);
    }
  }

  async function generateFromSchedule() {
    if (!editable || clientVisibleOnly) return;
    const commence = projectCommenceDate.trim();
    const handover = projectHandoverDate.trim();
    if (!commence || !handover) return;
    setGenerating(true);
    try {
      if (beforeGenerateFromSchedule) {
        await beforeGenerateFromSchedule();
      }
      const categories = await listWorkCategories(workspaceId);
      const entries = buildCalendarContentFromSchedule({
        commenceDate: commence,
        handoverDate: handover,
        stages,
        categories,
      });
      pushHistory();
      const defaultFormat = normalizeCellFormat({
        fontSize: 12,
        textAlign: "left",
        fillColor: null,
      });
      cancelAllEditDebounces();
      const mkSet = new Set<string>();
      for (const entry of entries) {
        const isEmpty = !entry.contentHtml.trim();
        await saveDailyPlan({
          projectId,
          date: entry.date,
          contentHtml: isEmpty ? null : entry.contentHtml,
          items: isEmpty ? [] : undefined,
          note: isEmpty ? null : undefined,
          cellFormat: defaultFormat,
          workspaceId,
        });
        const draft: CellDraft = {
          html: isEmpty ? "" : sanitizeCalendarHtml(entry.contentHtml),
          format: defaultFormat,
          clientVisible: true,
        };
        allCellsRef.current[entry.date] = draft;
        dirtyRevisionRef.current.delete(entry.date);
        dirtyDraftRef.current.delete(entry.date);
        mkSet.add(monthKeyFromParts(
          Number(entry.date.slice(0, 4)),
          Number(entry.date.slice(5, 7)),
        ));
      }
      for (const mk of mkSet) loadedMonthsRef.current.add(mk);
      setSaveError("");
      applyMonthView(year, month);
      syncSaveUi();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not generate calendar.";
      console.error("[generateFromSchedule]", err);
      setSaveError(message);
    } finally {
      setGenerating(false);
    }
  }

  function navigateMonth(nextYear: number, nextMonth: number) {
    commitActiveEditorToMemory();
    flushPendingEditDebouncesToDirty();
    setYear(nextYear);
    setMonth(nextMonth);
    applyMonthView(nextYear, nextMonth);
    void ensureMonthLoaded(nextYear, nextMonth);
    setSelected(new Set());
  }

  function shiftMonth(delta: number) {
    const d = new Date(year, month - 1 + delta, 1);
    navigateMonth(d.getFullYear(), d.getMonth() + 1);
  }

  function goToday() {
    const t = singaporeYearMonth();
    navigateMonth(t.year, t.month);
    selectCells([today], today);
  }

  const collectMonthsForPrint = useCallback(
    async (monthKeys: string[]) => {
      commitActiveEditorToMemory();
      flushPendingEditDebouncesToDirty();
      const sorted = [...monthKeys].sort();
      const missing = mergeMissingMonthKeys(sorted, loadedMonthsRef.current);
      if (missing.length) {
        const { startDate, endDate } = dateRangeForMonthKeys(missing);
        let plans: DailyPlan[];
        try {
          plans = await listDailyPlansInDateRange(projectId, {
            startDate,
            endDate,
            workspaceId,
            clientOnly: clientVisibleOnly,
          });
        } catch {
          throw new Error("Could not load calendar data. Please retry.");
        }
        for (const p of plans) {
          if (dirtyDraftRef.current.has(p.date)) continue;
          if (allCellsRef.current[p.date] !== undefined) continue;
          allCellsRef.current[p.date] = planToDraft(p);
        }
      }
      return sorted.map((key) =>
        buildCalendarMonthFromDrafts(key, allCellsRef.current, {
          clientVisibleOnly,
        }),
      );
    },
    [clientVisibleOnly, projectId, workspaceId],
  );

  async function onGenerateCalendarPdf(monthKeys: string[]) {
    if (calendarPrintBusy) return;
    setCalendarPrintBusy(true);
    try {
      const months = await collectMonthsForPrint(monthKeys);
      const { printWorkCalendarPdf } = await import(
        "@/lib/work-print-pdf/print-work-calendar"
      );
      await printWorkCalendarPdf({ project, months });
      setPrintPickerOpen(false);
    } finally {
      setCalendarPrintBusy(false);
    }
  }

  const toolbarClientVisible =
    selected.size === 1
      ? getDraft([...selected][0]).clientVisible
      : activeKey
        ? getDraft(activeKey).clientVisible
        : true;

  return (
    <div className="site-month-calendar">
      {showSectionHeading ? (
        <div className="site-month-calendar-header">
          <div>
            <h3 className="site-section-title">Monthly work calendar</h3>
            <p className="site-section-desc">
              Asia/Singapore dates. Excel-style cells with rich text. Does not
              change stage status or timeline dates until you click Generate from
              Work Schedule.
            </p>
          </div>
          {editable && !clientVisibleOnly ? (
            <Button
              type="button"
              variant="accent"
              disabled={generating || !projectCommenceDate || !projectHandoverDate}
              onClick={() => void generateFromSchedule()}
            >
              {generating ? "Generating…" : "Generate from Work Schedule"}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="site-month-calendar-toolbar">
        <div className="site-month-calendar-title">
          <SiteSelect
            value={String(month)}
            onChange={(ev) => {
              navigateMonth(year, Number(ev.target.value));
            }}
            aria-label="Month"
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {new Date(2000, i, 1).toLocaleString("en-SG", { month: "long" })}
              </option>
            ))}
          </SiteSelect>
          <SiteSelect
            value={String(year)}
            onChange={(ev) => {
              navigateMonth(Number(ev.target.value), month);
            }}
            aria-label="Year"
          >
            {Array.from({ length: 8 }, (_, i) => year - 3 + i).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SiteSelect>
          <strong>{monthLabel}</strong>
        </div>
        <div className="site-month-calendar-nav">
          <button
            type="button"
            className="site-month-cal-nav-btn site-month-cal-nav-btn--accent"
            disabled={calendarPrintBusy || initialLoading}
            onClick={() => setPrintPickerOpen(true)}
          >
            Print PDF
          </button>
          {editable && !clientVisibleOnly ? (
            <SiteSaveButton
              className="site-month-cal-save-btn"
              disabled={initialLoading}
              state={
                saveUiState === "saving"
                  ? "saving"
                  : saveUiState === "error"
                    ? "error"
                    : "dirty"
              }
              feedback={calendarSaveFeedback}
              onSave={() => {
                void (async () => {
                  if (dirtyDraftRef.current.size === 0) {
                    calendarSaveFeedback.reportNoChanges();
                    return;
                  }
                  calendarSaveFeedback.startSaving();
                  try {
                    await saveDirtyDates({ blocking: true });
                    calendarSaveFeedback.reportSuccess();
                  } catch {
                    calendarSaveFeedback.reportError();
                  }
                })();
              }}
            />
          ) : null}
          <button
            type="button"
            className="site-month-cal-nav-btn site-month-cal-nav-btn--today"
            onClick={goToday}
          >
            Today
          </button>
          <button
            type="button"
            className="site-month-cal-nav-btn site-month-cal-nav-btn--outline"
            onClick={() => shiftMonth(-1)}
          >
            ‹ Previous
          </button>
          <button
            type="button"
            className="site-month-cal-nav-btn site-month-cal-nav-btn--outline"
            onClick={() => shiftMonth(1)}
          >
            Next ›
          </button>
        </div>
      </div>

      {printPickerOpen ? (
        <WorkPrintMonthPicker
          current={monthKeyFromParts(year, month)}
          onCancel={() => {
            if (!calendarPrintBusy) setPrintPickerOpen(false);
          }}
          onPrint={onGenerateCalendarPdf}
        />
      ) : null}

      {saveError ? (
        <p
          className="site-month-calendar-save-error"
          role="alert"
          style={{ color: "var(--site-danger)", fontSize: 13, margin: "0 0 10px" }}
        >
          {saveError}
        </p>
      ) : null}

      {editable ? (
        <MonthCalendarFormatToolbar
          disabled={initialLoading}
          fontSize={fontSize}
          onBeforeRichFormat={beforeRichFormat}
          onFontSize={runFontSize}
          onBold={runBold}
          onFontColor={runFontColor}
          onFillColor={runFillColor}
          onAlign={runAlign}
          onFormatPainter={() => {
            const key = activeKey || [...selected][0];
            if (!key) return;
            const d = getDraft(key);
            clipboardRef.current = { html: d.html, format: { ...d.format } };
            setFormatPainter(true);
          }}
          formatPainterActive={formatPainter}
          onClearFormatting={runClearFormatting}
          onUndo={undo}
          onRedo={redo}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          showClientToggle={!clientVisibleOnly}
          clientVisible={toolbarClientVisible}
          onClientVisible={(v) => {
            const keys = selected.size ? [...selected] : activeKey ? [activeKey] : [];
            if (!keys.length) return;
            updateCells(keys, (d) => ({ ...d, clientVisible: v }));
          }}
        />
      ) : null}

      <div className="site-month-calendar-h-scroll">
      <div
        ref={gridRef}
        className="site-month-grid site-month-grid--excel"
        tabIndex={0}
        onKeyDown={onGridKeyDown}
      >
        {WEEKDAYS.map((d) => (
          <div key={d} className="site-month-weekday">
            {d}
          </div>
        ))}
        {cells.map((cell) => {
          const draft = getDraft(cell.key);
          const isToday = cell.key === today;
          const isSelected = selected.has(cell.key);
          const style = cellFormatToCss(draft.format);
          const customFill = draft.format.fillColor?.trim() || "";
          const hasContent = Boolean(draft.html && htmlToPlainText(draft.html));
          return (
            <div
              key={cell.key}
              className="site-month-day"
              data-in-month={cell.inMonth}
              data-today={isToday}
              data-selected={isSelected}
              data-has-plan={hasContent}
              data-custom-fill={Boolean(customFill)}
              style={
                customFill ? { backgroundColor: customFill } : undefined
              }
              onMouseDown={(e) => {
                if (!cell.inMonth || !editable) return;
                if (e.button !== 0) return;
                const editing = editingKeyRef.current;
                if (
                  editing === cell.key &&
                  (e.target as HTMLElement).closest?.(".site-month-day-editor")
                ) {
                  dragSelectRef.current = null;
                  return;
                }
                dragSelectRef.current = { start: cell.key, active: true };
                if (!e.shiftKey && !(e.ctrlKey || e.metaKey)) {
                  selectCells([cell.key], cell.key);
                }
              }}
              onMouseEnter={() => {
                const drag = dragSelectRef.current;
                if (!drag?.active || !editable) return;
                selectCells(
                  rangeBetweenKeys(
                    cells.map((c) => c.key),
                    drag.start,
                    cell.key,
                  ),
                  drag.start,
                );
              }}
              onMouseUp={() => {
                dragSelectRef.current = null;
              }}
              onClick={(e) => onCellClick(cell.key, cell.inMonth, e)}
              onDoubleClick={(e) => onCellDoubleClick(cell.key, cell.inMonth, e)}
            >
              <span className="site-month-day-num">{cell.day}</span>
              <div
                ref={(el) => {
                  editorRefs.current[cell.key] = el;
                  if (el && el.innerHTML !== draft.html && editingKey !== cell.key) {
                    el.innerHTML = draft.html;
                  }
                }}
                className="site-month-day-editor"
                data-editing={editingKey === cell.key ? "true" : "false"}
                contentEditable={editable && cell.inMonth && editingKey === cell.key}
                suppressContentEditableWarning
                style={{
                  textAlign: style.textAlign,
                  fontSize: style.fontSize,
                }}
                onFocus={() => {
                  setActiveKey(cell.key);
                  if (formatPainter && clipboardRef.current) {
                    pushHistory();
                    const f = clipboardRef.current.format;
                    setCellMap((prev) => ({
                      ...prev,
                      [cell.key]: {
                        ...getDraft(cell.key),
                        format: { ...f },
                      },
                    }));
                    setFormatPainter(false);
                    markDirty(cell.key, getDraft(cell.key));
                  }
                }}
                onBlur={() => {
                  if (editingKey === cell.key) {
                    commitActiveEditorToMemory();
                  }
                }}
                onInput={() => onEditorInput(cell.key)}
                onMouseUp={() =>
                  saveCalendarEditorSelection(editorRefs.current[cell.key])
                }
                onKeyUp={() =>
                  saveCalendarEditorSelection(editorRefs.current[cell.key])
                }
                onKeyDown={(e) => {
                  if (editingKeyRef.current !== cell.key) return;
                  if (e.key === "Delete") {
                    handleDeleteKey(e);
                    return;
                  }
                  const gridShortcut =
                    (e.key === "Enter" && !e.shiftKey) ||
                    ((e.ctrlKey || e.metaKey) &&
                      ["b", "z", "y", "c", "v", "x", "a"].includes(
                        e.key.toLowerCase(),
                      ));
                  if (!gridShortcut) {
                    e.stopPropagation();
                  }
                }}
                onPaste={(e) => {
                  const html = e.clipboardData.getData("text/html");
                  const text = e.clipboardData.getData("text/plain");
                  e.preventDefault();
                  const insert = html
                    ? compactCalendarHtml(html)
                    : compactCalendarHtml(
                        text.replace(/\n/g, "<br/>"),
                      );
                  document.execCommand("insertHTML", false, insert);
                  onEditorInput(cell.key);
                }}
              />
            </div>
          );
        })}
      </div>
      </div>

      {initialLoading ? (
        <p className="site-3d-empty" style={{ marginTop: 10 }}>
          Loading calendar…
        </p>
      ) : null}
    </div>
  );
}