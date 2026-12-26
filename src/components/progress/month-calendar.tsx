"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  applyForeColorInEditor,
  saveCalendarEditorSelection,
  toggleBoldInEditor,
  toolbarPreserveSelection,
} from "@/lib/calendar-editor-format";
import {
  cellFormatToCss,
  htmlToPlainText,
  normalizeCellFormat,
  planContentHtml,
  sanitizeCalendarHtml,
} from "@/lib/calendar-rich-text";
import { listDailyPlans, saveDailyPlan } from "@/lib/services/daily-plans";
import type { DailyPlan, DailyPlanCellFormat, ScheduleItem } from "@/lib/types";
import {
  buildMonthGrid,
  singaporeDateKey,
  singaporeYearMonth,
} from "@/lib/utils";
import { SiteButton, SiteSelect } from "./primitives";
import { MonthCalendarFormatToolbar } from "./month-calendar-toolbar";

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
    html: planContentHtml(plan),
    format: normalizeCellFormat(plan.cellFormat),
    clientVisible: plan.clientVisible !== false,
    reminder: plan.reminder,
    note: plan.note,
  };
}

function cloneSnapshot(map: Record<string, CellDraft>): HistorySnapshot {
  const out: HistorySnapshot = {};
  for (const [k, v] of Object.entries(map)) {
    out[k] = {
      ...v,
      format: { ...v.format },
    };
  }
  return out;
}

function rangeBetweenKeys(keys: string[], a: string, b: string) {
  const ia = keys.indexOf(a);
  const ib = keys.indexOf(b);
  if (ia < 0 || ib < 0) return [a];
  const start = Math.min(ia, ib);
  const end = Math.max(ia, ib);
  return keys.slice(start, end + 1);
}

