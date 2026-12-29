export const PURCHASE_ROW_INTERACTIVE_SELECTOR =
  "input, select, textarea, button, a, label, .site-purchase-more, .site-purchase-menu, .site-purchase-location-summary, .site-purchase-desc-summary, .site-purchase-location-popover, .site-purchase-desc-popover, .site-purchase-gst-check-wrap, [data-purchase-row-ignore]";

export function isPurchaseRowInteractiveTarget(target: EventTarget | null) {
  const el =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  if (!el) return false;
  return Boolean(el.closest(PURCHASE_ROW_INTERACTIVE_SELECTOR));
}