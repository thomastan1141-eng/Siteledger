import { monthNumber, months } from "./layout";

export function sanitizePdfFilenamePart(input: string): string {
  const cleaned = input
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Project";
}

export function workScheduleFilename(projectAddress: string): string {
  return `Work Schedule - ${sanitizePdfFilenamePart(projectAddress)}.pdf`;
}

export function workCalendarFilename(
  projectAddress: string,
  monthKeys: string[],
): string {
  const addr = sanitizePdfFilenamePart(projectAddress);
  if (monthKeys.length === 1) {
    const k = monthKeys[0]!;
    const label = `${months[monthNumber(k) - 1]} ${k.slice(0, 4)}`;
    return `Work Calendar - ${addr} - ${label}.pdf`;
  }
  return `Work Calendar - ${addr} - ${monthKeys.length} Months.pdf`;
}