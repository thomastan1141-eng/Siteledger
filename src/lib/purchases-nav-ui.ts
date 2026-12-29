import type { PurchasesNavKey } from "@/lib/types";
import type { LucideIcon } from "lucide-react";
import {
  Bath,
  ChartNoAxesCombined,
  CookingPot,
  Lightbulb,
  Sofa,
} from "lucide-react";

/** Navigation tab labels only — never used for data, PDF, or section titles. */
export const PURCHASES_NAV_TAB_LABELS: Record<PurchasesNavKey, string> = {
  LIGHTING: "Lighting",
  KITCHEN_APPLIANCES: "Kitchen",
  BATHROOM_SANITARY: "Sanitary",
  FURNITURE: "Furniture",
  EXPENSE_SUMMARY: "Summary",
};

export const PURCHASES_NAV_TAB_ICONS: Record<PurchasesNavKey, LucideIcon> = {
  LIGHTING: Lightbulb,
  KITCHEN_APPLIANCES: CookingPot,
  BATHROOM_SANITARY: Bath,
  FURNITURE: Sofa,
  EXPENSE_SUMMARY: ChartNoAxesCombined,
};