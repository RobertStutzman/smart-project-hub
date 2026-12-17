import { Mixer, Line, SideResult, ballot, directions } from "@/components/show/SideB";
import { ShowMark } from "@/components/show/ShowMark";
import { toast } from "sonner";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { heartbeatPlayer, readPlayerGameState, joinRoom } from "@/lib/rooms.functions";
import {
  lockAnswer,
  activate2x,
  readSaboteurClue,
  submitWager,
  lockFinalAnswer,
  submitAsymEntry,
  submitAsymVote,
} from "@/lib/game.functions";
import type { AsymFormat } from "@/lib/asymmetry";
import { ASYM_LABELS } from "@/lib/asymmetry";
import { loadPlayerSession, clearPlayerSession } from "@/lib/player-session";
import { supabase } from "@/integrations/supabase/client";
import { useWakeLock } from "@/hooks/use-wake-lock";
import {
  ANSWER_LETTERS,
  AnswerGrid,
  AnswerStatus,
  type AnswerIndex,
} from "@/components/AnswerGrid";
import { mirrorLetters, WILDCARD_RULES, type Wildcard } from "@/lib/wildcards";
import { GlitchOverlay } from "@/components/host/GlitchOverlay";
import { WildcardOutcomeCard } from "@/components/WildcardOutcome";
import { AudienceSoundboard } from "@/components/AudienceSoundboard";

import { Haptics } from "@/hooks/use-haptics";
import { play, stopMusic } from "@/lib/sound-engine";
import { AccessibilityToggle } from "@/components/AccessibilityToggle";
import { PlayerWagerStage } from "@/components/play/PlayerWagerStage";
import { PlayerAnswerReveal } from "@/components/play/PlayerAnswerReveal";
import { revealRanks } from "@/lib/reveal";
import { PlayerVictoryScreen } from "@/components/play/PlayerVictoryScreen";
import { t } from "@/lib/i18n";
import {
  applyPlayerToStandings,
  estimateServerClockOffset,
  questionReadSecondsLeft,
} from "@/lib/player-sync";

export const Route = createFileRoute("/play")({
  head: () => ({
    meta: [
      { title: "Playing — Beat the Drop Trivia" },
      { name: "description", content: "Your mobile controller for the trivia round." },
      { name: "viewport", content: "width=device-width, initial-scale=1, maximum-scale=1" },
    ],
  }),
  component: PlayPage,
  errorComponent: PlayRouteError,
});