export function MonthWorkCalendar({
  projectId,
  workspaceId,
  stages: _stages,
  editable = true,
  clientVisibleOnly = false,
}: {
  projectId: string;
  workspaceId?: string;
  stages: ScheduleItem[];
  editable?: boolean;
  clientVisibleOnly?: boolean;
}) {
  const today = singaporeDateKey();
  const initial = singaporeYearMonth();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [loading, setLoading] = useState(true);
  const [cellMap, setCellMap] = useState<Record<string, CellDraft>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(12);
  const [formatPainter, setFormatPainter] = useState(false);
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const clipboardRef = useRef<{ html: string; format: DailyPlanCellFormat } | null>(
    null,
  );
  const editorRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragSelectRef = useRef<{ start: string; active: boolean } | null>(null);
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const gridRef = useRef<HTMLDivElement | null>(null);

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

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const plans = await listDailyPlans(projectId, {
        year,
        month,
        workspaceId,
        clientOnly: clientVisibleOnly,
      });
      const next: Record<string, CellDraft> = {};
      plans.forEach((p) => {
        if (clientVisibleOnly && !p.items?.length && !p.contentHtml && !p.note) {
          return;
        }
        next[p.date] = planToDraft(p);
      });
      setCellMap(next);
    } catch (err) {
      console.error("[MonthWorkCalendar]", err);
      setCellMap({});
    } finally {
      setLoading(false);
    }
  }, [projectId, year, month, workspaceId, clientVisibleOnly]);

  useEffect(() => {
    void reload();
  }, [reload]);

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
    setCellMap(snap);
    for (const key of Object.keys(snap)) {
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
    void persistAll(Object.keys(prev));
  }

  function redo() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, cloneSnapshot(cellMap)]);
    setRedoStack((r) => r.slice(0, -1));
    applySnapshot(next);
    void persistAll(Object.keys(next));
  }

  function getDraft(key: string): CellDraft {
    return (
      cellMap[key] || {
        html: "",
        format: normalizeCellFormat(null),
        clientVisible: true,
      }
    );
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
    if (!editingKey) return false;
    const editor = editorRefs.current[editingKey];
    const sel = window.getSelection();
    if (!editor || !sel?.rangeCount) return false;
    return editor.contains(sel.getRangeAt(0).commonAncestorContainer);
  }

  function shouldClearCellsOnDelete(): boolean {
    const keys = keysForCellOps();
    if (keys.length > 1) return true;
    if (keys.length === 1 && !(editingKey && isTextCaretInActiveEditor())) {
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
      for (const key of keys) {
        next[key] = updater(getDraft(key));
      }
      return next;
    });
  }

  async function persistCell(key: string, draft?: CellDraft) {
    if (!editable) return;
    const data = draft || getDraft(key);
    const html = sanitizeCalendarHtml(data.html);
    try {
      await saveDailyPlan({
        projectId,
        date: key,
        contentHtml: html || null,
        cellFormat: data.format,
        clientVisible: data.clientVisible,
        reminder: data.reminder,
        note: data.note,
        workspaceId,
      });
    } catch (err) {
      console.error("[saveDailyPlan]", key, err);
    }
  }

  async function persistAll(keys: string[]) {
    await Promise.all(keys.map((k) => persistCell(k)));
  }

  function scheduleSave(key: string) {
    if (saveTimers.current[key]) clearTimeout(saveTimers.current[key]);
    saveTimers.current[key] = setTimeout(() => {
      void persistCell(key);
    }, 700);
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
      editor.focus();
      setEditingKey(key);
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
        setYear(cell.date.getFullYear());
        setMonth(cell.date.getMonth() + 1);
      }
      return;
    }
    if (!editable) {
      selectCells([key], key);
      return;
    }
    if (e.shiftKey && anchorKey) {
      selectCells(rangeBetweenKeys(inMonthKeys, anchorKey, key), anchorKey);
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(selected);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      selectCells([...next], key);
      return;
    }
    selectCells([key], key);
    focusEditor(key);
  }

  function onEditorInput(key: string) {
    const editor = editorRefs.current[key];
    if (!editor) return;
    const html = sanitizeCalendarHtml(editor.innerHTML);
    setCellMap((prev) => ({
      ...prev,
      [key]: { ...getDraft(key), html },
    }));
    scheduleSave(key);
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
        setCellMap((prev) => ({
          ...prev,
          [key]: fn({ ...getDraft(key), html }, editor),
        }));
      }
    }
    void persistAll(keys);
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
    clipboardRef.current = { html: d.html, format: { ...d.format } };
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
        await persistCell(key);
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
    pushHistory();
    updateCells(keys, (d) => ({ ...d, html: "" }), false);
    for (const key of keys) {
      syncEditorHtml(key, "");
    }
    void persistAll(keys);
  }

  function onGridKeyDown(e: ReactKeyboardEvent) {
    if (e.key === "Delete") {
      handleDeleteKey(e);
      if (shouldClearCellsOnDelete()) return;
    }

    if (editingKey) {
      const editor = editorRefs.current[editingKey];
      if (!editor) return;
      if (e.key === "Enter" && e.altKey) {
        e.preventDefault();
        document.execCommand("insertLineBreak");
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        editor.blur();
        setEditingKey(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleBoldInEditor(editor);
        onEditorInput(editingKey);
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
      focusEditor(nextKey);
    }
    if (e.key === "Enter") {
      e.preventDefault();
      focusEditor(activeKey);
    }
  }

  function shiftMonth(delta: number) {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
    setSelected(new Set());
  }

  function goToday() {
    const t = singaporeYearMonth();
    setYear(t.year);
    setMonth(t.month);
    selectCells([today], today);
  }

  const toolbarClientVisible =
    selected.size === 1
      ? getDraft([...selected][0]).clientVisible
      : activeKey
        ? getDraft(activeKey).clientVisible
        : true;

  return (
    <div className="site-month-calendar">
      <div className="site-month-calendar-toolbar">
        <SiteButton type="button" variant="ghost" onClick={() => shiftMonth(-1)}>
          <ChevronLeft size={16} /> Previous
        </SiteButton>
        <div className="site-month-calendar-title">
          <SiteSelect
            value={String(month)}
            onChange={(ev) => setMonth(Number(ev.target.value))}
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
            onChange={(ev) => setYear(Number(ev.target.value))}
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
        <div style={{ display: "flex", gap: 8 }}>
          <SiteButton type="button" variant="soft" onClick={goToday}>
            Today
          </SiteButton>
          <SiteButton type="button" variant="ghost" onClick={() => shiftMonth(1)}>
            Next <ChevronRight size={16} />
          </SiteButton>
        </div>
      </div>

      {editable ? (
        <MonthCalendarFormatToolbar
          disabled={loading}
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
            void persistAll(keys);
          }}
        />
      ) : null}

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
                contentEditable={editable && cell.inMonth}
                suppressContentEditableWarning
                style={{
                  textAlign: style.textAlign,
                  fontSize: style.fontSize,
                }}
                onFocus={() => {
                  setEditingKey(cell.key);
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
                    void persistCell(cell.key);
                  }
                }}
                onBlur={() => {
                  setEditingKey((k) => (k === cell.key ? null : k));
                  void persistCell(cell.key);
                }}
                onInput={() => onEditorInput(cell.key)}
                onMouseUp={() =>
                  saveCalendarEditorSelection(editorRefs.current[cell.key])
                }
                onKeyUp={() =>
                  saveCalendarEditorSelection(editorRefs.current[cell.key])
                }
                onKeyDown={(e) => {
                  if (e.key === "Delete") {
                    handleDeleteKey(e);
                  }
                }}
                onPaste={(e) => {
                  const html = e.clipboardData.getData("text/html");
                  if (html) {
                    e.preventDefault();
                    document.execCommand(
                      "insertHTML",
                      false,
                      sanitizeCalendarHtml(html),
                    );
                    onEditorInput(cell.key);
                  }
                }}
              />
            </div>
          );
        })}
      </div>

      {loading ? (
        <p className="site-3d-empty" style={{ marginTop: 10 }}>
          Loading calendar…
        </p>
      ) : null}
    </div>
  );
}