import { isPurchaseRowInteractiveTarget } from "./purchase-row-interactive";

type GestureSnapshot = {
  pointerId: number;
  startedInteractive: boolean;
  dragged: boolean;
  startX: number;
  startY: number;
};

/** Set when a pointer gesture must not activate row navigation on the ensuing click. */
let suppressNextRowClick = false;

let active: GestureSnapshot | null = null;

function selectionNonEmpty() {
  if (typeof window === "undefined") return false;
  const sel = window.getSelection();
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

export function shouldSuppressPurchaseRowClick() {
  if (suppressNextRowClick) {
    suppressNextRowClick = false;
    return true;
  }
  return false;
}

export function attachPurchaseRowGestureGuard(root: HTMLElement) {
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    active = {
      pointerId: e.pointerId,
      startedInteractive: isPurchaseRowInteractiveTarget(e.target),
      dragged: false,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!active || active.pointerId !== e.pointerId) return;
    if (
      Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > 4
    ) {
      active.dragged = true;
    }
  };

  const finish = (e: PointerEvent) => {
    if (!active || active.pointerId !== e.pointerId) return;
    const snap = active;
    active = null;
    if (
      snap.startedInteractive ||
      snap.dragged ||
      selectionNonEmpty()
    ) {
      suppressNextRowClick = true;
    }
  };

  root.addEventListener("pointerdown", onPointerDown, true);
  root.addEventListener("pointermove", onPointerMove, true);
  root.addEventListener("pointerup", finish, true);
  root.addEventListener("pointercancel", finish, true);

  return () => {
    root.removeEventListener("pointerdown", onPointerDown, true);
    root.removeEventListener("pointermove", onPointerMove, true);
    root.removeEventListener("pointerup", finish, true);
    root.removeEventListener("pointercancel", finish, true);
    active = null;
  };
}