function PlayRouteError({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  return (
    <main className="grid min-h-screen place-items-center bg-zinc-950 px-6 text-amber-50">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-3xl font-black text-amber-200">Controller didn’t load</h1>
        <p className="mt-3 text-sm text-amber-100/75">
          Refresh this page. If it still fails, go back to join and enter the game PIN again.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            onClick={reset}
            className="rounded-full bg-amber-300 px-5 py-3 text-sm font-bold uppercase tracking-wider text-amber-950"
          >
            Try again
          </button>
          <a
            href="/join"
            className="rounded-full border border-amber-300/30 px-5 py-3 text-sm font-bold uppercase tracking-wider text-amber-100"
          >
            Rejoin
          </a>
        </div>
      </div>
    </main>
  );
}

type RoomState = {
  id: string;
  status: string;
  phase: string;
  current_category: string | null;
  current_question_text: string | null;
  current_answers: string[] | null;
  current_correct_index: number | null;
  current_explanation: string | null;
  question_started_at: string | null;
  question_duration_ms: number;
  dropped_indexes: number[];
  is_paused: boolean;
  host_last_seen_at: string;
  wildcard: string | null;
  glitch_active_until: string | null;
  round_number: number;
  sudden_death_session_ids: string[] | null;
  asym_format: string | null;
  asym_prompt: string | null;
  asym_source_session_id: string | null;
  asym_submissions: Record<
    string,
    { text?: string; choice?: "agree" | "disagree"; statements?: string[]; lieIndex?: number }
  > | null;
  asym_votes: Record<string, string | number> | null;
  asym_phase_ends_at: string | null;
};

type Me = {
  id: string;
  nickname: string;
  avatar_url: string | null;
  score: number;
  streak_count: number;
  is_audience: boolean;
  current_answer: number | null;
  current_answer_locked_at: string | null;
  current_round_score: number;
  last_answer_correct: boolean | null;
  used_2x: boolean;
  pending_2x: boolean;
  correct_count: number;
  wrong_count: number;
  fastest_count: number;
  best_streak: number;
  total_response_ms: number;
  answered_count: number;
  final_wager: number;
  final_answer: number | null;
  final_locked_at: string | null;
  comeback_bonus: boolean;
  team: "red" | "blue" | null;
  session_id: string;
};

type LobbyPlayer = {
  id: string;
  session_id: string;
  nickname: string;
  avatar_url: string | null;
  score: number;
  current_round_score?: number;
};

const ROOM_STATE_COLUMNS =
  "id, status, phase, current_category, current_question_text, current_answers, current_correct_index, current_explanation, question_started_at, question_duration_ms, dropped_indexes, is_paused, host_last_seen_at, wildcard, glitch_active_until, round_number, sudden_death_session_ids, asym_format, asym_prompt, asym_source_session_id, asym_submissions, asym_votes, asym_phase_ends_at";

export function PlayPage({
  localPlayer,
}: { localPlayer?: NonNullable<ReturnType<typeof loadPlayerSession>> } = {}) {
  const navigate = useNavigate();
  const heartbeatFn = useServerFn(heartbeatPlayer);
  const joinFn = useServerFn(joinRoom);
  const [switching, setSwitching] = useState(false);
  const roleVersion = useRef(0);
  const lockFn = useServerFn(lockAnswer);
  const activate2xFn = useServerFn(activate2x);
  const readSaboteurClueFn = useServerFn(readSaboteurClue);
  const submitWagerFn = useServerFn(submitWager);
  const lockFinalFn = useServerFn(lockFinalAnswer);
  const submitAsymEntryFn = useServerFn(submitAsymEntry);
  const submitAsymVoteFn = useServerFn(submitAsymVote);
  const [allPlayers, setAllPlayers] = useState<LobbyPlayer[]>([]);
  useWakeLock(true);

  const [session, setSession] = useState<ReturnType<typeof loadPlayerSession>>(null);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [connectionError, setConnectionError] = useState(false);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const [eliminatedFlash, setEliminatedFlash] = useState(false);
  const [wrongFlash, setWrongFlash] = useState(false);
  const wrongFlashFiredRef = useRef<string | null>(null);
  const [answerFeedback, setAnswerFeedback] = useState<{
    key: string;
    saved?: { index: AnswerIndex; lockedAt: string };
    pending?: AnswerIndex;
    failed?: boolean;
  }>();
  const answerInFlight = useRef<string | null>(null);
  const [saboteurClue, setSaboteurClue] = useState<{ startedAt: string; text: string }>();
  const [wagerDraft, setWagerDraft] = useState<number>(0);
  const lastDroppedSig = useRef("");
  const [wrongPicks, setWrongPicks] = useState<number[]>([]);
  const wrongPicksQuestionRef = useRef<string | null>(null);

  useEffect(() => {
    const s = localPlayer ?? loadPlayerSession();
    if (!s) {
      navigate({ to: "/join" });
      return;
    }
    setSession(s);
  }, [navigate, localPlayer]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | undefined;

    setConnectionError(false);
    let reconcileGame: (() => void) | undefined;

    const fetchAll = async () => {
      const { data: r, error: roomError } = await supabase
        .from("rooms")
        .select(ROOM_STATE_COLUMNS)
        .eq("room_code", session.roomCode)
        .maybeSingle();
      if (cancelled) return;
      if (roomError) throw roomError;
      if (!r) {
        clearPlayerSession();
        navigate({ to: "/join" });
        return;
      }
      const p = await readPlayerGameState({ data: { roomId: r.id, sessionId: session.sessionId } });
      if (cancelled) return;
      if (!p) {
        clearPlayerSession();
        navigate({ to: "/join", search: { code: session.roomCode } });
        return;
      }

      const roomId = r.id;
      const playerId = p.id;
      setRoom(r as RoomState);
      setMe(p as Me);
      setConnectionError(false);

      let playerRevision = 0;
      let meRevision = 0;
      const refreshSelf = async () => {
        const revision = ++meRevision;
        const version = roleVersion.current;
        try {
          const own = await readPlayerGameState({ data: { roomId, sessionId: session.sessionId } });
          if (!cancelled && own && revision === meRevision && version === roleVersion.current)
            setMe(own as Me);
        } catch {
          // Keep the last snapshot. Realtime reconnect and heartbeat retry.
        }
      };
      let roomRevision = 0;
      let refreshedReveal: string | null = null;
      const loadAllPlayers = async () => {
        const revision = playerRevision;
        const { data: rows } = await supabase
          .from("players")
          .select("id, session_id, nickname, avatar_url, score, current_round_score")
          .eq("room_id", roomId)
          .eq("is_audience", false)
          .order("score", { ascending: true });
        if (!cancelled && revision === playerRevision && rows) {
          setAllPlayers(rows as LobbyPlayer[]);
        }
      };

      const refreshRoom = async () => {
        const revision = roomRevision;
        const { data: currentRoom } = await supabase
          .from("rooms")
          .select(ROOM_STATE_COLUMNS)
          .eq("id", roomId)
          .maybeSingle();
        if (!cancelled && currentRoom && revision === roomRevision)
          setRoom(currentRoom as RoomState);
      };
      reconcileGame = () => {
        void refreshSelf();
        void refreshRoom();
        void loadAllPlayers();
      };
      channel = supabase
        .channel(`play-${roomId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
          (payload) => {
            if (cancelled) return;
            roomRevision++;
            const nextRoom = payload.new as RoomState;
            setRoom(nextRoom);
            if (nextRoom.phase === "reveal" && nextRoom.question_started_at !== refreshedReveal) {
              refreshedReveal = nextRoom.question_started_at;
              void loadAllPlayers();
              void refreshSelf();
            }
          },
        )
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "players", filter: `room_id=eq.${roomId}` },
          applyPlayerChange,
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "players", filter: `room_id=eq.${roomId}` },
          applyPlayerChange,
        )
        .subscribe((status) => {
          if (cancelled || status !== "SUBSCRIBED") return;
          // Reconcile any changes missed before subscribing or while disconnected.
          reconcileGame?.();
        });

      function applyPlayerChange({ new: row }: { new: Record<string, unknown> }) {
        if (cancelled || row.room_id !== roomId) return;
        const next = row as unknown as Me & LobbyPlayer;
        playerRevision++;
        if (next.id === playerId) void refreshSelf();
        setAllPlayers((prev) => applyPlayerToStandings(prev, next));
      }
    };

    void fetchAll().catch(() => {
      if (!cancelled) setConnectionError(true);
    });

    const syncClock = async () => {
      const sentAt = Date.now();
      try {
        const result = await heartbeatFn({
          data: { roomCode: session.roomCode, sessionId: session.sessionId },
        });
        const receivedAt = Date.now();
        if (!cancelled) reconcileGame?.();
        if (!cancelled && result.ok && typeof result.serverTimeMs === "number") {
          const offset = estimateServerClockOffset(sentAt, receivedAt, result.serverTimeMs);
          if (offset !== null) setServerOffsetMs(offset);
        }
      } catch {
        // Preserve the last valid clock offset when temporarily offline.
      }
    };
    void syncClock();
    const heartbeat = setInterval(() => void syncClock(), 15000);

    // Stable clock — always ticks while mounted. Used by the question read /
    // countdown logic; phone never plays background music.
    const tick = setInterval(() => setNow(Date.now()), 250);

    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
      clearInterval(heartbeat);
      clearInterval(tick);
    };
  }, [session, heartbeatFn, navigate, connectionAttempt]);

  // Stop any music that might have been started by an older build when leaving.
  useEffect(() => {
    return () => stopMusic();
  }, []);

  // Detect when MY selected answer just got dropped
  useEffect(() => {
    if (!room || !me) return;
    const sig = `${room.current_question_text}|${(room.dropped_indexes ?? []).join(",")}`;
    if (sig === lastDroppedSig.current) return;
    lastDroppedSig.current = sig;
    if (me.current_answer !== null && (room.dropped_indexes ?? []).includes(me.current_answer)) {
      Haptics.wrong();
      play("wrong");
      setEliminatedFlash(true);
      window.setTimeout(() => setEliminatedFlash(false), 700);
    }
  }, [room?.dropped_indexes, room?.current_question_text, me?.current_answer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reveal feedback haptics + full-screen wrong flash (fires once per question
  // on the question→reveal edge when the player picked wrong).
  useEffect(() => {
    if (room?.phase !== "reveal" || me?.last_answer_correct === null) return;
    if (me?.last_answer_correct) {
      Haptics.correct();
    } else if (me?.last_answer_correct === false) {
      Haptics.wrong();
      const qid = room?.current_question_text ?? "";
      if (wrongFlashFiredRef.current !== qid) {
        wrongFlashFiredRef.current = qid;
        setWrongFlash(true);
        window.setTimeout(() => setWrongFlash(false), 1400);
      }
    }
  }, [room?.phase, me?.last_answer_correct, room?.current_question_text]);

  // Reset local wrong-pick memory whenever the question changes or we leave question phase.
  useEffect(() => {
    const qid = room?.current_question_text ?? null;
    if (wrongPicksQuestionRef.current !== qid) {
      wrongPicksQuestionRef.current = qid;
      setWrongPicks([]);
    }
  }, [room?.current_question_text]);
  useEffect(() => {
    if (room?.phase !== "question" && wrongPicks.length > 0) setWrongPicks([]);
  }, [room?.phase, wrongPicks.length]);

  useEffect(() => {
    if (room?.phase === "final_wager" && !me?.final_locked_at) {
      setWagerDraft((w) => Math.min(w, me?.score ?? 0));
    }
  }, [room?.phase, me?.score, me?.final_locked_at]);

  const roomId = room?.id;
  const startedAt = room?.question_started_at;
  const canReadClue =
    room?.phase === "question" && room.wildcard === "saboteur" && me?.is_audience === false;
  useEffect(() => {
    if (!canReadClue || !session || !roomId || !startedAt) return;
    let cancelled = false;
    void readSaboteurClueFn({ data: { roomId, startedAt, sessionId: session.sessionId } })
      .then((clue) => {
        if (!cancelled && clue?.text) setSaboteurClue({ startedAt, text: clue.text });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [canReadClue, roomId, session, startedAt, readSaboteurClueFn]);

  if (!session || !room) {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-6 text-center text-white/75">
        {connectionError ? (
          <div role="alert">
            <p>Couldn’t connect to the game. Your place is saved.</p>
            <button
              onClick={() => setConnectionAttempt((attempt) => attempt + 1)}
              className="mt-4 rounded-full bg-white/15 px-5 py-3 font-semibold text-white"
            >
              Try again
            </button>
          </div>
        ) : (
          "Loading…"
        )}
      </main>
    );
  }

  // Use the server clock for every server-written timestamp, including host liveness.
  const serverNow = now + serverOffsetMs;
  const hostStale = serverNow - Date.parse(room.host_last_seen_at) > 15000;
  const paused = room.is_paused || hostStale;
  const isAudience = me?.is_audience ?? false;

  const startMs = room.question_started_at ? new Date(room.question_started_at).getTime() : 0;
  const readSecondsLeft = questionReadSecondsLeft(startMs, serverNow);
  const reading = readSecondsLeft > 0 && room.phase === "question";
  const remainingS = room.question_started_at
    ? Math.max(0, room.question_duration_ms / 1000 - Math.max(0, (serverNow - startMs) / 1000))
    : null;

  const finalAnswerPhase = room.phase === "final_question";
  const suddenDeathPhase = room.phase === "sudden_death";
  const activeAnswerPhase = room.phase === "question" || finalAnswerPhase || suddenDeathPhase;
  const answerKey = `${room.id}:${room.phase}:${room.round_number}:${room.question_started_at}`;
  const feedback = answerFeedback?.key === answerKey ? answerFeedback : undefined;
  const questionAnswerKey = `${room.id}:question:${room.round_number}:${room.question_started_at}`;
  const submittedThisQuestion =
    answerFeedback?.key === questionAnswerKey &&
    (answerFeedback.saved !== undefined || answerFeedback.pending !== undefined);
  const awaitingPersonalScore =
    room.phase === "reveal" &&
    room.wildcard !== "roast" &&
    room.wildcard !== "saboteur" &&
    me?.last_answer_correct === null &&
    (me.current_answer !== null || submittedThisQuestion);
  const serverIndex = finalAnswerPhase ? me?.final_answer : me?.current_answer;
  const serverLock = finalAnswerPhase ? me?.final_locked_at : me?.current_answer_locked_at;
  const latestServerAnswer =
    serverLock && serverIndex != null && Date.parse(serverLock) >= startMs
      ? { index: serverIndex, lockedAt: serverLock }
      : undefined;
  const localAnswer = feedback?.saved;
  const savedAnswer =
    latestServerAnswer &&
    (!localAnswer ||
      latestServerAnswer.index === localAnswer.index ||
      Date.parse(latestServerAnswer.lockedAt) >= Date.parse(localAnswer.lockedAt))
      ? latestServerAnswer
      : localAnswer;
  const selectedIndex = savedAnswer?.index ?? null;
  const pendingIndex = feedback?.pending ?? null;
  const letters =
    room.wildcard === "mirror" && !finalAnswerPhase
      ? mirrorLetters(room.current_question_text)
      : ANSWER_LETTERS;
  const eliminated =
    room.phase === "question" &&
    selectedIndex !== null &&
    (room.dropped_indexes ?? []).includes(selectedIndex);
  const answersOpen =
    activeAnswerPhase && !paused && !reading && remainingS !== null && remainingS > 0;
  const answerStatus = reading
    ? "Read the question"
    : pendingIndex !== null
      ? `Saving ${letters[pendingIndex]}…`
      : feedback?.failed
        ? "Answer not saved. Tap to try again."
        : eliminated
          ? `${letters[selectedIndex]} was eliminated.${answersOpen ? " Pick again." : ""}`
          : selectedIndex !== null
            ? `Locked in · ${letters[selectedIndex]}${answersOpen && !suddenDeathPhase ? " · Tap to change" : ""}`
            : remainingS === 0
              ? "Time’s up"
              : "Tap an answer";
  const answerStatusTone =
    feedback?.failed && pendingIndex === null
      ? "error"
      : savedAnswer && !eliminated && pendingIndex === null && !reading
        ? "saved"
        : "neutral";

  // Wildcard derived state
  const rankedAsc = allPlayers; // ascending by score
  const glitchActive =
    room.phase === "question" &&
    room.wildcard === "glitch" &&
    serverNow >= startMs &&
    serverNow < Date.parse(room.glitch_active_until ?? "");
  const wildcardRule = room.wildcard ? WILDCARD_RULES[room.wildcard as Wildcard] : null;

  const toggleAudience = async () => {
    if (!session || switching || localPlayer) return;
    if (
      !isAudience &&
      !window.confirm(
        "Switch to watching only? You won’t be able to answer while watching. If late joins are closed, you may need to wait until the next game to return.",
      )
    )
      return;
    Haptics.tap();
    setSwitching(true);
    try {
      const result = await joinFn({
        data: {
          roomCode: session.roomCode,
          sessionId: session.sessionId,
          nickname: me?.nickname || session.nickname,
          role: isAudience ? "player" : "audience",
        },
      });
      roleVersion.current++;
      setMe((old) => (old ? { ...old, is_audience: result.isAudience } : old));
      setConnectionAttempt((n) => n + 1);
    } catch (e) {
      toast.error((e as Error).message || "Couldn’t switch. Please try again.");
    } finally {
      setSwitching(false);
    }
  };

  const pick = async (index: AnswerIndex) => {
    if (!answersOpen || answerInFlight.current === answerKey || (suddenDeathPhase && savedAnswer))
      return;

    answerInFlight.current = answerKey;
    setAnswerFeedback({ key: answerKey, saved: feedback?.saved, pending: index });
    const submit = finalAnswerPhase ? lockFinalFn : lockFn;

    try {
      await submit({
        data: { roomCode: session.roomCode, sessionId: session.sessionId, answerIndex: index },
      });
      const lockedAt = new Date(Date.now() + serverOffsetMs).toISOString();
      setAnswerFeedback((current) =>
        current?.key === answerKey ? { key: answerKey, saved: { index, lockedAt } } : current,
      );
      const correctIdx = room.current_correct_index;
      if (
        room.phase === "question" &&
        correctIdx != null &&
        correctIdx >= 0 &&
        index !== correctIdx
      ) {
        setWrongPicks((prev) => (prev.includes(index) ? prev : [...prev, index]));
        Haptics.wrong();
        play("wrong");
      } else {
        if (finalAnswerPhase) Haptics.sealed();
        else if (feedback?.saved) Haptics.switchPick();
        else Haptics.lock();
      }
    } catch {
      setAnswerFeedback((current) =>
        current?.key === answerKey
          ? { key: answerKey, saved: current.saved, failed: true }
          : current,
      );
    } finally {
      if (answerInFlight.current === answerKey) answerInFlight.current = null;
    }
  };

  const activatePowerUp = async () => {
    if (!session) return;
    Haptics.correct();
    try {
      await activate2xFn({
        data: { roomCode: session.roomCode, sessionId: session.sessionId },
      });
    } catch {
      /* ignore */
    }
  };

  const sendWager = async (wager: number) => {
    const result = await submitWagerFn({
      data: { roomCode: session.roomCode, sessionId: session.sessionId, wager },
    });
    return result.wager;
  };

  return (
    <main className="buzzer console" data-phase={room.phase}>
      <div className="console-body">
        <header className="station">
          <ShowMark />
          <span>
            Room <b>{session.roomCode}</b>
          </span>
          <details key={room.phase}>
            <summary aria-label="Player options">
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M2 6h20M2 12h20M2 18h20" />
              </svg>
            </summary>
            <div>
              <AccessibilityToggle />
              <button
                onClick={(e) => {
                  e.currentTarget.closest("details")?.removeAttribute("open");
                  void toggleAudience();
                }}
              >
                {isAudience ? "Join as player" : "Watch only"}
              </button>
              <button
                onClick={() => {
                  stopMusic();
                  clearPlayerSession();
                  navigate({ to: "/" });
                }}
              >
                {t("leave")}
              </button>
            </div>
          </details>
        </header>
        <div className="player-strip">
          <b>{me?.nickname ?? session.nickname}</b>
          {me?.team && <span>{me.team} team</span>}
          {isAudience ? (
            <span>Audience</span>
          ) : (
            <strong>
              {(me?.score ?? 0).toLocaleString()} <small>PTS</small>
            </strong>
          )}
        </div>
        {!isAudience && (me?.streak_count ?? 0) >= 3 && (
          <div className="text-center text-sm font-bold text-amber-200">
            {me?.streak_count} streak · 1.1×
          </div>
        )}
        {isAudience ? (
          <>
            <button
              type="button"
              disabled={switching}
              className="min-h-14 w-full rounded-xl bg-amber-300 text-lg font-black text-slate-950"
              onClick={() => void toggleAudience()}
            >
              {switching ? "Joining…" : "Join as player"}
            </button>
            <AudienceSoundboard
              roomCode={session.roomCode}
              nickname={session.nickname}
              sessionId={me?.session_id ?? ""}
            />
          </>
        ) : room.phase === "ended" || room.phase === "credits" ? (
          me ? (
            <PlayerVictoryScreen
              me={me}
              rank={
                rankedAsc.length > 0
                  ? rankedAsc.length - rankedAsc.findIndex((p) => p.session_id === me?.session_id)
                  : 1
              }
              totalPlayers={rankedAsc.length || 1}
              roomCode={session.roomCode}
            />
          ) : null
        ) : (
          <>
            {canReadClue && saboteurClue?.startedAt === room.question_started_at && (
              <aside className="rounded-xl border border-violet-300/60 bg-violet-950 px-3 py-2 text-sm text-violet-100">
                <p className="font-black">Your secret role: Saboteur</p>
                <p>Pitch this decoy: {saboteurClue.text}</p>
                <p>Earn 200 points for each opponent who locks a wrong answer.</p>
              </aside>
            )}
            {room.phase === "reveal" && (
              <WildcardOutcomeCard
                key={room.question_started_at}
                roomId={room.id}
                startedAt={room.question_started_at}
                wildcard={room.wildcard}
              />
            )}

            {/* 2x power-up shown only between rounds */}
            {!me?.used_2x &&
              !me?.pending_2x &&
              (room.phase === "lobby" ||
                room.phase === "leaderboard" ||
                room.phase === "reveal") && (
                <button
                  onClick={() => void activatePowerUp()}
                  className="boost flex w-full flex-col items-stretch gap-1 rounded-2xl border-2 border-violet-400/60 bg-violet-500/20 px-4 py-3 text-left active:scale-[0.98]"
                >
                  <span className="text-sm font-black uppercase tracking-wider text-violet-100">
                    Arm 2× · Once per game
                  </span>
                  <span className="text-[11px] leading-snug text-violet-100/75">
                    Next question only. Double points if right, −200 if wrong.
                  </span>
                </button>
              )}
            {me?.pending_2x && (
              <div className="rounded-2xl border-2 border-violet-400/70 bg-violet-500/15 px-4 py-2 text-center text-xs font-bold uppercase tracking-widest text-violet-100">
                2× armed
              </div>
            )}

            {room.phase === "final_intro" ? (
              <div className="grid flex-1 place-items-center rounded-3xl border-2 border-amber-300/60 bg-gradient-to-br from-amber-500/15 via-black to-black p-8 text-center">
                <div>
                  <div className="text-[10px] font-black uppercase tracking-[0.5em] text-amber-300/90">
                    One question. All on the line.
                  </div>
                  <div
                    className="mt-3 font-display text-5xl font-black uppercase tracking-tight text-transparent [animation:scale-in_0.5s_ease-out]"
                    style={{
                      backgroundImage:
                        "linear-gradient(180deg, oklch(0.97 0.12 90), oklch(0.75 0.20 60))",
                      WebkitBackgroundClip: "text",
                      backgroundClip: "text",
                      filter: "drop-shadow(0 6px 30px oklch(0.85 0.20 70 / 0.55))",
                    }}
                  >
                    ★ Final Drop
                  </div>
                  <div className="mt-6 flex items-center justify-center gap-2 text-xs uppercase tracking-[0.3em] text-amber-200/70">
                    <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-amber-300" />
                    Get ready to wager…
                  </div>
                </div>
              </div>
            ) : room.phase === "final_wager" ? (
              <>
                <PlayerWagerStage
                  score={me?.score ?? 0}
                  wagerDraft={wagerDraft}
                  setWagerDraft={setWagerDraft}
                  locked={!!me?.final_locked_at}
                  lockedWager={me?.final_wager ?? 0}
                  comebackBonus={me?.comeback_bonus}
                  onLock={sendWager}
                />
              </>
            ) : room.phase === "sudden_death" ? (
              (() => {
                const cohort = room.sudden_death_session_ids ?? [];
                const amIn = cohort.includes(me?.session_id ?? "");
                if (!amIn) {
                  return (
                    <div className="grid flex-1 place-items-center rounded-3xl border-2 border-rose-400/60 bg-gradient-to-br from-rose-500/15 via-black to-black p-8 text-center">
                      <div>
                        <div className="text-3xl">⚔</div>
                        <div className="mt-3 text-[10px] uppercase tracking-[0.4em] text-rose-200">
                          Sudden Death
                        </div>
                        <div className="mt-2 text-lg font-bold text-white/90">
                          Watch the screen — first correct answer wins.
                        </div>
                      </div>
                    </div>
                  );
                }
                return (
                  <>
                    <div className="flex items-center justify-between rounded-2xl border-2 border-rose-400/70 bg-rose-500/15 px-4 py-2 backdrop-blur animate-pulse">
                      <div className="text-[10px] font-black uppercase tracking-[0.3em] text-rose-100">
                        ⚔ Sudden Death · First correct wins
                      </div>
                      {remainingS !== null && (
                        <div className="font-mono text-xl font-black text-rose-100">
                          {Math.ceil(remainingS)}s
                        </div>
                      )}
                    </div>
                    <p className="prompt">{room.current_question_text}</p>
                    <AnswerStatus
                      key={savedAnswer?.lockedAt ?? "open"}
                      message={answerStatus}
                      tone={answerStatusTone}
                    />
                    <AnswerGrid
                      disabled={!answersOpen || savedAnswer != null}
                      labels={room.current_answers ?? []}
                      selectedIndex={selectedIndex}
                      pendingIndex={pendingIndex}
                      onPick={(index) => void pick(index)}
                      letterOverrides={letters}
                    />
                  </>
                );
              })()
            ) : room.phase === "final_question" ? (
              <>
                <div className="flex items-center justify-between rounded-2xl border-2 border-amber-300/60 bg-amber-500/10 px-4 py-2 backdrop-blur">
                  <div className="text-[10px] font-bold uppercase tracking-[0.3em] text-amber-300">
                    ★ Final · wagered {me?.final_wager ?? 0}
                  </div>
                  {remainingS !== null && (
                    <div className="font-mono text-xl font-black text-amber-200">
                      {Math.ceil(remainingS)}s
                    </div>
                  )}
                </div>
                <p className="prompt">{room.current_question_text}</p>
                <AnswerStatus
                  key={savedAnswer?.lockedAt ?? "open"}
                  message={answerStatus}
                  tone={answerStatusTone}
                />
                <AnswerGrid
                  disabled={!answersOpen}
                  labels={room.current_answers ?? []}
                  selectedIndex={selectedIndex}
                  pendingIndex={pendingIndex}
                  onPick={(index) => void pick(index)}
                />
              </>
            ) : room.phase === "final_reveal" ? (
              <div className="grid flex-1 place-items-center rounded-3xl border-2 border-amber-300/60 bg-gradient-to-br from-amber-500/15 via-black to-black p-6 text-center">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.4em] text-amber-300">
                    {me?.last_answer_correct ? "Correct!" : "Wrong"}
                  </div>
                  <div
                    className={`mt-2 font-mono text-5xl font-black ${(me?.current_round_score ?? 0) >= 0 ? "text-emerald-300" : "text-rose-300"}`}
                  >
                    {(me?.current_round_score ?? 0) > 0 ? "+" : ""}
                    {me?.current_round_score ?? 0}
                  </div>
                  <div className="mt-4 text-xs uppercase tracking-widest text-white/75">
                    Final score
                  </div>
                  <div className="font-mono text-4xl font-black text-amber-200">
                    {me?.score ?? 0}
                  </div>
                  {room.current_explanation && room.current_explanation.trim().length > 0 && (
                    <div className="mt-5 rounded-3xl border-2 border-amber-300/60 bg-gradient-to-br from-amber-400/20 to-amber-600/10 p-5 text-left shadow-[0_10px_40px_-15px_rgba(251,191,36,0.5)] animate-scale-in">
                      <div className="text-xs font-bold uppercase tracking-[0.35em] text-amber-300">
                        💡 Did you know?
                      </div>
                      <div className="mt-2 text-lg font-semibold leading-relaxed text-amber-50">
                        {room.current_explanation}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : room.phase === "reveal" ? (
              <>
                {awaitingPersonalScore ? (
                  <AnswerStatus message="Scoring your answer…" />
                ) : (
                  me && (
                    <PlayerAnswerReveal
                      correct={me.last_answer_correct}
                      answer={
                        room.current_correct_index === null
                          ? null
                          : (room.current_answers?.[room.current_correct_index] ?? null)
                      }
                      points={me.current_round_score}
                      score={me.score}
                      rank={
                        allPlayers.some((player) => player.id === me.id)
                          ? revealRanks(allPlayers, me)
                          : null
                      }
                      wildcard={room.wildcard}
                    />
                  )
                )}
                {room.current_explanation && room.current_explanation.trim().length > 0 && (
                  <div className="max-h-[28vh] shrink-0 overflow-y-auto rounded-3xl border-2 border-amber-300/60 bg-gradient-to-br from-amber-400/20 to-amber-600/10 p-3 text-center shadow-[0_10px_40px_-15px_rgba(251,191,36,0.5)] animate-scale-in">
                    <div className="text-[10px] font-bold uppercase tracking-[0.35em] text-amber-300">
                      💡 Did you know?
                    </div>
                    <div className="mt-1.5 text-sm font-semibold leading-relaxed text-amber-50 sm:text-base">
                      {room.current_explanation}
                    </div>
                  </div>
                )}
              </>
            ) : room.phase === "question" ? (
              <>
                {(() => {
                  const WILDCARD_TOP: Record<
                    string,
                    { label: string; border: string; bg: string; text: string; pulse?: boolean }
                  > = {
                    lightning: {
                      label: "⚡ Lightning · 2× pts · 8s",
                      border: "border-rose-400/60",
                      bg: "bg-rose-500/15",
                      text: "text-rose-200",
                      pulse: true,
                    },
                    double_or_nothing: {
                      label: "💀 Double or Nothing · 2× / −150",
                      border: "border-rose-400/60",
                      bg: "bg-rose-500/15",
                      text: "text-rose-200",
                    },
                    first_blood: {
                      label: "🩸 First Blood · fastest only",
                      border: "border-red-400/60",
                      bg: "bg-red-500/15",
                      text: "text-red-200",
                    },
                    underdog: {
                      label: "🐢 Underdog · last place 2×",
                      border: "border-emerald-400/60",
                      bg: "bg-emerald-500/15",
                      text: "text-emerald-200",
                    },
                    roast: {
                      label: "Roast vote · check TV",
                      border: "border-white/20",
                      bg: "bg-white/8",
                      text: "text-white/75",
                    },
                    sudden_drop: {
                      label: "⚠️ Sudden Drop",
                      border: "border-cyan-400/60",
                      bg: "bg-cyan-500/15",
                      text: "text-cyan-200",
                    },
                    mirror: {
                      label: "🪞 Mirror · letters scrambled",
                      border: "border-indigo-400/60",
                      bg: "bg-indigo-500/15",
                      text: "text-indigo-200",
                    },
                    saboteur: {
                      label: "🕵 Saboteur",
                      border: "border-violet-400/60",
                      bg: "bg-violet-500/15",
                      text: "text-violet-200",
                    },
                    glitch: {
                      label: "⚡ Glitch",
                      border: "border-fuchsia-400/60",
                      bg: "bg-fuchsia-500/15",
                      text: "text-fuchsia-200",
                    },
                    heist: {
                      label: "💰 Heist",
                      border: "border-yellow-400/60",
                      bg: "bg-yellow-500/15",
                      text: "text-yellow-200",
                    },
                    blackout: {
                      label: "🌑 Blackout · listen, then lock",
                      border: "border-slate-400/60",
                      bg: "bg-slate-700/30",
                      text: "text-slate-200",
                    },
                  };
                  const wc = room.wildcard ? WILDCARD_TOP[room.wildcard] : null;
                  return (
                    <div className="cue">
                      <div>
                        <b>Q{String(room.round_number).padStart(2, "0")}</b> Round{" "}
                        {Math.ceil(room.round_number / 5)}
                        <strong>{wc?.label ?? room.current_category}</strong>
                      </div>
                      {reading ? (
                        <div className="font-mono text-xl font-black text-amber-300">
                          {Math.ceil(readSecondsLeft)}
                        </div>
                      ) : remainingS !== null && room.phase === "question" ? (
                        <div className="flex items-center gap-3">
                          <PlayerPointsTicker
                            remainingS={remainingS}
                            totalS={room.question_duration_ms / 1000}
                            lockedAt={savedAnswer?.lockedAt ?? null}
                            questionStartedAt={room.question_started_at}
                            hasAnswer={savedAnswer != null && !eliminated}
                          />
                          <div
                            className="dial"
                            data-urgent={remainingS <= 5}
                            style={{
                              backgroundImage: `conic-gradient(var(--arc) ${Math.max(0, Math.min(1, (remainingS * 1000) / room.question_duration_ms)) * 360}deg,#313858 0)`,
                            }}
                          >
                            {Math.ceil(remainingS)}s
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })()}

                {room.current_question_text && room.wildcard !== "roast" && (
                  <div className="prompt">
                    {room.wildcard === "blackout" &&
                    remainingS !== null &&
                    remainingS > Math.max(0, (room.question_duration_ms ?? 25000) / 1000 - 5) ? (
                      <div className="text-sm font-black uppercase tracking-[0.3em] text-slate-200 animate-pulse">
                        🌑 Blackout · Listen
                      </div>
                    ) : (
                      <div className="text-base font-bold leading-snug text-white">
                        {room.current_question_text}
                      </div>
                    )}
                  </div>
                )}

                {reading && wildcardRule && (
                  <p className="px-1 text-sm font-semibold text-amber-100">{wildcardRule}</p>
                )}

                {room.phase === "question" && (
                  <AnswerStatus
                    key={savedAnswer?.lockedAt ?? "open"}
                    message={answerStatus}
                    tone={answerStatusTone}
                  />
                )}

                <div
                  className={`relative shrink-0 ${reading ? "pointer-events-none opacity-50" : ""}`}
                >
                  {glitchActive && <GlitchOverlay />}
                  <AnswerGrid
                    disabled={!answersOpen}
                    hideDropped={room.wildcard === "sudden_drop"}
                    labels={
                      (room.current_answers ?? ["", "", "", ""]) as [string, string, string, string]
                    }
                    droppedIndexes={Array.from(
                      new Set([...(room.dropped_indexes ?? []), ...wrongPicks]),
                    )}
                    selectedIndex={selectedIndex}
                    pendingIndex={pendingIndex}
                    correctIndex={
                      typeof room.current_correct_index === "number" &&
                      me?.current_answer === room.current_correct_index
                        ? room.current_correct_index
                        : null
                    }
                    onPick={(i) => void pick(i)}
                    letterOverrides={letters}
                  />
                </div>
              </>
            ) : room.phase === "asym_intro" ? (
              <section className="side-panel">
                <small>After Hours · Special round</small>
                <h2>
                  {room.asym_format ? ASYM_LABELS[room.asym_format as AsymFormat] : "Special"}
                </h2>
                <p>{room.asym_format && directions[room.asym_format as AsymFormat]}</p>
              </section>
            ) : room.phase === "asym_submit" && room.asym_format ? (
              <AsymSubmitForm
                fmt={room.asym_format as AsymFormat}
                prompt={room.asym_prompt ?? ""}
                sessionId={me?.session_id ?? ""}
                sourceSessionId={room.asym_source_session_id}
                roomCode={session.roomCode}
                submissions={room.asym_submissions ?? {}}
                endsAt={room.asym_phase_ends_at}
                serverNow={serverNow}
                submitFn={({ data }) =>
                  submitAsymEntryFn({ data: { ...data, sessionId: session.sessionId } })
                }
              />
            ) : room.phase === "asym_vote" && room.asym_format ? (
              <AsymVoteForm
                fmt={room.asym_format as AsymFormat}
                prompt={room.asym_prompt ?? ""}
                sessionId={me?.session_id ?? ""}
                sourceSessionId={room.asym_source_session_id}
                submissions={room.asym_submissions ?? {}}
                votes={room.asym_votes ?? {}}
                endsAt={room.asym_phase_ends_at}
                serverNow={serverNow}
                roomCode={session.roomCode}
                voteFn={({ data }) =>
                  submitAsymVoteFn({ data: { ...data, sessionId: session.sessionId } })
                }
              />
            ) : room.phase === "asym_reveal" ? (
              <SideResult
                fmt={room.asym_format}
                entries={room.asym_submissions ?? {}}
                votes={room.asym_votes ?? {}}
                id={me?.session_id ?? ""}
                source={room.asym_source_session_id}
              />
            ) : room.phase === "leaderboard" ? (
              <div className="standings grid flex-1 place-items-center p-6 text-center">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-[0.35em] text-amber-300/80">
                    Standings on TV
                  </div>
                  <div className="mt-3 font-mono text-6xl font-black text-foreground">
                    {me?.score ?? 0}
                  </div>
                  <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.3em] text-white/75">
                    your score
                  </div>
                  {(me?.streak_count ?? 0) >= 2 && (
                    <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-300/15 px-3 py-1 text-sm font-bold text-amber-300">
                      🔥 {me?.streak_count} in a row
                    </div>
                  )}
                  <div className="mt-5 text-xs uppercase tracking-[0.25em] text-white/75 animate-pulse">
                    Next round incoming…
                  </div>
                </div>
              </div>
            ) : (
              <LobbyWaitingCard
                waiting={room.phase === "lobby" && !localPlayer}
                nickname={me?.nickname ?? ""}
                avatarUrl={me?.avatar_url ?? null}
                playerCount={Math.max(1, allPlayers.length)}
              />
            )}
          </>
        )}
      </div>

      {/* Eliminated-answer flash */}
      {eliminatedFlash && (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-4 animate-scale-in">
          <div className="rounded-full border-2 border-rose-300 bg-rose-600/95 px-4 py-2 text-center shadow-[0_10px_30px_-10px_oklch(0.55_0.22_25/0.7)]">
            <div className="text-sm font-black uppercase tracking-[0.25em] text-white">
              Answer eliminated
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-rose-100/90">
              Pick again — fast!
            </div>
          </div>
        </div>
      )}

      {/* Full-screen WRONG flash on reveal when the player picked incorrectly. */}
      {wrongFlash && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-rose-950/70 backdrop-blur-sm animate-scale-in">
          <div className="text-center">
            <div
              className="font-display font-black leading-none text-destructive drop-shadow-[0_10px_30px_oklch(0.55_0.25_25/0.85)]"
              style={{ fontSize: "min(55vw, 55vh)" }}
            >
              ✕
            </div>
            <div className="mt-4 font-display text-3xl font-black uppercase tracking-[0.4em] text-rose-100 sm:text-5xl">
              Wrong
            </div>
          </div>
        </div>
      )}

      {paused && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/90 p-6 backdrop-blur">
          <div className="max-w-sm text-center">
            <div className="mx-auto grid h-14 w-14 animate-pulse place-items-center rounded-2xl bg-destructive/15 text-2xl">
              ⏸
            </div>
            <h3 className="mt-4 text-2xl font-bold">
              {hostStale ? "Reconnecting to the host" : "Game paused"}
            </h3>
            <p className="mt-2 text-sm text-white/75">
              Waiting to resume… your score and place are saved.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}

