import {
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";

type BackdropGesture = {
  pointerId: number;
};

/**
 * Backdrop dismiss: only when pointerdown and pointerup both occur on the
 * same backdrop element (currentTarget), with the same pointer id.
 * Prevents closing when text selection starts inside the panel and ends outside.
 */
export function createBackdropPointerDismissHandlers(
  onClose: () => void,
  gestureRef: { current: BackdropGesture | null },
) {
  function clearGesture(pointerId: number) {
    if (gestureRef.current?.pointerId === pointerId) {
      gestureRef.current = null;
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (e.button !== 0) return;
    if (e.target !== e.currentTarget) return;
    gestureRef.current = { pointerId: e.pointerId };
  }

  function onPointerUp(e: ReactPointerEvent<HTMLElement>) {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    if (e.button !== 0) return;
    if (e.target !== e.currentTarget) return;
    onClose();
  }

  function onPointerCancel(e: ReactPointerEvent<HTMLElement>) {
    clearGesture(e.pointerId);
  }

  function onLostPointerCapture(e: ReactPointerEvent<HTMLElement>) {
    clearGesture(e.pointerId);
  }

  return {
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
  };
}

export function useBackdropPointerDismiss(onClose: () => void) {
  const gestureRef = useRef<BackdropGesture | null>(null);
  return useMemo(
    () => createBackdropPointerDismissHandlers(onClose, gestureRef),
    [onClose],
  );
}