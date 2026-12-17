import {revealCue} from "@/lib/miles"
import { useRecording } from "../show/Booth";
import { RecordMeter } from "../show/Director";
import { useStandings, sting } from "../show/Director";
import { toast } from "sonner";
import { emitDebug } from "@/lib/debug-bus";
import { readHostGamePlayers } from "@/lib/rooms.functions";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import {
  dropWrongAnswer,
  endGame,
  endQuestion,
  nextQuestion,
  setPhase,
  startFinalRound,
  startFinalQuestion,
  scoreFinalRound,
  startSuddenDeath,
  resolveSuddenDeath,
  restartGame,
  finishAsymIntro,
  startAsymRound,
  advanceAsymPhase,
} from "@/lib/game.functions";
import { FinalIntroStage } from "./FinalIntroStage";
import { GlitchOverlay } from "./GlitchOverlay";
import { WildcardOutcomeCard } from "@/components/WildcardOutcome";
import { AsymSubmitStage, AsymVoteStage, AsymRevealStage } from "./AsymStages";
import { computeAsymDeltas } from "@/lib/asymmetry";

import { QuestionStage, DROP_FALL_MS } from "./QuestionStage";
import { TwitchPanel } from "./TwitchPanel";
import { IntroStage } from "./IntroStage";
import { CreditsStage } from "./CreditsStage";
import { cancelElfSpeech, playVoiceUrl } from "@/lib/elf-voice";
import { ASYM_LABELS, ASYM_TAGLINES, type AsymFormat } from "@/lib/asymmetry";

import {
  play,
  playEvent,
  isMuted,
  playRandomDrop,
  startMusic,
  stopCreditsMusic,
  stopWagerBed,
  playCreditsMusic,
  stopMusic,
  duckMusic,
} from "@/lib/sound-engine";
import { playFunnySoundById, preloadFunnyBank } from "@/lib/funny-sounds";
import { FinalWagerStage, FinalRevealStage } from "./FinalStages";
import { WinnerSpotlight } from "./WinnerSpotlight";
import { RoundRecap } from "./RoundRecap";
import { WildcardBanner } from "./WildcardBanner";

import { QRCodeSVG } from "qrcode.react";
import {
  resetExplanationFor,
  markExplanationExpected,
  markExplanationStarted,
  markExplanationEnded,
  getExplanationStateFor,
} from "@/lib/explanation-playback";

type RoomState = {
  id: string;
  room_code: string;
  phase: string;
  current_question_id: string | null;
  current_question_text: string | null;
  current_question_tts_url: string | null;
  current_explanation_tts_url: string | null;
  current_answers: string[] | null;
  current_correct_index: number | null;
  current_explanation: string | null;
  current_category: string | null;
  question_started_at: string | null;
  question_duration_ms: number;
  dropped_indexes: number[];
  wildcard: string | null;
  round_number: number;
  sudden_death_session_ids: string[] | null;
  asym_format: string | null;
  asym_prompt: string | null;
  asym_slot_index: number | null;
  asym_source_session_id: string | null;
  asym_submissions: Record<
    string,
    { text?: string; choice?: "agree" | "disagree"; statements?: string[]; lieIndex?: number }
  > | null;
  asym_votes: Record<string, string | number> | null;
  asym_phase_ends_at: string | null;
  glitch_active_until: string | null;
};

export type WrongPick = {
  questionId: string;
  questionText: string;
  correctText: string;
  picks: { sessionId: string; nickname: string; pickedText: string }[];
};

type Player = {
  id: string;
  session_id: string;
  nickname: string;
  score: number;
  avatar_url: string | null;
  current_answer: number | null;
  current_answer_locked_at: string | null;
  current_round_score: number;
  current_round_fastest: boolean;
  streak_count: number;
  is_audience: boolean;
  final_wager: number;
  final_answer: number | null;
  final_locked_at: string | null;
  best_streak: number;
  fastest_count: number;
  correct_count: number;
  wrong_count: number;
  comeback_bonus: boolean;
  funny_sound_id: string | null;
};

type Props = {
  room: { id: string; roomCode: string; hostSessionId: string };
};

// Elapsed seconds (from question_started_at) at which each wrong answer drops.
// Driven off elapsed time so the elimination sequence ALWAYS plays out,
// even when every player locks in immediately.
const DROP_AT_ELAPSED_S = [8, 13, 17];
// After the final wrong answer drops, hold on the lone correct answer
// for this long before triggering endQuestion / reveal.
const FINAL_HOLD_MS = 2500;

// Stable empty fallbacks — avoid handing children a fresh [] on every tick
// (the timer ticks 4×/sec, and every prop identity change cascades into
// child memo invalidations).
const EMPTY_ANSWERS: string[] = ["", "", "", ""];
const EMPTY_DROPS: number[] = [];