function PlayerPointsTicker({
  remainingS,
  totalS,
  lockedAt,
  questionStartedAt,
  hasAnswer,
}: {
  remainingS: number;
  totalS: number;
  lockedAt: string | null;
  questionStartedAt: string | null;
  hasAnswer: boolean;
}) {
  // Mirror server-side POINTS_GRACE_MS — first 1.5s of question yields max.
  const GRACE_S = 1.5;
  let points: number;
  if (hasAnswer && lockedAt && questionStartedAt) {
    const elapsed = Math.max(
      0,
      (new Date(lockedAt).getTime() - new Date(questionStartedAt).getTime()) / 1000 - GRACE_S,
    );
    const remainingAtLock = Math.max(0, totalS - elapsed);
    points = Math.max(0, Math.round((remainingAtLock / totalS) * 1000));
  } else {
    const effectiveRemaining = Math.min(totalS, Math.max(0, remainingS) + GRACE_S);
    points = Math.max(0, Math.round((effectiveRemaining / totalS) * 1000));
  }

  const color =
    points >= 500 ? "text-amber-300" : points >= 150 ? "text-amber-400" : "text-rose-400";
  return (
    <div className="flex flex-col items-end leading-none">
      <div className="text-[8px] font-bold uppercase tracking-[0.3em] text-white/75">
        {hasAnswer ? "Pts at lock" : "Up to"}
      </div>
      <div className={`font-mono text-2xl font-black tabular-nums ${color}`}>{points}</div>
    </div>
  );
}

