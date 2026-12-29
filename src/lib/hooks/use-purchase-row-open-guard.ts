import { useCallback, useRef, type MouseEvent, type PointerEvent } from "react";

/**
 * Prevents row "open details" when a pointer gesture starts on an
 * interactive cell control (e.g. text selection in a number input).
 */
export function usePurchaseRowOpenGuard(
  isInteractiveTarget: (target: EventTarget | null) => boolean,
) {
  const blockOpenRef = useRef(false);

  const onPointerDownCapture = useCallback(
    (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      blockOpenRef.current = isInteractiveTarget(e.target);
    },
    [isInteractiveTarget],
  );

  const onPointerCancelCapture = useCallback(() => {
    blockOpenRef.current = false;
  }, []);

  const onRowClick = useCallback(
    (e: MouseEvent<HTMLElement>, onOpen: () => void) => {
      if (blockOpenRef.current) {
        blockOpenRef.current = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (isInteractiveTarget(e.target)) return;
      onOpen();
    },
    [isInteractiveTarget],
  );

  return { onPointerDownCapture, onPointerCancelCapture, onRowClick };
}