export function HostGameStage({ room }: Props) {
  const [state, setState] = useState<RoomState | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const droppedRef = useRef<Set<number>>(new Set());
  const dropSfxTimersRef = useRef<number[]>([]);
  const endedRef = useRef(false);
  const scoringRetryAt = useRef(0);
  // Preload the funny-sound bank once so the first wrong drop is instant.
  useEffect(() => {
    preloadFunnyBank();
  }, []);

  const phase = state?.phase;
  const previous = useStandings(phase, players);
  useEffect(() => {
    if (phase === "leaderboard") return playEvent("leaderboard");
    if (phase === "question" && state?.wildcard) return sting("rise");
    if (phase === "ended") return sting("champ");
    if (phase === "final_intro") return playEvent("final");
  }, [phase, state?.wildcard]);
  const nextQuestionFn = useServerFn(nextQuestion);
  const finishAsymIntroFn = useServerFn(finishAsymIntro);
  const startAsymRoundFn = useServerFn(startAsymRound);
  const advanceAsymPhaseFn = useServerFn(advanceAsymPhase);

  const dropWrongFn = useServerFn(dropWrongAnswer);
  const endQuestionFn = useServerFn(endQuestion);
  const setPhaseFn = useServerFn(setPhase);
  const restartGameFn = useServerFn(restartGame);
  const endGameFn = useServerFn(endGame);
  const startFinalRoundFn = useServerFn(startFinalRound);
  const startFinalQuestionFn = useServerFn(startFinalQuestion);
  const startSuddenDeathFn = useServerFn(startSuddenDeath);
  const resolveSuddenDeathFn = useServerFn(resolveSuddenDeath);
  const scoreFinalRoundFn = useServerFn(scoreFinalRound);

  // Fetch room + players, subscribe to realtime
  useEffect(() => {
    let cancelled = false;
    let roomRevision = 0;
    const load = async () => {
      const revision = roomRevision;
      const { data: r } = await supabase
        .from("rooms")
        .select(
          "id, room_code, phase, current_question_id, current_question_text, current_media_url, current_media_type, current_question_tts_url, current_explanation_tts_url, current_answers, current_correct_index, current_explanation, current_category, question_started_at, question_duration_ms, dropped_indexes, wildcard, round_number, sudden_death_session_ids, asym_format, asym_prompt, asym_slot_index, asym_source_session_id, asym_submissions, asym_votes, asym_phase_ends_at, glitch_active_until",
        )
        .eq("id", room.id)
        .maybeSingle();
      if (!cancelled && revision === roomRevision && r) setState(r as RoomState);
      const ps = await readHostGamePlayers({
        data: { roomId: room.id, hostSessionId: room.hostSessionId },
      });
      if (!cancelled && ps) {
        setPlayers(ps as Player[]);
      }
    };
    const refresh = () => {
      void load().catch(() => {});
    };
    refresh();

    const channel = supabase
      .channel(`host-game-${room.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `id=eq.${room.id}` },
        (payload) => {
          if (cancelled || !payload.new) return;
          roomRevision++;
          setState(payload.new as RoomState);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "players", filter: `room_id=eq.${room.id}` },
        refresh,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refresh();
      });

    // 250ms is enough granularity for timer/drop orchestration and avoids
    // re-rendering this large component 10x/sec.
    const tick = window.setInterval(() => setNow(Date.now()), 250);

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
      window.clearInterval(tick);
    };
  }, [room.id, room.hostSessionId]);

  // Reset orchestrator refs on each new question
  useEffect(() => {
    droppedRef.current = new Set();
    endedRef.current = false;
    scoringRetryAt.current = 0;
    for (const t of dropSfxTimersRef.current) window.clearTimeout(t);
    dropSfxTimersRef.current = [];
  }, [state?.question_started_at]);
  useEffect(() => {
    return () => {
      for (const t of dropSfxTimersRef.current) window.clearTimeout(t);
      dropSfxTimersRef.current = [];
    };
  }, []);

  // The existing question and explanation recordings remain optional. Always
  // resolve the reveal latch, including on skip, muted output or media failure.
  const [reading, setReading] = useState(false);
  const [track, setTrack] = useState<HTMLAudioElement | null>(null);
  const readId = state?.current_question_id;
  const explanation = phase === "reveal" || phase === "final_reveal";
  const readUrl = explanation
    ? state?.current_explanation_tts_url
    : phase === "question" || phase === "final_question"
      ? state?.current_question_tts_url
      : null;
  const stopRead = useRef<() => void>(() => {});
  useEffect(() => {
    if (!readId || !readUrl) return;
    let active = true;
    if (explanation) {
      resetExplanationFor(readId);
      markExplanationExpected(readId);
    }
    const finish = () => {
      if (!active) return;
      active = false;
      setReading(false);
      setTrack(null);
      duckMusic(false);
      if (explanation) markExplanationEnded(readId);
    };
    const timer = window.setTimeout(
      () => {
        if (isMuted()) {
          finish();
          return;
        }
        setReading(true);
        void playVoiceUrl(readUrl, {
          priority: 1,
          onStart: (audio) => {
            if (active) {
              setTrack(audio);
              duckMusic(true);
              if (explanation) markExplanationStarted(readId);
            }
          },
          onEnd: finish,
        }).then(finish, finish);
      },
      explanation ? 2400 : 2000,
    );
    const stop = () => {
      window.clearTimeout(timer);
      if (active) {
        cancelElfSpeech();
        finish();
      }
    };
    stopRead.current = stop;
    return stop;
  }, [readId, readUrl, explanation, phase]);
  const skipRead = reading ? (
    <button className="skip-read" onClick={() => stopRead.current()}>
      {track && <RecordMeter audio={track} />}Skip narration ›
    </button>
  ) : null;

  // Orchestrator: schedule drops and end based on elapsed
  useEffect(() => {
    if (!state || state.phase !== "question" || !state.question_started_at) return;
    const startMs = new Date(state.question_started_at).getTime();
    const durationMs = state.question_duration_ms;
    const elapsedS = (now - startMs) / 1000;
    const remainingS = Math.max(0, durationMs / 1000 - elapsedS);

    // tick sfx in last 5s
    if (
      remainingS <= 5 &&
      remainingS > 0 &&
      Math.floor(remainingS) !== Math.floor(remainingS + 0.1)
    ) {
      play("tick");
    }

    // schedule drops based on ELAPSED time so the elimination sequence
    // always plays out, regardless of how fast players lock in.
    const skipDrops =
      state.wildcard === "lightning" ||
      state.wildcard === "sudden_drop" ||
      state.wildcard === "saboteur";
    if (!skipDrops)
      DROP_AT_ELAPSED_S.forEach((thresholdElapsed, idx) => {
        if (elapsedS >= thresholdElapsed && !droppedRef.current.has(idx)) {
          droppedRef.current.add(idx);
          dropWrongFn({
            data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
          })
            .then((res) => {
              const droppedIndex = res?.dropped;
              if (droppedIndex == null) return;
              // Identify guilty players for this tile.
              const guilty = players.filter(
                (p) => !p.is_audience && p.current_answer === droppedIndex,
              );
              if (guilty.length === 0) {
                // No one picked this — play the generic environmental drop.
                const sfxId = window.setTimeout(() => playRandomDrop(), DROP_FALL_MS);
                dropSfxTimersRef.current.push(sfxId);
                return;
              }
              // Each guilty player's signature funny noise IS the drop sound.
              // Stagger slightly so multiple players overlap into chaotic
              // comedy instead of one wall of sound. No generic SFX layered
              // on top — players' assigned sounds stay distinct and stable.
              guilty.forEach((p, i) => {
                const tid = window.setTimeout(
                  () => playFunnySoundById(p.funny_sound_id, p.session_id ?? p.id),
                  DROP_FALL_MS + i * 120,
                );
                dropSfxTimersRef.current.push(tid);
              });
            })
            .catch(() => {
              // If the server call fails, still play a generic drop so the
              // moment doesn't go silent.
              const sfxId = window.setTimeout(() => playRandomDrop(), DROP_FALL_MS);
              dropSfxTimersRef.current.push(sfxId);
            });
        }
      });

    // End the question only AFTER all wrong answers have dropped + a hold.
    // No early fast-forward — the elimination IS the show.
    const allDropsScheduled = droppedRef.current.size >= DROP_AT_ELAPSED_S.length;
    const lastDropElapsed = DROP_AT_ELAPSED_S[DROP_AT_ELAPSED_S.length - 1];
    const elapsedSinceLastDropMs = (elapsedS - lastDropElapsed) * 1000;
    const finalHoldDone = allDropsScheduled && elapsedSinceLastDropMs >= FINAL_HOLD_MS;

    if ((remainingS <= 0 || finalHoldDone) && !endedRef.current && now >= scoringRetryAt.current) {
      endedRef.current = true;
      endQuestionFn({
        data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
      })
        .then((result) => {
          if (!result.ok && !result.alreadyScored) throw new Error("Scoring did not finish");
          toast.dismiss("game-scoring");
        })
        .catch(() => {
          scoringRetryAt.current = Date.now() + 2500;
          endedRef.current = false;
          toast.error("Could not save scores. Retrying…", { id: "game-scoring" });
        });
    }
  }, [state, now, players, dropWrongFn, endQuestionFn, room.roomCode, room.hostSessionId]);

  // Phase changes own the bed. Portrait clips duck it on actual playback.
  useEffect(
    () => () => {
      stopMusic(true);
      stopCreditsMusic(0);
      stopWagerBed(0);
    },
    [],
  );
  useEffect(() => {
    if (!state) return;
    if (state.phase === "asym_submit" || state.phase === "asym_intro") {
      startMusic("lobby");
    } else if (state.phase === "asym_vote") {
      startMusic("tense", 760);
    } else if (state.phase === "asym_reveal") {
      stopMusic(true);
    } else if (state.phase === "question") {
      startMusic("tense", 380);
      void import("@/lib/sound-engine").then((m) => m.stopWagerBed(400));
    } else if (state.phase === "final_question") {
      // Final question: cinematic orchestral bed (no beepy heartbeat).
      stopMusic();
      void import("@/lib/sound-engine").then((m) => m.playWagerBed(0.38));
    } else if (state.phase === "reveal" || state.phase === "final_reveal") {
      stopMusic();
      void import("@/lib/sound-engine").then((m) => m.stopWagerBed(500));
    } else if (state.phase === "intro") {
      stopMusic(true);
    } else if (state.phase === "lobby" || state.phase === "leaderboard") {
      // Lobby plays the trivia bed under the crowd ambience.
      startMusic("lobby", 600);
      void import("@/lib/sound-engine").then((m) => m.stopWagerBed(400));
    } else if (state.phase === "final_intro" || state.phase === "final_wager")
      startMusic("tense", 520);
    else if (state.phase === "ended" || state.phase === "credits")
      playCreditsMusic(state.phase === "ended" ? 0.34 : 0.22);
    else stopMusic();
  }, [state?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Final round orchestrator ─────────────────────────────────────────
  // Split into two effects: timer-driven phases (no `now` dep, so setTimeouts
  // aren't cancelled 4x/sec by the heartbeat) and poll-driven phases (need
  // `now` to detect when the question/sudden-death timer expires).
  const finalAdvancedRef = useRef<string>("");

  // Stable signatures so the timer effect doesn't re-run on every `players`
  // identity change. Locked-count flips wager → final_question fast.
  const stateId = state?.id;
  const suddenDeathKey = state?.sudden_death_session_ids?.join(",") ?? "";
  const finalLockedCount = useMemo(
    () => players.filter((p) => !p.is_audience && !!p.final_locked_at).length,
    [players],
  );
  const livePlayers = useMemo(() => players.filter((p) => !p.is_audience), [players]);
  const liveCount = livePlayers.length;
  const topScoreTied = useMemo(() => {
    if (phase !== "final_reveal") return false;
    const top = livePlayers.reduce((m, p) => Math.max(m, p.score), 0);
    return livePlayers.filter((p) => p.score === top).length > 1;
  }, [phase, livePlayers]);

  // Effect A — timer-based phase advances. NO `now` in deps.
  useEffect(() => {
    if (!state) return;

    // Intro splash → flip to wager after the dramatic beat plays
    if (phase === "final_intro") {
      const key = `intro-${stateId}`;
      if (finalAdvancedRef.current === key) return;
      const id = window.setTimeout(() => {
        finalAdvancedRef.current = key;
        setPhaseFn({
          data: {
            roomCode: room.roomCode,
            hostSessionId: room.hostSessionId,
            phase: "final_wager",
          },
        }).catch(() => {});
      }, 10000);
      return () => window.clearTimeout(id);
    }

    // Wager → start question after 30s OR 1.5s after all live players locked
    if (phase === "final_wager") {
      const allLocked = liveCount > 0 && finalLockedCount >= liveCount;
      const key = `wager-${stateId}`;
      let cancelled = false;
      let timer: number;
      const fire = () => {
        if (finalAdvancedRef.current === key) return;
        finalAdvancedRef.current = key;
        startFinalQuestionFn({
          data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
        })
          .then(() => toast.dismiss("game-scoring"))
          .catch(() => {
            if (cancelled) return;
            finalAdvancedRef.current = "";
            toast.error("Could not start the final question. Retrying…", { id: "game-scoring" });
            timer = window.setTimeout(fire, 2500);
          });
      };
      const delay = allLocked ? 1500 : 30000;
      timer = window.setTimeout(fire, delay);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    // Reveal → end after the "Did you know?" explanation actually finishes
    // (mirrors useRevealAutoAdvance). Fixed-timer cutoffs would clip the TTS.
    // Skip when top score is tied; the host triggers sudden death.
    if (phase === "final_reveal") {
      if (topScoreTied) return;
      const key = `reveal-${stateId}-${suddenDeathKey}`;
      if (finalAdvancedRef.current === key) return;

      const qid = state.current_question_id ?? null;
      const hasExplanation = !!state.current_explanation_tts_url;
      const MIN_HOLD_MS = 7000; // never snap the winner up faster than the old timer
      const SPEECH_START_DEADLINE_MS = 6500;
      const SAFETY_CAP_MS = 18000;
      const POLL_MS = 200;
      const start = Date.now();

      let pollId: number | null = null;
      let cancelled = false;
      let sawSpeech = false;

      const fire = () => {
        if (finalAdvancedRef.current === key || cancelled) return;
        finalAdvancedRef.current = key;
        endGameFn({
          data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
        }).catch(() => {});
      };

      void import("@/lib/elf-voice").then(({ isElfSpeaking }) => {
        if (cancelled || finalAdvancedRef.current === key) return;
        pollId = window.setInterval(() => {
          if (cancelled) {
            if (pollId !== null) window.clearInterval(pollId);
            pollId = null;
            return;
          }
          const elapsed = Date.now() - start;
          if (elapsed >= SAFETY_CAP_MS) {
            if (pollId !== null) window.clearInterval(pollId);
            pollId = null;
            fire();
            return;
          }

          if (hasExplanation && qid) {
            const exp = getExplanationStateFor(qid);
            if (exp.expected && exp.ended && elapsed >= MIN_HOLD_MS) {
              if (pollId !== null) window.clearInterval(pollId);
              pollId = null;
              fire();
            }
            if (!exp.expected && elapsed >= SPEECH_START_DEADLINE_MS) {
              if (pollId !== null) window.clearInterval(pollId);
              pollId = null;
              fire();
            }
            return;
          }

          // No explanation expected — fall back to persona-reaction heuristic.
          const speaking = isElfSpeaking();
          if (speaking) {
            sawSpeech = true;
            return;
          }
          if (sawSpeech && elapsed >= MIN_HOLD_MS) {
            if (pollId !== null) window.clearInterval(pollId);
            pollId = null;
            fire();
            return;
          }
          if (elapsed >= MIN_HOLD_MS && !sawSpeech) {
            if (pollId !== null) window.clearInterval(pollId);
            pollId = null;
            fire();
          }
        }, POLL_MS);
      });

      return () => {
        cancelled = true;
        if (pollId !== null) {
          window.clearInterval(pollId);
          pollId = null;
        }
      };
    }

    // Ended → auto-roll credits after 20s
    if (phase === "ended") {
      const key = `ended-${stateId}`;
      if (finalAdvancedRef.current === key) return;
      const id = window.setTimeout(() => {
        finalAdvancedRef.current = key;
        play("whoosh");
        setPhaseFn({
          data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId, phase: "credits" },
        }).catch(() => {});
      }, 20000);
      return () => window.clearTimeout(id);
    }
  }, [
    phase,
    stateId,
    suddenDeathKey,
    finalLockedCount,
    liveCount,
    topScoreTied,
    setPhaseFn,
    startFinalQuestionFn,
    endGameFn,
    room.roomCode,
    room.hostSessionId,
  ]);

  // Effect B — poll-based phase advances. Reads `now` to detect timer expiry.
  useEffect(() => {
    if (!state) return;

    // Final question → score when timer runs out
    if (phase === "final_question" && state.question_started_at) {
      const startMs = new Date(state.question_started_at).getTime();
      const remainingMs = state.question_duration_ms - (now - startMs);
      if (remainingMs <= 0) {
        const key = `score-${state.question_started_at}`;
        if (finalAdvancedRef.current === key || now < scoringRetryAt.current) return;
        finalAdvancedRef.current = key;
        play("whoosh");
        scoreFinalRoundFn({
          data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
        })
          .then((result) => {
            if (!result.ok && !result.alreadyScored) throw new Error("Scoring did not finish");
            toast.dismiss("game-scoring");
          })
          .catch(() => {
            scoringRetryAt.current = Date.now() + 2500;
            finalAdvancedRef.current = "";
            toast.error("Could not save final scores. Retrying…", { id: "game-scoring" });
          });
      }
    }

    // Sudden death → resolve when timer ends OR all cohort have locked
    if (phase === "sudden_death" && state.question_started_at) {
      const cohort = state.sudden_death_session_ids ?? [];
      const startMs = new Date(state.question_started_at).getTime();
      const remainingMs = state.question_duration_ms - (now - startMs);
      const cohortPlayers = players.filter((p) => cohort.includes(p.session_id));
      const allLocked =
        cohortPlayers.length > 0 && cohortPlayers.every((p) => p.current_answer_locked_at !== null);
      if (remainingMs <= 0 || allLocked) {
        const key = `sd-${state.question_started_at}`;
        if (finalAdvancedRef.current === key || now < scoringRetryAt.current) return;
        finalAdvancedRef.current = key;
        play("whoosh");
        resolveSuddenDeathFn({
          data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
        })
          .then((result) => {
            if (!result.ok && result.reason !== "wrong-phase")
              throw new Error("Scoring did not finish");
            toast.dismiss("game-scoring");
          })
          .catch(() => {
            scoringRetryAt.current = Date.now() + 2500;
            finalAdvancedRef.current = "";
            toast.error("Could not save the tiebreaker. Retrying…", { id: "game-scoring" });
          });
      }
    }
  }, [
    state,
    now,
    players,
    scoreFinalRoundFn,
    resolveSuddenDeathFn,
    room.roomCode,
    room.hostSessionId,
  ]);

  // Wager lock-in thud — fires when a new player locks
  const lastWagerLockedCountRef = useRef(0);
  useEffect(() => {
    if (state?.phase !== "final_wager") {
      lastWagerLockedCountRef.current = 0;
      return;
    }
    const locked = players.filter((p) => !p.is_audience && !!p.final_locked_at).length;
    if (locked > lastWagerLockedCountRef.current) {
      lastWagerLockedCountRef.current = locked;
      play("drop");
    }
  }, [state?.phase, players]);

  // Extra ticks under 3s during final question (heart-pound)
  const lastFinalTickRef = useRef(0);
  useEffect(() => {
    if (state?.phase !== "final_question" || !state.question_started_at) return;
    const startMs = new Date(state.question_started_at).getTime();
    const remaining = state.question_duration_ms / 1000 - (now - startMs) / 1000;
    if (remaining > 0 && remaining <= 3) {
      const slot = Math.floor(remaining * 4); // 4 ticks/sec under 3s
      if (slot !== lastFinalTickRef.current) {
        lastFinalTickRef.current = slot;
        play("tickHeavy");
      }
    }
  }, [state?.phase, state?.question_started_at, state?.question_duration_ms, now]);

  // Asymmetry instructions stay on screen until the submission phase.
  const asymAdvancedRef = useRef<string>("");
  useEffect(() => {
    if (state?.phase !== "asym_intro" || !state.asym_format) return;
    const key = `${state.id}-${state.asym_format}-${state.asym_prompt ?? ""}`;
    if (asymAdvancedRef.current === key) return;
    asymAdvancedRef.current = key;
    const t = window.setTimeout(async () => {
      try {
        await startAsymRoundFn({
          data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
        });
      } catch {
        // Fallback: if asym infra isn't ready, skip to a normal question.
        try {
          await finishAsymIntroFn({
            data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
          });
          await nextQuestionFn({
            data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
          });
        } catch {
          /* silent */
        }
      }
    }, 8500);
    return () => window.clearTimeout(t);
  }, [
    state?.phase,
    state?.id,
    state?.asym_format,
    state?.asym_prompt,
    startAsymRoundFn,
    finishAsymIntroFn,
    nextQuestionFn,
    room.roomCode,
    room.hostSessionId,
  ]);

  // ── Asymmetry timer: auto-advance asym_submit → vote → reveal → leaderboard ──
  const asymPhaseAdvancedRef = useRef<string>("");
  useEffect(() => {
    if (!state) return;
    const isAsymTimed =
      state.phase === "asym_submit" || state.phase === "asym_vote" || state.phase === "asym_reveal";
    if (!isAsymTimed || !state.asym_phase_ends_at) return;
    const endsMs = new Date(state.asym_phase_ends_at).getTime();
    if (!Number.isFinite(endsMs)) return;
    const key = `${state.id}-${state.phase}-${state.asym_phase_ends_at}`;
    if (asymPhaseAdvancedRef.current === key) return;
    const fire = () => {
      asymPhaseAdvancedRef.current = key;
      advanceAsymPhaseFn({
        data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
      }).catch(() => {});
    };
    const remaining = Math.max(0, endsMs - Date.now());
    const id = window.setTimeout(fire, remaining + 50);
    return () => window.clearTimeout(id);
  }, [
    state?.id,
    state?.phase,
    state?.asym_phase_ends_at,
    advanceAsymPhaseFn,
    room.roomCode,
    room.hostSessionId,
  ]);

  if (!state) return null;

  const startMs = state.question_started_at ? new Date(state.question_started_at).getTime() : 0;
  const readSecondsLeft = state.question_started_at ? Math.max(0, (startMs - now) / 1000) : 0;
  const remainingS = state.question_started_at
    ? Math.max(0, state.question_duration_ms / 1000 - Math.max(0, (now - startMs) / 1000))
    : state.question_duration_ms / 1000;

  if (state.phase === "question" || state.phase === "reveal") {
    return (
      <>
        {state.phase === "question" && (
          <WildcardBanner
            wildcard={state.wildcard}
            triggerKey={state.question_started_at ?? state.current_question_text}
          />
        )}
        {state.wildcard === "lightning" && state.phase === "question" && (
          <div
            className="pointer-events-none absolute inset-0 z-10 animate-fade-in"
            style={{
              background:
                "radial-gradient(ellipse at center, transparent 40%, oklch(0.65 0.25 25 / 0.18) 100%)",
              boxShadow: "inset 0 0 120px 20px oklch(0.65 0.25 25 / 0.35)",
            }}
          />
        )}
        {typeof window !== "undefined" &&
          window.localStorage.getItem("btd-twitch-enabled") === "1" && (
            <div className="absolute right-4 top-4 z-30 w-72">
              <TwitchPanel
                questionKey={state.question_started_at ?? state.current_question_text ?? ""}
                answers={state.current_answers ?? ["", "", "", ""]}
                droppedIndexes={state.dropped_indexes ?? []}
              />
            </div>
          )}
        {skipRead}
        {state.phase === "reveal" &&
          state.current_correct_index != null &&
          state.wildcard !== "roast" && (
            <Reaction
              key={state.current_question_id}
              players={livePlayers}
              answer={state.current_correct_index}
            />
          )}
        <QuestionStage
          questionText={state.current_question_text ?? ""}
          answers={state.current_answers ?? EMPTY_ANSWERS}
          droppedIndexes={state.dropped_indexes ?? EMPTY_DROPS}
          correctIndex={state.phase === "reveal" ? state.current_correct_index : null}
          secondsLeft={remainingS}
          totalS={state.question_duration_ms / 1000}
          readSecondsLeft={state.phase === "question" ? readSecondsLeft : 0}
          phase={state.phase as "question" | "reveal"}
          players={livePlayers}
          explanation={state.phase === "reveal" ? state.current_explanation : null}
          mediaUrl={(state as { current_media_url?: string | null }).current_media_url ?? null}
          mediaType={(state as { current_media_type?: string | null }).current_media_type ?? null}
          questionNumber={state.round_number ?? 1}
          category={state.current_category}
          wildcard={state.wildcard}
        />

        {state.phase === "question" &&
          state.wildcard === "glitch" &&
          now >= startMs &&
          now < Date.parse(state.glitch_active_until ?? "") && <GlitchOverlay />}
        {state.phase === "reveal" && (
          <WildcardOutcomeCard
            key={state.question_started_at}
            roomId={state.id}
            startedAt={state.question_started_at}
            wildcard={state.wildcard}
            className="pointer-events-none absolute left-1/2 top-4 z-[60] w-max max-w-[90%] -translate-x-1/2 text-center text-lg sm:text-2xl"
          />
        )}
      </>
    );
  }

  if (state.phase === "asym_intro" && state.asym_format) {
    const fmt = state.asym_format as AsymFormat;
    return (
      <section className="studio broadcast">
        <header>
          After Hours <b>Special round</b>
        </header>
        <small>{ASYM_TAGLINES[fmt]}</small>
        <h1>{ASYM_LABELS[fmt]}</h1>
        <h2>{state.asym_prompt}</h2>
      </section>
    );
  }

  if (
    (state.phase === "asym_submit" ||
      state.phase === "asym_vote" ||
      state.phase === "asym_reveal") &&
    state.asym_format &&
    state.asym_prompt
  ) {
    const fmt = state.asym_format as AsymFormat;
    const live = players.filter((p) => !p.is_audience);
    const subs = state.asym_submissions ?? {};
    const votes = state.asym_votes ?? {};
    const sourceSid = state.asym_source_session_id;
    const liveSids = live.map((p) => p.session_id);
    const deltas =
      state.phase === "asym_reveal" ? computeAsymDeltas(fmt, liveSids, sourceSid, subs, votes) : {};

    const common = {
      format: fmt,
      prompt: state.asym_prompt,
      players: live,
      sourceSessionId: sourceSid,
      submissions: subs,
      votes,
      endsAt: state.asym_phase_ends_at,
    };

    if (state.phase === "asym_submit") return <AsymSubmitStage {...common} />;
    if (state.phase === "asym_vote") return <AsymVoteStage {...common} />;
    return <AsymRevealStage {...common} scoringDeltas={deltas} />;
  }

  if (state.phase === "intro") {
    return (
      <IntroStage
        onDone={() => {
          nextQuestionFn({
            data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
          }).catch(() => toast.error("Could not load the first question."));
        }}
      />
    );
  }

  if (state.phase === "credits") {
    return (
      <CreditsStage
        players={players}
        onPlayAgain={() => {
          // Adult Mode auto-disables when the game ends — host must
          // re-opt-in in /settings/adult before the next game gets spicy.
          void import("@/lib/adult-mode").then((m) => m.clearAdultMode());
          return restartGameFn({
            data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
          });
        }}
      />
    );
  }

  if (state.phase === "ended") {
    const resultsUrl =
      typeof window !== "undefined" ? `${window.location.origin}/results/${room.id}` : "";
    return (
      <WinnerSpotlight players={players}>
        <div className="flex flex-col items-center gap-4">
          {resultsUrl && (
            <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
              <div className="rounded-xl bg-white p-2">
                <QRCodeSVG value={resultsUrl} size={96} level="M" includeMargin={false} />
              </div>
              <div className="text-left">
                <div className="text-[10px] font-bold uppercase tracking-[0.3em] text-amber-300/80">
                  Scan to share results
                </div>
                <div className="mt-1 font-mono text-xs text-white/60">
                  {resultsUrl.replace(/^https?:\/\//, "")}
                </div>
              </div>
            </div>
          )}

          <button
            data-host-primary="true"
            onClick={() => {
              play("whoosh");
              setPhaseFn({
                data: {
                  roomCode: room.roomCode,
                  hostSessionId: room.hostSessionId,
                  phase: "credits",
                },
              }).catch(() => {});
            }}
            className="mt-2 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-8 py-3 font-display font-bold uppercase tracking-wider text-amber-950 shadow-[0_0_40px_oklch(0.85_0.18_85/0.5)] transition hover:scale-[1.03]"
          >
            Roll credits
          </button>
        </div>
      </WinnerSpotlight>
    );
  }

  // ─── FINAL ROUND PHASES ──────────────────────────────────────────────
  if (state.phase === "final_intro") {
    const top3 = [...players]
      .filter((p) => !p.is_audience)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 3)
      .map((p) => ({ id: p.id, nickname: p.nickname, avatar_url: p.avatar_url }));
    return (
      <FinalIntroStage
        top3={top3}
        onDone={() => {
          // Timer-driven effect also fires; this is a safety nudge.
          setPhaseFn({
            data: {
              roomCode: room.roomCode,
              hostSessionId: room.hostSessionId,
              phase: "final_wager",
            },
          }).catch(() => {});
        }}
      />
    );
  }

  if (state.phase === "final_wager") {
    return <FinalWagerStage players={players} />;
  }

  if (state.phase === "final_question") {
    const totalS = state.question_duration_ms / 1000;
    return (
      <div className="relative h-full">
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-amber-400/95 px-4 py-1 text-xs font-black uppercase tracking-[0.25em] text-amber-950 shadow">
          ★ Final question
        </div>
        {skipRead}
        <QuestionStage
          questionText={state.current_question_text ?? ""}
          answers={state.current_answers ?? EMPTY_ANSWERS}
          droppedIndexes={EMPTY_DROPS}
          correctIndex={null}
          secondsLeft={remainingS}
          totalS={totalS}
          phase="question"
          players={livePlayers.map((player) => ({
            ...player,
            current_answer: player.final_answer,
          }))}
          readSecondsLeft={readSecondsLeft}
          timerScope="final"
          mediaUrl={(state as { current_media_url?: string | null }).current_media_url ?? null}
          mediaType={(state as { current_media_type?: string | null }).current_media_type ?? null}
          category={state.current_category}
          questionNumber={null}
        />
      </div>
    );
  }

  if (state.phase === "final_reveal") {
    const correctIdx = state.current_correct_index;
    const correctText =
      correctIdx !== null && state.current_answers ? state.current_answers[correctIdx] : "—";
    // Leader BEFORE the reveal applied = top by (score - current_round_score)
    const prevRanked = [...players]
      .filter((p) => !p.is_audience)
      .sort(
        (a, b) => b.score - (b.current_round_score ?? 0) - (a.score - (a.current_round_score ?? 0)),
      );
    const prevLeaderId = prevRanked[0]?.id ?? null;
    const revealKey = `${state.id}-${state.current_question_id ?? "x"}`;
    const live = players.filter((p) => !p.is_audience);
    const topScore = live.reduce((m, p) => Math.max(m, p.score), 0);
    const tied = live.filter((p) => p.score === topScore);
    const isTie = tied.length > 1;
    return (
      <div className="relative h-full">
        {skipRead}
        <FinalRevealStage
          correctText={correctText}
          explanation={state.current_explanation}
          players={players}
          revealKey={revealKey}
          prevLeaderId={prevLeaderId}
        />
        {isTie && (
          <div className="pointer-events-auto absolute inset-x-0 bottom-8 z-40 flex flex-col items-center gap-3">
            <div className="rounded-full bg-rose-500/90 px-5 py-1.5 text-xs font-black uppercase tracking-[0.3em] text-white shadow-[0_10px_30px_-10px_rgba(244,63,94,0.7)] animate-pulse">
              ⚔ Tied at {topScore} — {tied.map((p) => p.nickname).join(" & ")}
            </div>
            <button
              data-host-primary="true"
              onClick={() => {
                play("whoosh");
                startSuddenDeathFn({
                  data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
                }).catch(() => {});
              }}
              className="rounded-full bg-gradient-to-b from-rose-400 to-rose-600 px-8 py-3 font-display text-lg font-black uppercase tracking-wider text-white shadow-[0_0_50px_oklch(0.65_0.25_25/0.6)] transition hover:scale-[1.03]"
            >
              ⚡ Sudden Death
            </button>
          </div>
        )}
      </div>
    );
  }

  if (state.phase === "sudden_death") {
    const cohort = state.sudden_death_session_ids ?? [];
    const cohortPlayers = players.filter((p) => cohort.includes(p.session_id));
    return (
      <div
        className="relative h-full"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 50% 30%, oklch(0.25 0.18 25 / 0.95), oklch(0.06 0.05 25) 80%)",
        }}
      >
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-rose-500/95 px-5 py-1.5 text-xs font-black uppercase tracking-[0.3em] text-white shadow animate-pulse">
          ⚔ Sudden Death · {cohortPlayers.map((p) => p.nickname).join(" vs ")}
        </div>
        {skipRead}
        <QuestionStage
          questionText={state.current_question_text ?? ""}
          answers={state.current_answers ?? ["", "", "", ""]}
          droppedIndexes={[]}
          correctIndex={null}
          secondsLeft={remainingS}
          totalS={state.question_duration_ms / 1000}
          phase="question"
          readSecondsLeft={readSecondsLeft}
          players={cohortPlayers}
          mediaUrl={null}
          mediaType={null}
        />
      </div>
    );
  }

  if (state.phase === "leaderboard") {
    const completedQuestionNumber = state.round_number ?? 0;
    const isFinal = completedQuestionNumber >= FINAL_ROUND_NUMBER;
    return (
      <RoundRecap
        key={`${room.id}-${completedQuestionNumber}`}
        previous={previous}
        players={livePlayers}
        roundNumber={getCompletedRoundNumber(completedQuestionNumber)}
        isFinal={isFinal}
        onContinue={async () => {
          const data = { roomCode: room.roomCode, hostSessionId: room.hostSessionId };
          play("whoosh");
          if (isFinal) {
            const { questionId, difficulty } = await startFinalRoundFn({ data });
            emitDebug({ type: "final.question", questionId, difficulty });
          } else {
            await nextQuestionFn({ data });
          }
        }}
      />
    );
  }

  // lobby — show start button overlay
  if (state.phase === "lobby") {
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="flex flex-col items-center gap-4">
          <button
            data-host-primary="true"
            onClick={() => {
              void setPhaseFn({
                data: {
                  roomCode: room.roomCode,
                  hostSessionId: room.hostSessionId,
                  phase: "intro",
                },
              }).catch(() => {});
            }}
            className="rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-10 py-5 font-display text-xl font-black uppercase tracking-wider text-amber-950 shadow-[0_0_50px_oklch(0.85_0.18_85/0.55)] transition hover:scale-[1.03]"
          >
            🎬 Start the show
          </button>
          <button
            onClick={() => {
              play("whoosh");
              nextQuestionFn({
                data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
              }).catch(() => {});
            }}
            className="text-xs uppercase tracking-[0.2em] text-muted-foreground hover:text-foreground"
          >
            Skip intro · jump straight to question
          </button>
          <button
            onClick={() =>
              setPhaseFn({
                data: {
                  roomCode: room.roomCode,
                  hostSessionId: room.hostSessionId,
                  phase: "leaderboard",
                },
              }).catch(() => {})
            }
            className="text-xs uppercase tracking-[0.2em] text-muted-foreground hover:text-foreground"
          >
            Show leaderboard
          </button>
        </div>
      </div>
    );
  }

  // Transient phases (e.g. "advancing" during nextQuestion's compare-and-swap):
  // render a quiet placeholder instead of the lobby CTA so "Start the show"
  // never flashes between questions.
  return (
    <div
      className="grid h-full place-items-center p-8 text-white"
      style={{
        background:
          "radial-gradient(ellipse 90% 60% at 50% 30%, oklch(0.22 0.04 270 / 0.95), oklch(0.08 0.02 270) 75%)",
      }}
    >
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-300/30 border-t-amber-300" />
        <div className="text-[11px] font-bold uppercase tracking-[0.4em] text-amber-200/80">
          Loading next question…
        </div>
      </div>
    </div>
  );
}

// Rounds: show leaderboard only at end of each round (every QUESTIONS_PER_ROUND),
// or at the final question. Between questions within a round, auto-advance to
// the next question after the reveal.
const QUESTIONS_PER_ROUND = 5;
const FINAL_ROUND_NUMBER = 20;

function getCompletedRoundNumber(completedQuestionNumber: number) {
  return Math.max(1, Math.floor(Math.max(1, completedQuestionNumber) / QUESTIONS_PER_ROUND));
}

export function useRevealAutoAdvance(
  roomCode: string,
  hostSessionId: string,
  phase: string | undefined,
  roundNumber: number,
  currentQuestionId: string | null = null,
  hasExplanation: boolean = true,
) {
  const setPhaseFn = useServerFn(setPhase);
  const nextQuestionFn = useServerFn(nextQuestion);
  useEffect(() => {
    if (phase !== "reveal") return;
    const endOfRound =
      roundNumber > 0 &&
      (roundNumber % QUESTIONS_PER_ROUND === 0 || roundNumber >= FINAL_ROUND_NUMBER);

    // Reveal card animates in over ~3.8s before "Did you know?" starts playing.
    // Give the persona reaction that much plus a small margin to actually start.
    const SPEECH_START_DEADLINE_MS = hasExplanation ? 7000 : 4500;
    const SAFETY_CAP_MS = 18000; // catches stuck/never-ending audio without feeling frozen
    const POLL_MS = 200;
    const start = Date.now();

    let pollId: number | null = null;
    let advanced = false;
    let cancelled = false;
    let sawSpeech = false;

    const advance = () => {
      if (advanced || cancelled) return;
      advanced = true;
      if (endOfRound) {
        setPhaseFn({
          data: { roomCode, hostSessionId, phase: "leaderboard" },
        }).catch(() => {});
      } else {
        nextQuestionFn({
          data: { roomCode, hostSessionId },
        }).catch(() => {});
      }
    };

    void import("@/lib/elf-voice").then(({ isElfSpeaking }) => {
      if (advanced || cancelled) return;
      pollId = window.setInterval(() => {
        if (cancelled) {
          if (pollId !== null) window.clearInterval(pollId);
          pollId = null;
          return;
        }
        const elapsed = Date.now() - start;

        // Safety cap always wins — never let a hung audio element strand us.
        if (elapsed >= SAFETY_CAP_MS) {
          if (pollId !== null) window.clearInterval(pollId);
          pollId = null;
          advance();
          return;
        }

        // If we expect an explanation for this question, wait until it has
        // actually finished playing before advancing — persona reactions and
        // personalized callouts queue ahead of it, and the old
        // `sawSpeech && !speaking` heuristic would fire in the gap between
        // them and cut the explanation off (most visible on wildcard Q5).
        if (hasExplanation && currentQuestionId) {
          const exp = getExplanationStateFor(currentQuestionId);
          if (exp.expected && exp.ended) {
            if (pollId !== null) window.clearInterval(pollId);
            pollId = null;
            advance();
          }
          if (!exp.expected && elapsed >= SPEECH_START_DEADLINE_MS) {
            if (pollId !== null) window.clearInterval(pollId);
            pollId = null;
            advance();
          }
          return;
        }

        // No explanation expected — fall back to the old persona-reaction
        // heuristic so rooms without a baked DYK still move on.
        const speaking = isElfSpeaking();
        if (speaking) {
          sawSpeech = true;
          return;
        }
        if (sawSpeech) {
          if (pollId !== null) window.clearInterval(pollId);
          pollId = null;
          advance();
          return;
        }
        if (elapsed >= SPEECH_START_DEADLINE_MS) {
          if (pollId !== null) window.clearInterval(pollId);
          pollId = null;
          advance();
        }
      }, POLL_MS);
    });

    return () => {
      cancelled = true;
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
    };
  }, [
    phase,
    roundNumber,
    roomCode,
    hostSessionId,
    currentQuestionId,
    hasExplanation,
    setPhaseFn,
    nextQuestionFn,
  ]);
}

// Give the server's reveal snapshot a beat to settle. The explanation owns
// the mic at 2400 ms, even if a late clip is still downloading.
function Reaction({ players, answer }: { players: Player[]; answer: number }) {
  const [moment, set] = useState("");
  const latest = useRef(players);
  useEffect(() => {
    latest.current = players;
  }, [players]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const live = latest.current;
      if (!live.length) return;
      const winners = live.filter((p) => p.current_answer === answer);
      set(revealCue(winners.length,live.length,winners.some(p=>p.streak_count>=3)))
      playEvent(winners.length ? "correct" : "wrong");
    }, 160);
    const deadline = setTimeout(() => set(""), 2350);
    return () => {
      clearTimeout(timer);
      clearTimeout(deadline);
    };
  }, [answer]);
  const { audio, cue } = useRecording(moment, !!moment, true, 25, 2110);
  if (!moment) return null;
  const caption =
    moment === "all_wrong"
      ? "Group project. Everybody failed."
      : moment === "all_correct"
        ? "All correct. Who leaked the group chat?"
        : moment === "streak_milestone"
          ? "Somebody’s been studying. At a party."
          : "Half the fun is finding out who was bluffing.";
  return (
    <div className="verdict-mic">
      {audio && <RecordMeter audio={audio} guest={cue?.voice === "sasha"} />}
      <b>{cue?.voice === "sasha" ? "SASHA" : "DJ MILES"}</b>
      {cue?.text ?? caption}
    </div>
  );
}
