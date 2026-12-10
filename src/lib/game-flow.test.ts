import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRoom, joinRoom } from "./rooms.functions";
import { endQuestion, lockAnswer, scoreFinalRound, startFinalQuestion } from "./game.functions";

const { database } = vi.hoisted(() => ({
  database: { from: vi.fn(), rpc: vi.fn() },
}));

// Call the real server handlers and validators without a deployed backend.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    inputValidator: (validate: (data: unknown) => unknown) => ({
      handler:
        (handler: (input: { data: unknown }) => unknown) =>
        async ({ data }: { data: unknown }) =>
          handler({ data: validate(data) }),
    }),
    handler: (handler: unknown) => handler,
  }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: database }));

const ok = (data: unknown = null) => ({ data, error: null });
function query(result: unknown) {
  const builder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (value: unknown) => void) => Promise.resolve(result).then(resolve),
  };
  database.from.mockReturnValueOnce(builder);
  return builder;
}

const hostSessionId = "test-host-session";
const sessionId = "test-player-session";
const players = { roomCode: "ABCD", sessionId };
const host = { roomCode: "ABCD", hostSessionId };

beforeEach(() => vi.resetAllMocks());

describe("trivia server flow with an isolated database fixture", () => {
  it("creates a lobby, joins once, and resumes a player without resetting their score", async () => {
    query(ok());
    const roomInsert = query(ok({ id: "room", room_code: "ABCD" }));
    await expect(createRoom({ data: { hostSessionId } })).resolves.toMatchObject({
      roomCode: "ABCD",
      resumed: false,
    });
    expect(roomInsert.insert).toHaveBeenCalledWith(expect.objectContaining({ status: "lobby" }));

    query(ok({ id: "room", status: "lobby", allow_late_joiners: true }));
    query(ok());
    query(ok({ team_mode: false }));
    query(ok([]));
    const playerInsert = query(ok({ id: "player" }));
    await expect(joinRoom({ data: { ...players, nickname: "  Sam  " } })).resolves.toMatchObject({
      playerId: "player",
      resumed: false,
    });
    expect(playerInsert.insert).toHaveBeenCalledWith(expect.objectContaining({ nickname: "Sam" }));

    query(ok({ id: "room", status: "playing", allow_late_joiners: false }));
    query(ok({ id: "player", score: 300, funny_sound_id: "sample-sound" }));
    const playerUpdate = query(ok());
    await expect(joinRoom({ data: { ...players, nickname: "Sam" } })).resolves.toMatchObject({
      playerId: "player",
      resumed: true,
    });
    expect(playerUpdate.update.mock.calls[0][0]).not.toHaveProperty("score");
  });

  it("locks and scores an on-time answer and marks the reveal as a single operation", async () => {
    const started = new Date(Date.now() - 100).toISOString();
    query(
      ok({
        id: "room",
        phase: "question",
        dropped_indexes: [],
        question_started_at: started,
        question_duration_ms: 20_000,
      }),
    );
    query(ok({ id: "player", current_first_answer: null }));
    const responseWrite = query(ok());
    await expect(lockAnswer({ data: { ...players, answerIndex: 2 } })).resolves.toEqual({
      ok: true,
    });
    expect(responseWrite.update).toHaveBeenCalledWith(
      expect.objectContaining({ current_first_answer: 2 }),
    );

    query(
      ok({
        id: "room",
        phase: "question",
        current_question_id: "question",
        question_started_at: started,
        question_duration_ms: 20_000,
      }),
    );
    query(ok({ correct_index: 2 }));
    query(
      ok([
        {
          id: "player",
          session_id: sessionId,
          score: 0,
          current_answer: 2,
          current_first_answer: 2,
          current_answer_locked_at: started,
        },
      ]),
    );
    database.rpc.mockResolvedValueOnce(ok(true));
    await expect(endQuestion({ data: host })).resolves.toEqual({ ok: true });
    expect(database.rpc).toHaveBeenCalledWith(
      "commit_question_result",
      expect.objectContaining({
        p_started_at: started,
        p_correct_index: 2,
        p_answered: 1,
        p_correct: 1,
        p_players: [expect.objectContaining({ id: "player", last_answer_correct: true })],
      }),
    );

    query(ok({ id: "room", phase: "reveal", question_started_at: started }));
    await expect(endQuestion({ data: host })).resolves.toMatchObject({ alreadyScored: true });
    expect(database.rpc).toHaveBeenCalledTimes(1);
  });

  it("does not report success when storage or the answer window rejects the action", async () => {
    query(ok({ id: "room", status: "lobby" }));
    query({ data: null, error: { message: "temporary database error" } });
    await expect(joinRoom({ data: { ...players, nickname: "Sam" } })).rejects.toThrow(
      "Could not check",
    );
    query(
      ok({
        id: "room",
        phase: "question",
        question_started_at: new Date(Date.now() - 30_000).toISOString(),
        question_duration_ms: 20_000,
      }),
    );
    await expect(lockAnswer({ data: { ...players, answerIndex: 0 } })).rejects.toThrow("Time's up");
  });
});

describe("release regressions", () => {
  it("retries final scoring after the atomic write fails", async () => {
    const startedAt = new Date().toISOString();
    const room = { id: "room", phase: "final_question", question_started_at: startedAt };
    const player = { id: "player", score: 100, final_wager: 25, final_answer: 2 };

    for (const result of [{ data: null, error: { message: "write failed" } }, ok(true)]) {
      query(ok(room));
      query(ok({ correct_index: 2 }));
      query(ok([player]));
      database.rpc.mockResolvedValueOnce(result);
      if (result.error)
        await expect(scoreFinalRound({ data: host })).rejects.toThrow("write failed");
      else await expect(scoreFinalRound({ data: host })).resolves.toEqual({ ok: true });
    }

    expect(database.rpc).toHaveBeenCalledTimes(2);
    expect(database.rpc).toHaveBeenLastCalledWith(
      "settle_endgame",
      expect.objectContaining({
        p_started_at: startedAt,
        p_players: [expect.objectContaining({ id: "player", score: 125 })],
      }),
    );
  });

  it("reports a final timer database error", async () => {
    query(ok({ id: "room", phase: "final_wager" }));
    query({ data: null, error: { message: "write failed" } });
    await expect(startFinalQuestion({ data: host })).rejects.toThrow("Could not start");
  });

  it("redeems a custom pack and creates the room through one operation", async () => {
    query(ok({ id: "pack", title: "Party", is_active: true, single_use: true }));
    database.rpc.mockResolvedValueOnce(ok({ id: "custom-room", room_code: "PART" }));
    await expect(
      createRoom({ data: { hostSessionId, customPackCode: "PARTY" } }),
    ).resolves.toMatchObject({ id: "custom-room", customPack: { title: "Party" } });
    expect(database.from).toHaveBeenCalledTimes(1);
    expect(database.rpc).toHaveBeenCalledWith(
      "create_custom_game_room",
      expect.objectContaining({
        p_pack_id: "pack",
        p_host_key: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
  });
});
