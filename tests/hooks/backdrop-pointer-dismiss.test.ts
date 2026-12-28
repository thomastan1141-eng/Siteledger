import { describe, expect, it, vi } from "vitest";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createBackdropPointerDismissHandlers } from "@/lib/hooks/use-backdrop-pointer-dismiss";

function pe(
  init: {
    pointerId?: number;
    button?: number;
    target: object;
    currentTarget: object;
  },
) {
  return {
    pointerId: init.pointerId ?? 1,
    button: init.button ?? 0,
    target: init.target,
    currentTarget: init.currentTarget,
  } as ReactPointerEvent<HTMLElement>;
}

describe("createBackdropPointerDismissHandlers", () => {
  it("closes only when pointerdown and pointerup both hit the backdrop", () => {
    const onClose = vi.fn();
    const gestureRef = { current: null as { pointerId: number } | null };
    const h = createBackdropPointerDismissHandlers(onClose, gestureRef);
    const backdrop = {};

    h.onPointerDown(pe({ currentTarget: backdrop, target: backdrop }));
    h.onPointerUp(pe({ currentTarget: backdrop, target: backdrop }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when selection starts inside and ends on backdrop", () => {
    const onClose = vi.fn();
    const gestureRef = { current: null as { pointerId: number } | null };
    const h = createBackdropPointerDismissHandlers(onClose, gestureRef);
    const backdrop = {};
    const inner = {};

    h.onPointerDown(pe({ currentTarget: backdrop, target: inner }));
    h.onPointerUp(pe({ currentTarget: backdrop, target: backdrop }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not close when pointerdown on backdrop but pointerup on panel child", () => {
    const onClose = vi.fn();
    const gestureRef = { current: null as { pointerId: number } | null };
    const h = createBackdropPointerDismissHandlers(onClose, gestureRef);
    const backdrop = {};
    const child = {};

    h.onPointerDown(pe({ currentTarget: backdrop, target: backdrop }));
    h.onPointerUp(pe({ currentTarget: backdrop, target: child }));
    expect(onClose).not.toHaveBeenCalled();
  });
});