function LobbyWaitingCard({
  waiting,
  nickname,
  avatarUrl,
  playerCount,
}: {
  nickname: string;
  avatarUrl: string | null;
  playerCount: number;
  waiting: boolean;
}) {
  return (
    <section className="greenroom">
      <div className="vinyl">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" />
        ) : (
          <span>{nickname.slice(0, 1).toUpperCase()}</span>
        )}
      </div>
      <strong>Joined as player</strong>
      <h2>{nickname || "Player"}</h2>
      <p>
        {playerCount} {playerCount === 1 ? "player" : "players"} in the room
      </p>
      <div>
        {waiting ? (
          <>
            On the screen with the QR code, press <b>Start show</b>.
          </>
        ) : (
          "Get ready for the next question."
        )}
        <br />
        {waiting
          ? "Then answer here. One player is enough."
          : "Answer here when the choices light up."}
      </div>
    </section>
  );
}

// ── Asymmetry input forms ──────────────────────────────────────────────

function asymSecondsLeft(endsAt: string | null, serverNow: number): number {
  if (!endsAt) return 0;
  return Math.max(0, Math.ceil((Date.parse(endsAt) - serverNow) / 1000));
}

type AsymSub = {
  text?: string;
  choice?: "agree" | "disagree";
  statements?: string[];
  lieIndex?: number;
};

