"use client";

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Paintbrush,
  Redo2,
  Undo2,
} from "lucide-react";
import { IconButton, Select, Tooltip } from "@/components/ui";

export function MonthCalendarFormatToolbar({
  disabled,
  fontSize,
  onBeforeRichFormat,
  onFontSize,
  onBold,
  onFontColor,
  onFillColor,
  onAlign,
  onFormatPainter,
  formatPainterActive,
  onClearFormatting,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  clientVisible,
  onClientVisible,
  showClientToggle,
}: {
  disabled?: boolean;
  fontSize: number;
  onBeforeRichFormat?: (e: { preventDefault: () => void }) => void;
  onFontSize: (size: number) => void;
  onBold: () => void;
  onFontColor: (color: string) => void;
  onFillColor: (color: string) => void;
  onAlign: (align: "left" | "center" | "right") => void;
  onFormatPainter: () => void;
  formatPainterActive?: boolean;
  onClearFormatting: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  clientVisible?: boolean;
  onClientVisible?: (v: boolean) => void;
  showClientToggle?: boolean;
}) {
  return (
    <div className="site-cal-format-bar" role="toolbar" aria-label="Calendar formatting">
      <Tooltip tip="Font size">
        <Select
          aria-label="Font size"
          value={String(fontSize)}
          disabled={disabled}
          onChange={(e) => onFontSize(Number(e.target.value))}
          style={{ width: 72, minHeight: 32, padding: "0 6px" }}
        >
          {[10, 11, 12, 13, 14, 16, 18].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
      </Tooltip>
      <Tooltip tip="Bold (Ctrl+B)">
        <span>
          <IconButton
            title="Bold"
            disabled={disabled}
            onMouseDown={onBeforeRichFormat}
            onClick={onBold}
          >
            <Bold size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <label
        className="site-cal-color-btn"
        title="Font colour"
        onMouseDown={onBeforeRichFormat}
      >
        <span className="site-cal-color-label">A</span>
        <input
          type="color"
          disabled={disabled}
          aria-label="Font colour"
          onChange={(e) => onFontColor(e.target.value)}
        />
      </label>
      <label className="site-cal-color-btn site-cal-color-btn--fill" title="Fill colour">
        <span className="site-cal-color-label">▣</span>
        <input
          type="color"
          disabled={disabled}
          aria-label="Fill colour"
          onChange={(e) => onFillColor(e.target.value)}
        />
      </label>
      <Tooltip tip="Align left">
        <span>
          <IconButton title="Align left" disabled={disabled} onClick={() => onAlign("left")}>
            <AlignLeft size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip tip="Align center">
        <span>
          <IconButton title="Align center" disabled={disabled} onClick={() => onAlign("center")}>
            <AlignCenter size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip tip="Align right">
        <span>
          <IconButton title="Align right" disabled={disabled} onClick={() => onAlign("right")}>
            <AlignRight size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip tip="Format painter">
        <span>
          <IconButton
            title="Format painter"
            disabled={disabled}
            onClick={onFormatPainter}
            style={
              formatPainterActive
                ? { color: "var(--sl-accent)", background: "var(--sl-accent-soft)" }
                : undefined
            }
          >
            <Paintbrush size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip tip="Clear formatting">
        <span>
          <IconButton title="Clear formatting" disabled={disabled} onClick={onClearFormatting}>
            <Eraser size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <span className="site-cal-format-divider" />
      <Tooltip tip="Undo (Ctrl+Z)">
        <span>
          <IconButton title="Undo" disabled={disabled || !canUndo} onClick={onUndo}>
            <Undo2 size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip tip="Redo (Ctrl+Y)">
        <span>
          <IconButton title="Redo" disabled={disabled || !canRedo} onClick={onRedo}>
            <Redo2 size={16} strokeWidth={2} />
          </IconButton>
        </span>
      </Tooltip>
      {showClientToggle ? (
        <>
          <span className="site-cal-format-divider" />
          <label className="site-cal-client-toggle">
            <input
              type="checkbox"
              checked={clientVisible !== false}
              disabled={disabled}
              onChange={(e) => onClientVisible?.(e.target.checked)}
            />
            Share with client
          </label>
        </>
      ) : null}
    </div>
  );
}