import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPlayerSession,
  getOrCreateSessionId,
  loadHostSession,
  loadPlayerSession,
  saveHostSession,
  savePlayerSession,
} from "./player-session";

const player = { sessionId: "private-test-id", roomCode: "ABCD", nickname: "Test player" };
const host = { sessionId: "host-test-id", roomCode: "EFGH" };
let saved: Map<string, string>;

beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
  });
  clearPlayerSession();
});

afterEach(() => vi.unstubAllGlobals());

describe("trivia session", () => {
  it("persists and clears a normal player session without touching the host", () => {
    savePlayerSession(player);
    saveHostSession(host);
    expect(loadPlayerSession()).toEqual(player);
    expect(getOrCreateSessionId()).toBe(player.sessionId);
    clearPlayerSession();
    expect(loadPlayerSession()).toBeNull();
    expect(loadHostSession()).toEqual(host);
  });

  it("still enters the game when browser storage throws and can leave cleanly", () => {
    vi.stubGlobal("window", {
      get localStorage() {
        throw new Error("Storage denied");
      },
    });
    savePlayerSession(player);
    expect(loadPlayerSession()).toEqual(player);
    expect(getOrCreateSessionId()).toBe(player.sessionId);
    clearPlayerSession();
    expect(loadPlayerSession()).toBeNull();
  });

  it("rejects invalid cached data instead of using it to reconnect", () => {
    saved.set("btd:player:v2", JSON.stringify({ sessionId: 123, roomCode: "broken" }));
    expect(loadPlayerSession()).toBeNull();
    expect(getOrCreateSessionId()).toEqual(expect.any(String));
  });
});
