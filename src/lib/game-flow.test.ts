import { getFinalWagerOutcome } from "./final-wager";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRoom, joinRoom } from "./rooms.functions";
import {
  dropWrongAnswer,
  endQuestion,
  lockAnswer,
  nextQuestion,
  readSaboteurClue,
  scoreFinalRound,
  startFinalQuestion,
} from "./game.functions";
import { playerSessionKey } from "./game-access.server";
import { wildcardDeckForRoom } from "./wildcards";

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
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: database,
}));

const ok = (data: unknown = null) => ({ data, error: null });
function query(result: unknown) {
  const builder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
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
    expect(playerInsert.insert).toHaveBeenCalledWith(
      expect.objectContaining({ nickname: "Sam", is_audience: false }),
    );

    query(ok({ id: "room", status: "playing", allow_late_joiners: false }));
    query(ok({ id: "player", score: 300, funny_sound_id: "sample-sound" }));
    const playerUpdate = query(ok());
    await expect(joinRoom({ data: { ...players, nickname: "Sam" } })).resolves.toMatchObject({
      playerId: "player",
      resumed: true,
    });
    expect(playerUpdate.update.mock.calls[0][0]).not.toHaveProperty("score");
  });

  it.each([undefined, "player"] as const)(
    "restores an audience seat on normal join (%s)",
    async (role) => {
      query(ok({ id: "room", status: "lobby", allow_late_joiners: false }));
      query(
        ok({
          id: "p",
          is_audience: true,
          team: null,
          score: 300,
          funny_sound_id: "sound",
        }),
      );
      query(ok({ team_mode: true }));
      query(ok([{ team: "red" }]));
      const write = query(ok({ id: "p" }));
      const result = await joinRoom({
        data: { ...players, nickname: "Sam", role },
      });
      expect(result).toMatchObject({
        resumed: true,
        playerId: "p",
        isAudience: false,
        funnySoundId: "sound",
      });
      expect(write.update.mock.calls[0][0]).toEqual({
        nickname: "Sam",
        is_audience: false,
        team: "blue",
        last_seen_at: expect.any(String),
        funny_sound_id: "sound",
      });
      expect(write.eq).toHaveBeenCalledWith("session_id", playerSessionKey(sessionId));
    },
  );
  it("writes an intentional audience join in one insert, never a transient player", async () => {
    query(ok({ id: "room", status: "lobby" }));
    query(ok());
    query(ok([]));
    const write = query(ok({ id: "p" }));
    await joinRoom({ data: { ...players, nickname: "Sam", role: "audience" } });
    expect(write.insert).toHaveBeenCalledWith(
      expect.objectContaining({ is_audience: true, team: null }),
    );
    expect(database.from).toHaveBeenCalledTimes(4);
  });
  it("honors a closed room on audience promotion", async () => {
    query(ok({ id: "room", status: "playing", allow_late_joiners: false }));
    query(ok({ id: "p", is_audience: true }));
    await expect(
      joinRoom({ data: { ...players, nickname: "Sam", role: "player" } }),
    ).rejects.toThrow("no longer accepting");
  });
  it("does not claim success if rejoining fails", async () => {
    query(ok({ id: "room", status: "lobby" }));
    query(ok({ id: "p", is_audience: true, team: "red", funny_sound_id: "one" }));
    query({ error: { message: "lost connection" }, data: null });
    await expect(joinRoom({ data: { ...players, nickname: "Sam" } })).rejects.toThrow(
      "Could not reconnect",
    );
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
    await expect(endQuestion({ data: host })).resolves.toMatchObject({
      alreadyScored: true,
    });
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
    const room = {
      id: "room",
      phase: "final_question",
      question_started_at: startedAt,
    };
    const player = {
      id: "player",
      score: 100,
      final_wager: 25,
      final_answer: 2,
    };

    for (const result of [{ data: null, error: { message: "write failed" } }, ok(true)]) {
      query(ok(room));
      query(ok({ correct_index: 2 }));
      query(ok([player]));
      database.rpc.mockResolvedValueOnce(result);
      if (result.error)
        await expect(scoreFinalRound({ data: host })).rejects.toThrow("write failed");
      else
        await expect(scoreFinalRound({ data: host })).resolves.toEqual({
          ok: true,
        });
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
    ).resolves.toMatchObject({
      id: "custom-room",
      customPack: { title: "Party" },
    });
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

describe("wildcard rules", () => {
  it.each([50, 20, 0])(
    "settles exactly %i Heist points from a leader who misses",
    async (balance) => {
      const startedAt = "2026-12-12T18:00:00.000Z";
      const leaderScore = balance === 50 ? 500 : balance;
      query(
        ok({
          id: "room",
          phase: "question",
          wildcard: "heist",
          question_started_at: startedAt,
          question_duration_ms: 20_000,
        }),
      );
      query(ok({ correct_index: 2 }));
      query(
        ok([
          {
            id: "a-leader",
            nickname: "Leader",
            score: leaderScore,
            current_answer: 0,
          },
          {
            id: "fast",
            nickname: "Fast",
            score: 0,
            current_answer: 2,
            current_first_answer: 2,
            current_answer_locked_at: startedAt,
          },
          {
            id: "slow",
            nickname: "Slow",
            score: 0,
            current_answer: 2,
            current_first_answer: 2,
            current_answer_locked_at: "2026-12-12T18:00:02.000Z",
          },
        ]),
      );
      database.rpc.mockResolvedValueOnce(ok(true));
      await endQuestion({ data: host });
      expect(database.rpc).toHaveBeenCalledWith(
        "commit_wildcard_result",
        expect.objectContaining({
          p_wildcard_outcome: {
            type: "heist",
            leader: "Leader",
            amount: balance,
            winner: balance ? "Fast" : null,
          },
          p_players: expect.arrayContaining([
            expect.objectContaining({
              id: "a-leader",
              score: leaderScore - balance,
              current_round_score: balance ? -balance : 0,
            }),
          ]),
        }),
      );
      const rows = database.rpc.mock.calls[0][1].p_players;
      const fastest = rows.find((row: { id: string }) => row.id === "fast");
      expect(fastest.score).toBe((balance > 0 ? 1250 : 1000) + balance);
    },
  );

  it("keeps the leader's balance intact when the leader answers correctly", async () => {
    const startedAt = "2026-12-12T18:00:00.000Z";
    query(
      ok({
        id: "room",
        phase: "question",
        wildcard: "heist",
        question_started_at: startedAt,
        question_duration_ms: 20_000,
      }),
    );
    query(ok({ correct_index: 2 }));
    query(
      ok([
        {
          id: "leader",
          nickname: "Leader",
          score: 500,
          current_answer: 2,
          current_answer_locked_at: startedAt,
        },
        {
          id: "fast",
          nickname: "Fast",
          score: 0,
          current_answer: 2,
          current_answer_locked_at: startedAt,
        },
      ]),
    );
    database.rpc.mockResolvedValueOnce(ok(true));
    await endQuestion({ data: host });
    expect(database.rpc).toHaveBeenCalledWith(
      "commit_wildcard_result",
      expect.objectContaining({
        p_wildcard_outcome: {
          type: "heist",
          leader: "Leader",
          amount: 0,
          winner: null,
        },
        p_players: expect.arrayContaining([expect.objectContaining({ id: "leader", score: 1500 })]),
      }),
    );
  });

  it("starts Sudden Drop with two choices for 12 seconds and blocks later drops", async () => {
    const roomId = Array.from({ length: 500 }, (_, index) => `sudden-${index}`).find(
      (id) => wildcardDeckForRoom(id)[0] === "sudden_drop",
    );
    expect(roomId).toBeDefined();
    query(
      ok({
        id: roomId,
        phase: "reveal",
        round_number: 4,
        asym_slot_index: 9,
        difficulty_mode: "easy",
      }),
    );
    query(ok([{ id: roomId }]));
    query(ok());
    query(ok([]));
    query(
      ok([
        {
          id: "q",
          question_text: "Pick a letter",
          correct_answer: "A",
          wrong_1: "B",
          wrong_2: "C",
          wrong_3: "D",
        },
      ]),
    );
    query(ok());
    query(ok());
    const update = query(ok());
    await expect(nextQuestion({ data: host })).resolves.toMatchObject({
      wildcard: "sudden_drop",
    });
    const room = update.update.mock.calls[0][0];
    expect(room.question_duration_ms).toBe(12_000);
    expect(new Set(room.dropped_indexes).size).toBe(2);
    expect(room.dropped_indexes).not.toContain(room.current_correct_index);

    query(ok({ id: roomId, wildcard: "sudden_drop", phase: "question" }));
    query(ok({ correct_index: room.current_correct_index }));
    await expect(dropWrongAnswer({ data: host })).resolves.toEqual({
      ok: false,
      dropped: null,
    });
  });

  it("returns a stable decoy only to the authenticated, active Saboteur", async () => {
    const data = {
      roomId: "20000000-0000-4000-8000-000000000000",
      startedAt: "2026-12-12T18:00:00+00:00",
      sessionId,
    };
    const choices = ["Oak", "Pine", "Birch", "Maple"];
    query(ok({ current_answers: choices }));
    const secret = query(ok({ correct_index: 2 }));
    query(ok({ id: "player" }));
    const clue = await readSaboteurClue({ data });
    expect(secret.eq).toHaveBeenCalledWith("saboteur_session_id", playerSessionKey(sessionId));
    expect(Object.keys(clue ?? {})).toEqual(["text"]);
    expect(choices.filter((name) => name !== "Birch")).toContain(clue?.text);

    query(ok({ current_answers: choices }));
    query(ok(null));
    await expect(
      readSaboteurClue({ data: { ...data, sessionId: "another-player" } }),
    ).resolves.toBeNull();
  });
});

it("projects the same rounded comeback bonus and capped wager as final scoring", () => {
  expect(getFinalWagerOutcome(2205, 551, true)).toEqual({
    wager: 551,
    gain: 827,
    ifCorrect: 3032,
    ifWrong: 1654,
  });
  expect(getFinalWagerOutcome(100, 150, false)).toEqual({
    wager: 100,
    gain: 100,
    ifCorrect: 200,
    ifWrong: 0,
  });
});
