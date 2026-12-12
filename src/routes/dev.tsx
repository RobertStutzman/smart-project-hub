import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { joinRoom } from "@/lib/rooms.functions";
import { lockAnswer, lockFinalAnswer, submitWager } from "@/lib/game.functions";
import { emitDebug } from "@/lib/debug-bus";
import { supabase } from "@/integrations/supabase/client";
import { newId } from "@/lib/player-session";
import { QAPanel, type QAPanelRef } from "@/components/dev/QAPanel";
import { RunnerPanel } from "@/components/dev/RunnerPanel";

export const Route = createFileRoute("/dev")({
  head: () => ({
    meta: [
      { title: "Dev playground — Beat the Drop" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: DevPage,
});

const NAMES = [
  "Alpha",
  "Bravo",
  "Charlie",
  "Delta",
  "Echo",
  "Foxtrot",
  "Golf",
  "Hotel",
  "India",
  "Juliet",
  "Kilo",
  "Lima",
  "Mike",
  "November",
  "Oscar",
  "Papa",
  "Quebec",
  "Romeo",
  "Sierra",
  "Tango",
];

type BotState = "joining" | "lobby" | "thinking" | "locked" | "wagered" | "reveal" | "error";

type Bot = {
  playerId?: string;
  playerKey?: string;
  key: string;
  name: string;
  sessionId: string;
  state: BotState;
  pick: number | null;
  score: number;
  error?: string;
};

function DevPage() {
  const joinFn = useServerFn(joinRoom);
  const lockFn = useServerFn(lockAnswer);
  const wagerFn = useServerFn(submitWager);
  const lockFinalFn = useServerFn(lockFinalAnswer);

  const [roomCode, setRoomCode] = useState<string>("");
  const [roomId, setRoomId] = useState<string>("");
  const [roomPhase, setRoomPhase] = useState<string>("");
  const [count, setCount] = useState(4);
  const [delay, setDelay] = useState(1200);
  const [bots, setBots] = useState<Bot[]>([]);
  const botsRef = useRef<Bot[]>([]);
  const roomStateRef = useRef<unknown>(null);
  const qaRef = useRef<QAPanelRef | null>(null);
  const questionRef = useRef("");
  const botAttemptsRef = useRef(new Map<string, { dueAt: number; submitted: boolean }>());
  const delayRef = useRef<number>(delay);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const newRoom = useCallback(() => {
    setBots([]);
    questionRef.current = "";
    botAttemptsRef.current.clear();
    setRoomCode("");
    setRoomId("");
    iframeRef.current?.contentWindow?.postMessage({ type: "parent:new-room" }, "*");
  }, []);

  useEffect(() => {
    delayRef.current = delay;
  }, [delay]);
  useEffect(() => {
    botsRef.current = bots;
  }, [bots]);

  const updateBot = useCallback((key: string, patch: Partial<Bot>) => {
    setBots((prev) => prev.map((b) => (b.key === key ? { ...b, ...patch } : b)));
  }, []);

  // Receive room code from host iframe
  useEffect(() => {
    function onMsg(e: MessageEvent) {
      const data = e.data as { type?: string; code?: string; id?: string } | null;
      if (data?.type === "host:room" && data.code) {
        setRoomCode(data.code);
        if (data.id) setRoomId(data.id);
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Spawn a single bot (join + add to list)
  const spawnBot = useCallback(
    async (index: number) => {
      if (!roomCode) return;
      const name = `${NAMES[index % NAMES.length]}${index >= NAMES.length ? Math.floor(index / NAMES.length) + 1 : ""}`;
      const sessionId = newId();
      const key = `${sessionId}`;
      const bot: Bot = { key, name, sessionId, state: "joining", pick: null, score: 0 };
      setBots((prev) => [...prev, bot]);
      try {
        const result = await joinFn({ data: { roomCode, nickname: name, sessionId } });
        updateBot(key, { state: "lobby", playerId: result.playerId });
      } catch (e) {
        updateBot(key, { state: "error", error: (e as Error).message });
      }
    },
    [roomCode, joinFn, updateBot],
  );

  // Spawn N bots
  const spawnAll = useCallback(
    async (n?: number) => {
      if (!roomCode) return;
      const target = typeof n === "number" ? n : count;
      setBots([]);
      questionRef.current = "";
      botAttemptsRef.current.clear();
      for (let i = 0; i < target; i++) {
        await spawnBot(i);
      }
    },
    [roomCode, count, spawnBot],
  );

  const addOne = useCallback(() => {
    void spawnBot(botsRef.current.length);
  }, [spawnBot]);

  const stopAll = useCallback(() => {
    setBots([]);
    questionRef.current = "";
    botAttemptsRef.current.clear();
  }, []);

  // Watch room phase and drive bot answers
  useEffect(() => {
    if (!roomId || bots.length === 0) return;

    let disposed = false;
    let reading = false;
    async function tick() {
      if (disposed || reading) return;
      reading = true;
      try {
        const { data: room } = await supabase
          .from("rooms")
          .select(
            "phase, round_number, current_question_id, question_started_at, question_duration_ms, dropped_indexes, sudden_death_session_ids",
          )
          .eq("id", roomId)
          .maybeSingle();
        if (disposed || !room) return;
        roomStateRef.current = room;
        setRoomPhase(room.phase ?? "");

        const phase = room.phase;
        const wagering = phase === "final_wager";
        const final = phase === "final_question";
        const tiebreaker = phase === "sudden_death";
        const takingAnswers = phase === "question" || final || tiebreaker;
        if (!wagering && (!takingAnswers || !room.question_started_at)) {
          if (
            questionRef.current &&
            (phase === "lobby" || phase === "reveal" || phase === "final_reveal")
          ) {
            questionRef.current = "";
            botAttemptsRef.current.clear();
            for (const bot of botsRef.current) {
              if (!bot.playerId || bot.state === "error") continue;
              updateBot(
                bot.key,
                phase === "lobby"
                  ? { state: "lobby", pick: null, error: undefined }
                  : { state: "reveal" },
              );
            }
          }
          return;
        }

        const roundKey = `${roomId}:${phase}:${room.current_question_id ?? ""}:${room.question_started_at ?? ""}`;
        const now = Date.now();
        if (roundKey !== questionRef.current) {
          questionRef.current = roundKey;
          botAttemptsRef.current.clear();
        }
        const opensAt = wagering ? now : Date.parse(room.question_started_at!);
        const closesAt = opensAt + (room.question_duration_ms ?? 20_000);
        if (!Number.isFinite(opensAt) || now >= closesAt - 350) return;
        const choices = [0, 1, 2, 3].filter(
          (index) => phase !== "question" || !room.dropped_indexes?.includes(index),
        );
        if (choices.length === 0) return;

        for (const bot of botsRef.current) {
          if (!bot.playerId) continue;
          if (
            tiebreaker &&
            !(bot.playerKey && room.sudden_death_session_ids?.includes(bot.playerKey))
          ) continue;
          let attempt = botAttemptsRef.current.get(bot.key);
          if (!attempt) {
            const delayMs = Math.max(250, delayRef.current + Math.random() * 800 - 400);
            attempt = { dueAt: Math.min(opensAt + delayMs, closesAt - 1_000), submitted: false };
            botAttemptsRef.current.set(bot.key, attempt);
            updateBot(bot.key, { state: "thinking", pick: null, error: undefined });
          }
          if (attempt.submitted || now < attempt.dueAt || (!wagering && now < opensAt + 200)) {
            continue;
          }

          attempt.submitted = true;
          const currentAttempt = attempt;
          const identity = { roomCode, sessionId: bot.sessionId };
          const pick = choices[Math.floor(Math.random() * choices.length)];
          const wager = Math.floor(bot.score * (0.25 + Math.random() * 0.35));
          const submit = wagering
            ? wagerFn({ data: { ...identity, wager } })
            : (final ? lockFinalFn : lockFn)({ data: { ...identity, answerIndex: pick } });
          void submit
            .then(() => {
              if (botAttemptsRef.current.get(bot.key) !== currentAttempt) return;
              updateBot(bot.key, { state: wagering ? "wagered" : "locked", pick: wagering ? null : pick });
              emitDebug({
                type: "bot.action",
                bot: bot.name,
                phase,
                roundNumber: room.round_number ?? 0,
                ...(wagering ? { wager } : {}),
              });
            })
            .catch((error: unknown) => {
              if (botAttemptsRef.current.get(bot.key) !== currentAttempt) return;
              const message = error instanceof Error ? error.message : "Could not save answer";
              if (message === "Read the question first" || message === "That answer was eliminated") {
                currentAttempt.submitted = false;
                return;
              }
              updateBot(bot.key, { state: "error", error: message });
            });
        }
      } finally {
        reading = false;
      }
    }

    void tick();
    const answerInterval = setInterval(() => void tick(), 750);
    const channel = supabase
      .channel(`dev-rig-${roomId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
        () => void tick(),
      )
      .subscribe();

    // Poll scores
    const scoreInterval = setInterval(async () => {
      const ids = botsRef.current.flatMap((b) => (b.playerId ? [b.playerId] : []));
      if (ids.length === 0) return;
      const { data } = await supabase
        .from("players")
        .select("id, score, session_id")
        .eq("room_id", roomId)
        .in("id", ids);
      if (!data) return;
      const byId = new Map(data.map((player) => [player.id, player]));
      setBots((prev) =>
        prev.map((bot) => {
          const player = byId.get(bot.playerId ?? "");
          return player ? { ...bot, score: player.score, playerKey: player.session_id } : bot;
        }),
      );
    }, 2000);

    return () => {
      disposed = true;
      void supabase.removeChannel(channel);
      clearInterval(answerInterval);
      clearInterval(scoreInterval);
    };
  }, [roomId, bots.length, lockFn, lockFinalFn, wagerFn, roomCode, updateBot]);

  const ready = roomCode.length === 4;

  return (
    <main className="flex h-screen flex-col bg-zinc-950 text-zinc-100">
      <header className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-2">
        <Link to="/" className="text-xs text-zinc-400 hover:text-zinc-100">
          ← Home
        </Link>
        <h1 className="text-sm font-bold">Dev playground</h1>
        <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-xs">
          Room: <span className="text-emerald-400">{roomCode || "····"}</span>
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            <span className="text-zinc-400">Bots</span>
            <input
              type="number"
              min={1}
              max={20}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className="w-14 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 outline-none focus:border-zinc-500"
            />
          </label>
          <label className="flex items-center gap-1">
            <span className="text-zinc-400">Delay</span>
            <input
              type="number"
              min={0}
              max={15000}
              step={100}
              value={delay}
              onChange={(e) => setDelay(Math.max(0, Math.min(15000, Number(e.target.value) || 0)))}
              className="w-20 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 outline-none focus:border-zinc-500"
            />
          </label>

          <button
            onClick={() => void spawnAll()}
            disabled={!ready}
            className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-40"
          >
            ▶ Spawn {count}
          </button>
          <button
            onClick={addOne}
            disabled={!ready || bots.length >= 20}
            className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-900 disabled:opacity-40"
          >
            + Add
          </button>
          <button
            onClick={stopAll}
            disabled={bots.length === 0}
            className="rounded border border-red-500/60 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-40"
          >
            ■ Clear bots
          </button>
          <button
            onClick={newRoom}
            className="rounded border border-amber-500/60 px-3 py-1.5 text-xs text-amber-300 hover:bg-amber-500/10"
          >
            🔄 New room
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Host iframe */}
        <div className="flex-1 min-w-0 bg-black">
          <iframe
            ref={iframeRef}
            src="/host"
            title="Host view"
            className="h-full w-full border-0"
          />
        </div>

        {/* Bot rail */}
        <aside className="flex w-[320px] flex-col border-l border-zinc-800 bg-zinc-950">
          <div className="border-b border-zinc-800 px-3 py-2 text-xs uppercase tracking-wider text-zinc-400">
            Bots ({bots.length})
          </div>
          <div className="flex-1 overflow-auto">
            {bots.length === 0 ? (
              <div className="p-4 text-center text-xs text-zinc-500">
                {ready
                  ? "Click Spawn to fill the lobby with bots."
                  : "Waiting for host iframe to generate a room code…"}
              </div>
            ) : (
              <ul className="divide-y divide-zinc-900">
                {bots.map((b) => (
                  <BotRow key={b.key} bot={b} />
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-zinc-800 px-3 py-2 text-[10px] text-zinc-500">
            Drive the game from the host view. Bots pick a random available answer once voting
            opens.
          </div>
        </aside>

        {/* QA harness */}
        <QAPanel ref={qaRef} roomCode={roomCode} roomPhase={roomPhase} />

        {/* Automated runner */}
        <RunnerPanel
          roomCode={roomCode}
          hostIframe={iframeRef.current}
          spawnBots={async (n) => {
            await spawnAll(n);
          }}
          botCount={count}
          qaRef={qaRef}
          getBots={() => botsRef.current}
          getRoomState={() => roomStateRef.current}
        />
      </div>
    </main>
  );
}

function BotRow({ bot }: { bot: Bot }) {
  const dot =
    bot.state === "error"
      ? "bg-red-500"
      : bot.state === "joining"
        ? "bg-yellow-500 animate-pulse"
        : bot.state === "thinking"
          ? "bg-blue-500 animate-pulse"
          : bot.state === "locked"
            ? "bg-purple-400"
            : bot.state === "reveal"
              ? "bg-emerald-500"
              : "bg-zinc-500";
  const letters = ["A", "B", "C", "D"];
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
      <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1 truncate font-medium">{bot.name}</span>
      <span className="font-mono text-[10px] uppercase text-zinc-500">{bot.state}</span>
      <span className="w-5 text-center font-mono text-[10px] text-zinc-300">
        {bot.pick !== null ? letters[bot.pick] : "–"}
      </span>
      <span className="w-10 text-right font-mono text-zinc-200">{bot.score}</span>
      {bot.error && <p className="w-full pl-4 text-xs text-red-300">{bot.error}</p>}
    </li>
  );
}
