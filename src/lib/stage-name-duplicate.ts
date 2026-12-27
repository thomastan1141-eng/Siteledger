/** Compare schedule stage names (trim + case-insensitive). */
export function normalizeStageNameKey(name: string): string {
  return name.trim().toLowerCase();
}

const NUMBERED_SUFFIX = /^(.+?)\s+\((\d+)\)$/;

/** Base label without trailing ` (n)` if present. */
export function stageNameBase(name: string): string {
  const trimmed = name.trim();
  const match = trimmed.match(NUMBERED_SUFFIX);
  return match ? match[1]!.trim() : trimmed;
}

export function isStageNameTaken(
  name: string,
  existingNames: string[],
  excludeNormalized?: string,
): boolean {
  const key = normalizeStageNameKey(name);
  if (!key) return false;
  if (excludeNormalized && key === excludeNormalized) return false;
  return existingNames.some((n) => normalizeStageNameKey(n) === key);
}

/** Pick display casing for the base name from existing stages or user input. */
export function stageNameDisplayBase(
  desiredTrimmed: string,
  existingNames: string[],
): string {
  const baseNorm = normalizeStageNameKey(stageNameBase(desiredTrimmed));
  const exact = existingNames.find(
    (n) => normalizeStageNameKey(n) === baseNorm,
  );
  if (exact) return exact.trim();
  const related = existingNames.find(
    (n) => normalizeStageNameKey(stageNameBase(n)) === baseNorm,
  );
  if (related) return stageNameBase(related);
  return stageNameBase(desiredTrimmed);
}

/**
 * Smallest available `Base (n)` for Windows-style duplicate naming.
 * Considers all existing names that share the same base (trim, case-insensitive).
 */
export function suggestNumberedStageName(
  desiredTrimmed: string,
  existingNames: string[],
): string {
  const displayBase = stageNameDisplayBase(desiredTrimmed, existingNames);
  const used = new Set(existingNames.map((n) => normalizeStageNameKey(n)));
  const baseNorm = normalizeStageNameKey(displayBase);
  if (!used.has(baseNorm)) {
    return displayBase;
  }
  for (let n = 1; n < 10_000; n += 1) {
    const candidate = `${displayBase} (${n})`;
    if (!used.has(normalizeStageNameKey(candidate))) {
      return candidate;
    }
  }
  return `${displayBase} (${Date.now()})`;
}

export function findMatchingExistingName(
  desiredTrimmed: string,
  existingNames: string[],
): string | null {
  const key = normalizeStageNameKey(desiredTrimmed);
  return (
    existingNames.find((n) => normalizeStageNameKey(n) === key) ?? null
  );
}