function AsymSubmitForm({
  fmt,
  prompt,
  sessionId,
  sourceSessionId,
  roomCode,
  submissions,
  endsAt,
  serverNow,
  submitFn,
}: {
  fmt: AsymFormat;
  prompt: string;
  sessionId: string;
  sourceSessionId: string | null;
  roomCode: string;
  submissions: Record<string, AsymSub>;
  endsAt: string | null;
  serverNow: number;
  submitFn: (args: {
    data: { roomCode: string; sessionId: string; payload: AsymSub };
  }) => Promise<unknown>;
}) {
  const secs = asymSecondsLeft(endsAt, serverNow);
  const [saved, save] = useState(false);
  const already = saved || !!submissions[sessionId];
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<"agree" | "disagree" | null>(null);
  const [statements, setStatements] = useState<string[]>(["", "", ""]);
  const [lieIndex, setLieIndex] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const isSource = fmt === "two_truths" && sourceSessionId === sessionId;
  const spectator = fmt === "two_truths" && !isSource;

  const send = async (payload: AsymSub) => {
    setBusy(true);
    setErr(null);
    try {
      await submitFn({ data: { roomCode, sessionId, payload } });
      save(true);
      Haptics.lock();
    } catch (e) {
      setErr((e as Error)?.message ?? "Failed");
    } finally {
      setBusy(false);
    }
  };

  const finish = fmt === "finish_sentence";
  const truth = fmt === "two_truths";
  const hot = fmt === "hot_take";
  const ready = hot
    ? choice
    : truth
      ? lieIndex >= 0 && statements.every((v) => v.trim())
      : text.trim();
  function swap(i: number) {
    const j = (i + 1) % 3,
      next = [...statements];
    [next[i], next[j]] = [next[j], next[i]];
    setStatements(next);
    setLieIndex(lieIndex === i ? j : lieIndex === j ? i : lieIndex);
  }
  return (
    <section className="side-panel">
      <header>
        {ASYM_LABELS[fmt]} <b>{secs}s</b>
      </header>
      <h2>
        {finish ? (
          <Line prompt={prompt} ending={text || submissions[sessionId]?.text || ""} />
        ) : (
          prompt
        )}
      </h2>
      {already ? (
        <div className="sealed">
          <small>✓ Locked in</small>
          <h2>{hot ? "Screen down." : "On the record."}</h2>
          {hot ? "When the TV splits, lift your phone." : "Eyes on the TV."}
        </div>
      ) : spectator ? (
        <p>Three stories incoming. Tap the one you think is fake.</p>
      ) : (
        <>
          {hot ? (
            <Mixer pick={setChoice} />
          ) : truth ? (
            <>
              <small>Tap one lie · ↕ swaps positions</small>
              {statements.map((v, i) => (
                <div className="bluff" key={i}>
                  <button aria-label={"Swap statement " + (i + 1)} onClick={() => swap(i)}>
                    ↕
                  </button>
                  <textarea
                    rows={2}
                    aria-label={"Statement " + (i + 1)}
                    value={v}
                    maxLength={120}
                    placeholder={"Statement " + (i + 1)}
                    onChange={(e) =>
                      setStatements(statements.map((t, k) => (i === k ? e.target.value : t)))
                    }
                  />
                  <button aria-pressed={lieIndex === i} onClick={() => setLieIndex(i)}>
                    {lieIndex === i ? "Lie" : "True"}
                  </button>
                </div>
              ))}
            </>
          ) : (
            <>
              <small>
                {finish ? "Live preview above" : "Your anonymous entry"} · {text.length}/160
              </small>
              <textarea
                rows={finish ? 2 : 3}
                maxLength={160}
                placeholder={finish ? "Fill the blank…" : "Your best one-liner…"}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              {!finish && text.trim() && <blockquote>“{text}”</blockquote>}
            </>
          )}
          {err && <p role="alert">{err}</p>}
          <button
            className="commit"
            disabled={busy || !ready || secs <= 0}
            onClick={() =>
              void send(
                hot
                  ? { choice: choice! }
                  : truth
                    ? { statements, lieIndex }
                    : { text: text.trim() },
              )
            }
          >
            {busy
              ? "Sending…"
              : hot
                ? choice
                  ? "Lock " + choice
                  : "Choose a side"
                : truth
                  ? lieIndex < 0
                    ? "Mark the lie"
                    : "Seal lie #" + (lieIndex + 1)
                  : finish
                    ? "Drop the ending"
                    : "Send anonymously"}
          </button>
        </>
      )}
    </section>
  );
}

