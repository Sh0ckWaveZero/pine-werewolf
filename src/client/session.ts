export type SavedSession = {
  code: string;
  token: string;
  name?: string;
  gm?: boolean;
  savedAt?: number;
};

export type LiveRoomSummary = {
  code: string;
  name: string;
  gm: boolean;
  phase: string;
  round: number;
  players: number;
  /** Seats in the room; absent when the server still runs fixed eight-seat rooms. */
  size?: number;
  activeHere: boolean;
};

const TAB_KEY = "session";
const ROOMS_KEY = "ww_resume_rooms";
const MAX_SAVED_ROOMS = 5;

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function loadTabSession(): SavedSession | null {
  try {
    const raw = sessionStorage.getItem(TAB_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSession>;
    if (
      typeof parsed?.code !== "string" ||
      typeof parsed?.token !== "string"
    ) {
      return null;
    }
    const code = normalizeCode(parsed.code);
    const token = parsed.token.trim();
    if (!code || !token) return null;
    return { code, token };
  } catch {
    return null;
  }
}

export function saveTabSession(s: { code: string; token: string }): void {
  try {
    const code = normalizeCode(s.code);
    const token = s.token.trim();
    if (!code || !token) return;
    sessionStorage.setItem(TAB_KEY, JSON.stringify({ code, token }));
  } catch {}
}

export function clearTabSession(): void {
  try {
    sessionStorage.removeItem(TAB_KEY);
  } catch {}
}

function writeSavedRooms(list: SavedSession[]): SavedSession[] {
  const capped = list.slice(0, MAX_SAVED_ROOMS);
  try {
    if (capped.length === 0) {
      localStorage.removeItem(ROOMS_KEY);
    } else {
      localStorage.setItem(ROOMS_KEY, JSON.stringify(capped));
    }
  } catch {}
  return capped;
}

export function loadSavedRooms(): SavedSession[] {
  try {
    const raw = localStorage.getItem(ROOMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: SavedSession[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const code =
        typeof item.code === "string" ? normalizeCode(item.code) : "";
      const token = typeof item.token === "string" ? item.token.trim() : "";
      if (!code || !token || seen.has(code)) continue;
      seen.add(code);
      result.push({
        code,
        token,
        name: typeof item.name === "string" ? item.name : undefined,
        gm: typeof item.gm === "boolean" ? item.gm : undefined,
        savedAt: typeof item.savedAt === "number" ? item.savedAt : undefined,
      });
      if (result.length >= MAX_SAVED_ROOMS) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function upsertSavedRoom(entry: SavedSession): SavedSession[] {
  const code = normalizeCode(entry.code);
  const token = entry.token.trim();
  if (!code || !token) return loadSavedRooms();
  const existing = loadSavedRooms().filter((r) => r.code !== code);
  return writeSavedRooms([
    {
      code,
      token,
      name: entry.name,
      gm: entry.gm,
      savedAt: Date.now(),
    },
    ...existing,
  ]);
}

export function removeSavedRoom(code: string): SavedSession[] {
  const target = normalizeCode(code);
  return writeSavedRooms(loadSavedRooms().filter((r) => r.code !== target));
}

export function pruneSavedRooms(liveCodes: string[]): SavedSession[] {
  const liveSet = new Set(liveCodes.map(normalizeCode));
  return writeSavedRooms(loadSavedRooms().filter((r) => liveSet.has(r.code)));
}

export function findSavedRoom(code: string): SavedSession | undefined {
  const target = normalizeCode(code);
  return loadSavedRooms().find((r) => r.code === target);
}
