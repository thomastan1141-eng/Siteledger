/** Save / restore contentEditable selection across toolbar focus changes. */

let savedRange: Range | null = null;
let savedEditor: HTMLElement | null = null;

export function saveCalendarEditorSelection(editor: HTMLElement | null) {
  if (!editor) return;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return;
  savedRange = range.cloneRange();
  savedEditor = editor;
}

export function restoreCalendarEditorSelection(): HTMLElement | null {
  const editor = savedEditor;
  if (!editor || !savedRange) return editor;
  editor.focus();
  const sel = window.getSelection();
  if (!sel) return editor;
  sel.removeAllRanges();
  try {
    sel.addRange(savedRange);
  } catch {
    /* range may be invalid after DOM changes */
  }
  return editor;
}

export function clearSavedCalendarSelection() {
  savedRange = null;
  savedEditor = null;
}

function ensureStyleWithCss() {
  try {
    document.execCommand("styleWithCSS", false, "true");
  } catch {
    /* unsupported */
  }
}

export function toggleBoldInEditor(editor: HTMLElement) {
  restoreCalendarEditorSelection();
  ensureStyleWithCss();
  document.execCommand("bold", false);
  saveCalendarEditorSelection(editor);
}

export function applyForeColorInEditor(editor: HTMLElement, color: string) {
  restoreCalendarEditorSelection();
  ensureStyleWithCss();
  document.execCommand("foreColor", false, color);
  saveCalendarEditorSelection(editor);
}

/** Toolbar controls should call on pointer down to keep the live selection. */
export function toolbarPreserveSelection(
  e: { preventDefault: () => void },
  editor: HTMLElement | null,
) {
  e.preventDefault();
  saveCalendarEditorSelection(editor);
}