function AsymVoteForm({
  fmt,
  prompt,
  sessionId,
  sourceSessionId,
  submissions,
  votes,
  endsAt,
  serverNow,
  roomCode,
  voteFn,
}: {
  fmt: AsymFormat;
  prompt: string;
  sessionId: string;
  sourceSessionId: string | null;
  submissions: Record<string, AsymSub>;
  votes: Record<string, string | number>;
  endsAt: string | null;
  serverNow: number;

  roomCode: string;
  voteFn: (args: {
    data: { roomCode: string; sessionId: string; vote: string | number };
  }) => Promise<unknown>;
}) {
  const secs = asymSecondsLeft(endsAt, serverNow);

  const [picked, pick] = useState<string | number>();
  const [saved, save] = useState<string | number>();
  const [error, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const truth = fmt === "two_truths",
    finish = fmt === "finish_sentence";
  const items = truth
    ? (submissions[sourceSessionId ?? ""]?.statements ?? []).map((text, key) => ({
        key,
        label: String(key + 1),
        text,
      }))
    : ballot(submissions).filter((it) => it.key !== sessionId);
  const confirmed = saved ?? votes[sessionId];
  const current = picked ?? confirmed;
  const preview = items.find((it) => it.key === current);
  async function cast(v: string | number) {
    setBusy(true);
    fail(false);
    try {
      await voteFn({ data: { roomCode, sessionId, vote: v } });
      save(v);
      Haptics.lock();
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="side-panel">
      <header>
        {truth ? "Spot the lie" : finish ? "Read it back" : "Crowd vote"} <b>{secs}s</b>
      </header>
      <h2>{finish ? <Line prompt={prompt} ending={preview?.text ?? ""} /> : prompt}</h2>
      {truth && sessionId === sourceSessionId ? (
        <p>Keep a straight face. They’re voting.</p>
      ) : !items.length ? (
        <p>No other entries yet.</p>
      ) : (
        <>
          <small>
            {truth ? "Tap the fake" : finish ? "Tap to audition an ending" : "Tap to nominate"} ·{" "}
            {confirmed != null ? "Vote saved" : "Pick one"}
          </small>
          {items.map((it) => (
            <button
              className="nominee"
              key={it.key}
              disabled={busy || secs <= 0}
              aria-pressed={current === it.key}
              onClick={() => pick(it.key)}
            >
              <b>{it.label}</b>
              {it.text}
            </button>
          ))}
          {error && <p role="alert">Vote failed. Tap again.</p>}
          <button
            className="commit"
            disabled={busy || secs <= 0 || !preview || confirmed === current}
            onClick={() => preview && void cast(preview.key)}
          >
            {busy
              ? "Saving…"
              : !preview
                ? "Select a card"
                : confirmed === current
                  ? "✓ Voted " + preview.label
                  : truth
                    ? "Call bluff #" + preview.label
                    : finish
                      ? "Play ending " + preview.label
                      : "Vote for " + preview.label}
          </button>
        </>
      )}
    </section>
  );
}
