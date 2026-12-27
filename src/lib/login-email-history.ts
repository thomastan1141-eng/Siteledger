const STORAGE_KEY = "siteledger.loginEmailHistory";
const MAX = 10;

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function readList(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((v) => String(v)).filter(Boolean);
  } catch {
    return [];
  }
}

function writeList(list: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // LocalStorage disabled — ignore.
  }
}

export function getLoginEmailHistory(): string[] {
  return readList();
}

export function getDefaultLoginEmail(): string {
  const list = readList();
  return list[0] || "";
}

export function recordSuccessfulLoginEmail(email: string) {
  const normalized = normalizeEmail(email);
  if (!normalized) return;
  const list = readList().filter((e) => normalizeEmail(e) !== normalized);
  list.unshift(email.trim());
  writeList(list);
}

export function removeLoginEmailFromHistory(email: string) {
  const normalized = normalizeEmail(email);
  const list = readList().filter((e) => normalizeEmail(e) !== normalized);
  writeList(list);
}