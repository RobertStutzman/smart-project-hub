const KEY = "btd:player:v2";
const HOST_KEY = "btd:host:v2";

export type PlayerSession = {
  sessionId: string;
  roomCode: string;
  nickname: string;
};

export type HostSession = {
  sessionId: string;
  roomCode: string;
};

function uuid() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Keeps client-side navigation working when embedded/private browsers deny storage.
// Never writes this map during server rendering.
const memoryFallback = new Map<string, HostSession | PlayerSession | null>();

function validSession(value: unknown): value is HostSession {
  if (typeof value !== "object" || value === null) return false;
  const { sessionId, roomCode } = value as Partial<HostSession>;
  return (
    typeof sessionId === "string" &&
    sessionId.length >= 8 &&
    sessionId.length <= 128 &&
    typeof roomCode === "string" &&
    /^[A-Z]{4}$/.test(roomCode)
  );
}

function readSession(key: string): HostSession | PlayerSession | null {
  if (typeof window === "undefined") return null;
  if (memoryFallback.has(key)) return memoryFallback.get(key) ?? null;
  try {
    const raw = window.localStorage.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return validSession(value) ? value : null;
  } catch {
    return null;
  }
}

function writeSession(key: string, value: HostSession | PlayerSession | null) {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(key, JSON.stringify(value));
    else window.localStorage.removeItem(key);
    memoryFallback.delete(key);
  } catch {
    memoryFallback.set(key, value);
  }
}

export function getOrCreateSessionId(storageKey = KEY): string {
  return readSession(storageKey)?.sessionId ?? uuid();
}

export function savePlayerSession(session: PlayerSession) {
  writeSession(KEY, session);
}

export function loadPlayerSession(): PlayerSession | null {
  const session = readSession(KEY);
  if (!session || !("nickname" in session) || typeof session.nickname !== "string") return null;
  return session;
}

export function clearPlayerSession() {
  writeSession(KEY, null);
}

export function saveHostSession(session: HostSession) {
  writeSession(HOST_KEY, session);
}

export function loadHostSession(): HostSession | null {
  return readSession(HOST_KEY);
}

export function newId() {
  return uuid();
}
