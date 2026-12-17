import {LobbyDJ} from "@/components/show/LobbyDJ";
import {PlayPage} from "./play";
import {joinRoom} from "@/lib/rooms.functions";
import {resumeAudioContext} from "@/lib/sound-engine";
import {TvFit} from "@/components/show/TvFit";
import { SoundCheck } from "@/components/show/SoundCheck";
import { Library } from "@/components/show/Booth";
import { loadBooth } from "@/lib/show.functions";
import type { BoothLine } from "@/lib/show-lines";
import { resetAmbience, startCrowd, stopAllAmbience } from "@/lib/ambience-engine";
import { loadCustomEvents, loadPremiumDropBank } from "@/lib/sound-engine";
import { ShowMark } from "@/components/show/ShowMark";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { QRCodeSVG } from "qrcode.react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { toast } from "sonner";
import {
  createRoom,
  endRoom,
  heartbeatHost,
  listCategories,
  setDifficultyMode,
  setEnabledCategories,
  setRoomConfig,
  toggleTeamMode,
} from "@/lib/rooms.functions";

import { restartGame, setPhase } from "@/lib/game.functions";
import { loadHostSession, saveHostSession, newId } from "@/lib/player-session";
import { supabase } from "@/integrations/supabase/client";
import { DEFAULT_OFF_CATEGORIES, emojiForCategory } from "@/lib/categories";
import { useRemote } from "@/components/show/Director";
import { useTheme } from "@/components/ThemeProvider";
import {
  play,
  setMuted as setSoundMuted,
  startMusic,
  stopMusic,
  type Sfx,
} from "@/lib/sound-engine";
import { HostGameStage, useRevealAutoAdvance } from "@/components/host/HostGameStage";
import { Chyron } from "@/components/host/Chyron";
import { AchievementToast } from "@/components/host/AchievementToast";
import { InstantReplay } from "@/components/host/InstantReplay";

import { AudienceFeed } from "@/components/host/AudienceFeed";
import { useHostStageMode } from "@/hooks/useHostStageMode";
import { useHostHotkeys } from "@/hooks/useHostHotkeys";

import { useWakeLock } from "@/hooks/use-wake-lock";

export const Route = createFileRoute("/host")({
  validateSearch: (s: Record<string, unknown>):{code:string|undefined;solo?:boolean} => ({
    solo:s.solo===true||s.solo==="true"?true:undefined,
    code: typeof s.code === "string" ? s.code.trim().toUpperCase().slice(0, 12) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Host — Beat the Drop Trivia" },
      {
        name: "description",
        content: "Display the game room code on your TV and start the round.",
      },
      { property: "og:title", content: "Host — Beat the Drop Trivia" },
      { property: "og:description", content: "Run trivia night from the big screen." },
    ],
  }),
  component: HostPage,
});

type Player = {
  id: string;
  nickname: string;
  score: number;
  avatar_url: string | null;
  team: "red" | "blue" | null;
  is_audience: boolean;
};

const MUTE_KEY = "btd:muted";

const CATEGORIES_KEY = "btd:enabled-categories:v2";

const PUBLIC_PLAYER_ORIGIN = "https://droptrivia.app";

function getPlayerJoinOrigin() {
  if (typeof window === "undefined") return PUBLIC_PLAYER_ORIGIN;
  const { hostname, origin } = window.location;
  if (hostname === "localhost" || hostname === "127.0.0.1") return origin;
  if (hostname === "droptrivia.app" || hostname === "www.droptrivia.app") return origin;
  return PUBLIC_PLAYER_ORIGIN;
}

function HostPage() {
  const navigate = useNavigate();
  const { code: customPackCode,solo:requested } = Route.useSearch();
  const [localPlayer,setLocal]=useState<{roomCode:string;nickname:string;sessionId:string}>()
  const [busy,setBusy]=useState(false)
  const [configured,ready]=useState("")
  const launched=useRef(false)
  const soloId=useRef("")
  const join=useServerFn(joinRoom)
  const { theme } = useTheme();
  const { isFullscreen, toggleFullscreen } = useHostStageMode();
  useRemote();
  useHostHotkeys(toggleFullscreen);
  useWakeLock(true);

  const createRoomFn = useServerFn(createRoom);
  const endRoomFn = useServerFn(endRoom);
  const heartbeatFn = useServerFn(heartbeatHost);
  const listCategoriesFn = useServerFn(listCategories);
  const setEnabledCategoriesFn = useServerFn(setEnabledCategories);
  const setDifficultyModeFn = useServerFn(setDifficultyMode);

  const setConfigFn = useServerFn(setRoomConfig);
  const toggleTeamModeFn = useServerFn(toggleTeamMode);
  const setPhaseFn = useServerFn(setPhase);
  const restartGameFn = useServerFn(restartGame);

  const [room, setRoom] = useState<{ id: string; roomCode: string; hostSessionId: string } | null>(
    null,
  );
  const [players, setPlayers] = useState<Player[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allCategories, setAllCategories] = useState<{ name: string; count: number }[]>([]);
  const [enabledCats, setEnabledCats] = useState<Set<string>>(new Set());
  type DifficultyMode = "easy" | "medium" | "hard" | "impossible" | null;
  const [difficultyMode, setDifficultyModeState] = useState<DifficultyMode>(null);

  const [allowLate, setAllowLate] = useState(true);
  const [teamMode, setTeamMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [origin, setOrigin] = useState("");
  const [roomPhase, setRoomPhase] = useState<string>("lobby");
  const [roundNumber, setRoundNumber] = useState<number>(0);
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(null);
  const [hasExplanationTts, setHasExplanationTts] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    if (settingsOpen) document.querySelector<HTMLButtonElement>("[data-settings] button")?.focus();
  }, [settingsOpen]);
  const [customPackTitle, setCustomPackTitle] = useState<string | null>(null);

  const initRef = useRef(false);
  const pausedRef = useRef(false);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  // Hydration-safe origin + persisted mute pref
  useEffect(() => {
    setOrigin(window.location.host);
    setMuted(window.localStorage.getItem(MUTE_KEY) === "1");
  }, []);

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  // Auto-create or resume room on mount
  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    void (async () => {
      const existing = loadHostSession();
      try {
        setCreating(true);
        // Custom pack code: always start a fresh host session so we don't
        // accidentally resume an unrelated lobby.
        const hostSessionId = requested || customPackCode ? newId() : (existing?.sessionId ?? newId());
        const res = await createRoomFn({
          data: customPackCode ? { hostSessionId, customPackCode } : { hostSessionId },
        });
        if(!requested) saveHostSession({ sessionId: hostSessionId, roomCode: res.roomCode });
        setRoom({ id: res.id, roomCode: res.roomCode, hostSessionId });
        if (res.customPack?.title) {
          setCustomPackTitle(res.customPack.title);
          toast.success(`Loaded custom pack: ${res.customPack.title}`);
        } else if (res.resumed) {
          toast.success(`Resumed room ${res.roomCode}`);
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setCreating(false);
      }
    })();
  }, [createRoomFn, customPackCode]);

  // Realtime players + host heartbeat
  useEffect(() => {
    if (!room) return;
    let current=0
    const refresh=()=>{
      const token=++current
      void loadPlayers(room.id).then(rows=>{if(token===current&&rows)setPlayers(rows)}).catch(()=>{})
    }
    refresh()
    const poll=setInterval(()=>{if(!document.hidden&&document.querySelector("main.lobby"))refresh()},3000)
    window.addEventListener("focus",refresh)

    const channel = supabase
      .channel(`room-${room.id}-players`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "players", filter: `room_id=eq.${room.id}` },
        () => {
          refresh();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rooms", filter: `id=eq.${room.id}` },
        (payload) => {
          const next = payload.new as
            | {
                phase?: string;
                round_number?: number;
                team_mode?: boolean;
                current_question_id?: string | null;
                current_explanation_tts_url?: string | null;
                difficulty_mode?: string | null;
              }
            | undefined;
          if (next?.phase) {
            setRoomPhase(next.phase);
            void import("@/lib/debug-bus").then(({ emitDebug }) =>
              emitDebug({
                type: "phase.change",
                phase: next.phase!,
                roundNumber: next.round_number,
              }),
            );
          }
          if (typeof next?.round_number === "number") setRoundNumber(next.round_number);
          if (typeof next?.team_mode === "boolean") setTeamMode(next.team_mode);
          if (next && "current_question_id" in next)
            setCurrentQuestionId(next.current_question_id ?? null);
          if (next && "current_explanation_tts_url" in next) {
            setHasExplanationTts(Boolean(next.current_explanation_tts_url));
          }
          if (next && "difficulty_mode" in next) {
            const m = next.difficulty_mode;
            setDifficultyModeState(
              m === "easy" || m === "medium" || m === "hard" || m === "impossible" ? m : null,
            );
          }
        },
      )
      .subscribe();

    const interval = setInterval(() => {
      if (pausedRef.current) return;
      heartbeatFn({ data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId } }).catch(
        () => {},
      );
    }, 5000);

    return () => {
      void supabase.removeChannel(channel);
      clearInterval(interval); current++; clearInterval(poll);window.removeEventListener("focus",refresh);
    };
  }, [room, heartbeatFn]);

  // Spacebar pause toggle
  useEffect(() => {
    if (!room) return;
    const { roomCode, hostSessionId } = room;
    function onKey(e: KeyboardEvent) {
      if (
        e.code !== "Space" ||
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey
      )
        return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        target?.isContentEditable ||
        target?.closest("input, textarea, select, button, a, [role='button'], [role='textbox']")
      )
        return;
      e.preventDefault();
      if (e.repeat) return;
      const next = !pausedRef.current;
      pausedRef.current = next;
      setPaused(next);
      setConfigFn({
        data: {
          roomCode,
          hostSessionId,
          isPaused: next,
        },
      }).catch(() => {});
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [room, setConfigFn]);

  // Push theme/late-joiner config to room
  useEffect(() => {
    if (!room) return;
    setConfigFn({
      data: {
        roomCode: room.roomCode,
        hostSessionId: room.hostSessionId,
        theme,
        allowLateJoiners: allowLate,
      },
    }).catch(() => {});
  }, [theme, allowLate, room, setConfigFn]);

  // Load the master category list once. Hydrate the host's saved enabled set
  // from localStorage (or fall back to "everything except niche defaults").
  // Then push that selection to the freshly-created room so the question
  // picker server-side sees the right filter on the very first round.
  useEffect(() => {
    if (!room) return;
    // Custom-pack rooms have their own private category — never overwrite it.
    if (customPackTitle) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await listCategoriesFn();
        if (cancelled) return;
        const available = res.categories.filter(
          ({ name, count }) =>
            count > 0 && name !== "Adults Only" && !name.startsWith("__custom__"),
        );
        const names = available.map((category) => category.name);
        setAllCategories(available);
        let initial: Set<string>;
        const offSet = new Set(DEFAULT_OFF_CATEGORIES);
        try {
          const raw = window.localStorage.getItem(CATEGORIES_KEY);
          if (raw) {
            const arr = JSON.parse(raw) as string[];
            initial = new Set(arr.filter((n) => names.includes(n)));
          } else {
            initial = new Set(names.filter((n) => !offSet.has(n)));
          }
        } catch {
          initial = new Set(names.filter((n) => !offSet.has(n)));
        }
        setEnabledCats(initial);
        await setEnabledCategoriesFn({
          data: {
            roomCode: room.roomCode,
            hostSessionId: room.hostSessionId,
            categories: Array.from(initial),
          },
        }).catch(() => {});
      } catch {
        /* server defaults */
      } finally { if(!cancelled)ready(room.id)
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [room?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Apply mute to sound engine + drive lobby music on host TV
  useEffect(() => {
    setSoundMuted(muted);
  }, [muted]);

  // Notify parent window (dev playground) of the room code.
  useEffect(() => {
    if (!room) return;
    try {
      window.parent?.postMessage({ type: "host:room", code: room.roomCode, id: room.id }, "*");
    } catch {
      /* The optional host action should not interrupt the game. */
    }
  }, [room?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Listen for control messages from the parent (dev playground / QA runner)
  useEffect(() => {
    function onMsg(e: MessageEvent) {
      const data = e.data as { type?: string } | null;
      if (data?.type === "parent:new-room") {
        // Same hard-kill order as endAndStartNewRoom: flip local UI first,
        // then silence audio (with a short silence window), then end + create.
        setRoomPhase("lobby");
        setPlayers([]);
        const killAudio = async () => {
          const { silenceFor } = await import("@/lib/elf-voice");
          silenceFor(1500);
          const { silenceAllAudio } = await import("@/lib/sound-engine");
          silenceAllAudio();
          const ambience = await import("@/lib/ambience-engine");
          ambience.stopAllAmbience();
          ambience.resetAmbience();
        };
        void killAudio();
        window.setTimeout(() => void killAudio(), 250);
        window.setTimeout(() => void killAudio(), 700);
        void (async () => {
          try {
            setCreating(true);
            const hostSessionId = newId();
            const res = await createRoomFn({ data: { hostSessionId } });
            saveHostSession({ sessionId: hostSessionId, roomCode: res.roomCode });
            setRoom({ id: res.id, roomCode: res.roomCode, hostSessionId });
            toast.success(`New room ${res.roomCode}`);
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setCreating(false);
          }
        })();
        return;
      }
      if (data?.type === "parent:start-game") {
        // QA-runner shortcut — same code path as clicking the Start button.
        // Dispatch through a ref so we always call the latest closure
        // (this effect registers once; a stale closure would see room=null).
        try {
          window.parent?.postMessage({ type: "host:start-ack" }, "*");
        } catch {
          /* The optional host action should not interrupt the game. */
        }
        actuallyStartRef.current();
        return;
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [createRoomFn]);

  const party = false;
  const [library, setLibrary] = useState<BoothLine[]>([]);
  const [libraryState, setLibraryState] = useState("Loading recordings…");
  useEffect(() => {
    if (!room) return;
    let live = true;
    setLibrary([]);
    setLibraryState("Loading recordings…");
    const refresh = () =>
      void loadBooth({
        data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId, party },
      })
        .then((lines) => {
          if (!live) return;
          const pool = Array.isArray(lines) ? lines : [];
          setLibrary(pool);
          setLibraryState(pool.length ? pool.length + " recordings ready" : "Captions only");
        })
        .catch(() => {
          if (live) setLibraryState("Captions only");
        });
    refresh();
    const timer = setInterval(refresh, 5 * 3600000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [room, party]);
  useEffect(() => {
    if (!room || roomPhase !== "lobby" || muted) return;
    let live = true;
    resetAmbience();
    void startCrowd();
    const fallback = setTimeout(() => {
      if (live) startMusic("lobby");
    }, 2400);
    void import("@/lib/sounds.functions")
      .then((m) => m.getActiveSounds())
      .then((res) => {
        if (!live) return;
        loadCustomEvents(res.events);
        loadPremiumDropBank(res.drops ?? []);
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(fallback);
        if (live) startMusic("lobby");
      });
    return () => {
      live = false;
      clearTimeout(fallback);
      stopMusic(true);
      stopAllAmbience();
    };
  }, [room, roomPhase, muted]);

  // Subscribe to audience soundboard broadcasts → play SFX from TV speakers
  // Capped to a low volume so they sit under music/announcer, and mirrored to
  // the bottom-left audience feed so players can see who triggered them.
  useEffect(() => {
    if (!room) return;
    const AUDIENCE_MAX_VOLUME = 0.3;
    const channel = supabase
      .channel(`sfx-${room.roomCode}`)
      .on("broadcast", { event: "sfx" }, (msg) => {
        const p = msg.payload as { sfx?: Sfx; nickname?: string; sessionId?: string } | undefined;
        if (p?.sfx) {
          play(p.sfx, 0.4);
          void import("@/lib/audience-feed").then(({ emitAudienceFeed }) =>
            emitAudienceFeed({
              kind: "sfx",
              nickname: p.nickname || "Audience",
              label: p.sfx,
            }),
          );
        }
      })
      .on("broadcast", { event: "sfx_url" }, (msg) => {
        const p = msg.payload as
          | {
              padId?: string;
              url?: string;
              volume?: number;
              nickname?: string;
              sessionId?: string;
              label?: string;
              emoji?: string;
            }
          | undefined;
        if (p?.url) {
          const vol = Math.min(AUDIENCE_MAX_VOLUME, (p.volume ?? 0.9) * 0.35);
          void import("@/lib/sound-engine").then(({ playClipUrl }) =>
            playClipUrl(p.url!, vol, p.padId),
          );
          void import("@/lib/audience-feed").then(({ emitAudienceFeed }) =>
            emitAudienceFeed({
              kind: "pad",
              nickname: p.nickname || "Audience",
              emoji: p.emoji,
              label: p.label,
            }),
          );
        }
      })
      .on("broadcast", { event: "react" }, (msg) => {
        const p = msg.payload as
          | { emoji?: string; nickname?: string; sessionId?: string }
          | undefined;
        if (p?.emoji) {
          void import("@/lib/audience-feed").then(({ emitAudienceFeed }) =>
            emitAudienceFeed({
              kind: "react",
              nickname: p.nickname || "Audience",
              emoji: p.emoji,
            }),
          );
        }
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [room]);

  const joinUrl = useMemo(() => {
    if (!origin || !room) return "";
    return `${getPlayerJoinOrigin()}/join?code=${room.roomCode}`;
  }, [room, origin]);

  function toggleMute() {
    setMuted((m) => {
      const next = !m;
      window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
      toast.success(next ? "Audio muted" : "Audio enabled");
      return next;
    });
  }

  useRevealAutoAdvance(
    room?.roomCode ?? "",
    room?.hostSessionId ?? "",
    roomPhase,
    roundNumber,
    currentQuestionId,
    hasExplanationTts,
  );

  async function endAndStartNewRoom() {
    if (!room) return;
    if (!window.confirm("End this game and start a fresh room?")) return;
    // 1. Snap local UI back to lobby FIRST so HostGameStage unmounts and
    //    all its end-game timers / audio-scheduling effects tear down
    //    before they can queue another line.
    setRoomPhase("lobby");
    setPlayers([]);
    setRoundNumber(0);

    // 2. Hard-kill all audio and arm a silence window so any callouts
    //    fired during the server round-trip are no-ops.
    const killAudio = async () => {
      const { silenceFor } = await import("@/lib/elf-voice");
      silenceFor(1500);
      const { silenceAllAudio } = await import("@/lib/sound-engine");
      silenceAllAudio();
      const ambience = await import("@/lib/ambience-engine");
      ambience.stopAllAmbience();
      ambience.resetAmbience();
    };
    void killAudio();
    window.setTimeout(() => void killAudio(), 250);
    window.setTimeout(() => void killAudio(), 700);

    try {
      setCreating(true);
      await endRoomFn({
        data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
      }).catch(() => undefined);
      const hostSessionId = newId();
      const res = await createRoomFn({ data: { hostSessionId } });
      saveHostSession({ sessionId: hostSessionId, roomCode: res.roomCode });
      setRoom({ id: res.id, roomCode: res.roomCode, hostSessionId });
      toast.success(`New room ${res.roomCode}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  const livePlayers = players.filter((p) => !p.is_audience);
  const audienceMembers = players.filter((p) => p.is_audience);
  const canStart = !!room && livePlayers.length > 0;
  const availableCategories = allCategories;
  const mixLabel =
    enabledCats.size === 0 || enabledCats.size === availableCategories.length
      ? `Mix · all ${availableCategories.length || ""} categories`.trim()
      : `Mix · ${enabledCats.size} of ${availableCategories.length} on`;

  function persistEnabled(next: Set<string>) {
    const filtered = new Set(next);
    filtered.delete("Adults Only");
    setEnabledCats(filtered);
    try {
      window.localStorage.setItem(CATEGORIES_KEY, JSON.stringify(Array.from(filtered)));
    } catch {
      /* The optional host action should not interrupt the game. */
    }
    if (room) {
      setEnabledCategoriesFn({
        data: {
          roomCode: room.roomCode,
          hostSessionId: room.hostSessionId,
          categories: Array.from(filtered),
        },
      }).catch((e) => toast.error((e as Error).message));
    }
  }

  function toggleCategory(name: string) {
    const next = new Set(enabledCats);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    persistEnabled(next);
  }

  // Ref so the message-listener effect (registered once) always dispatches
  // to the latest actuallyStart closure — otherwise it sees room=null forever.
  const actuallyStartRef = useRef<() => void>(() => {});
  const startingRef = useRef(false);
  useEffect(() => {
    actuallyStartRef.current = () => {
      void actuallyStart();
    };
  });

  useEffect(()=>{
    if(requested&&room&&configured===room.id&&!launched.current){
      launched.current=true
      void actuallyStart(true)
    }
  },[room,configured,requested])
  async function actuallyStart(alone=false) {
    if (!room || roomPhase !== "lobby" || startingRef.current) return;
    startingRef.current = true;
    setBusy(true);setError(null)
    const step = (name: string) => console.info("[start]", name);
    try {
      resumeAudioContext()
      if(alone){
        soloId.current ||= newId()
        const seat={roomCode:room.roomCode,nickname:"Solo",sessionId:soloId.current}
        await join({data:seat})
        setLocal(seat)
      }
      step("cancel-elf");
      try {
        const { cancelElfSpeech } = await import("@/lib/elf-voice");
        cancelElfSpeech();
      } catch (e) {
        console.warn("[start] cancel-elf failed", e);
      }
      step("stop-music");
      stopMusic();
      step("restartGame");
      await restartGameFn({ data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId } });
      step("setPhase:intro");
      await setPhaseFn({
        data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId, phase: "intro" },
      });
      setRoomPhase("intro");step("done");
    } catch (e) {
      const msg = (e as Error)?.message || String(e);
      console.error("[start] failed", e);
      setError(msg);
      toast.error(`Couldn't start: ${msg}`, { duration: 8000 });
    } finally {
      startingRef.current = false;setBusy(false);
    }
  }

  function handleStartClick() {
    if (!canStart) {
      setSettingsOpen(true);
      return;
    }
    actuallyStart();
  }

  // Early return MUST come after every hook above (React hooks rule).
  // Moving it here fixes "Rendered fewer hooks than expected" when phase
  // flipped from lobby → intro and the two hooks between the old early
  // return and this point stopped being called.
  if (room && roomPhase !== "lobby") {
    const solo=localPlayer?.roomCode===room.roomCode
    return (<> 
      <main className="transmission fixed inset-0 overflow-hidden" data-phase={roomPhase}>
        <Library.Provider value={library}>
          <HostGameStage room={room} />
        </Library.Provider>
        <div className="miles resident" aria-hidden><i/></div>
        <AudienceFeed />
        <Chyron />
        <AchievementToast />
        <InstantReplay />
        <div className="tv-tools fixed right-4 top-4 z-50 flex gap-2"><TvFit solo={solo}/>
          {!solo && !isFullscreen && (
            <button
              onClick={toggleFullscreen}
              className="rounded-full border border-white/20 bg-black/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-white shadow-lg backdrop-blur transition hover:bg-black/80"
              title="Fullscreen (F)"
            >
              ⛶ Fullscreen
            </button>
          )}
          {!solo && <button
            onClick={endAndStartNewRoom}
            className="rounded-full border border-white/20 bg-black/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-white shadow-lg backdrop-blur transition hover:bg-black/80"
          >
            End · new room
          </button>}
        </div>
      </main>
      {solo&&<div className="solo-controls">
        <nav><a href="/">‹ Home</a><b>SOLO</b>
        {["credits","ended"].includes(roomPhase)?<button onClick={()=>document.querySelector<HTMLButtonElement>("main.transmission [data-host-primary=true]")?.click()}>{roomPhase==="credits"?"Rematch":"Continue"}</button>:<button onClick={toggleMute}>{muted?"Sound on":"Mute"}</button>}</nav>
        <PlayPage localPlayer={localPlayer}/>
      </div>}</>
    );
  }

  return (
    <main className="studio lobby">
      <nav className="rail">
        <button onClick={() => navigate({ to: "/" })}>‹ Home</button>
        <ShowMark />
        <div>
          {!isFullscreen && <button onClick={toggleFullscreen}>Fullscreen</button>}
          <TvFit/><button onClick={openSettings}>Settings</button>
        </div>
      </nav>
      <div className="wall">
        <section>
          <strong>Join with your phone</strong>
          <h1>{creating || !room ? "····" : room.roomCode}</h1>
          <p>{joinUrl ? new URL(joinUrl).host + "/join" : "Opening room…"}</p>
        </section>
        {joinUrl && (
          <QRCodeSVG value={joinUrl} size={320} level="M" marginSize={4} title="Scan to join" />
        )}
        <div className="roster">
          <strong>
            {livePlayers.length} playing{" "}
            {audienceMembers.length > 0 && " · " + audienceMembers.length + " watching"}
          </strong>
          <div>
            {livePlayers.length === 0
              ? "Scan to join · Start here with 1+ player"
              : livePlayers.slice(-10).map((p) => (
                  <b key={p.id} data-team={p.team}>
                    {p.nickname}
                  </b>
                ))}
            {livePlayers.length > 10 && <span>+{livePlayers.length - 10}</span>}
          </div>
        </div>
      </div>
      {room && (
        <div hidden={settingsOpen}>
          <Library.Provider value={library}>
            {!busy&&(!requested||!!localPlayer)&&<LobbyDJ key={room.id} room={room} count={livePlayers.length} muted={muted||settingsOpen} unmute={toggleMute}/>}
          </Library.Provider>
        </div>
      )}
      <nav className="deck">
        {!canStart&&!requested&&<button disabled>Start show · Join first</button>}
        <button
          data-host-primary={canStart && !settingsOpen ? "true" : undefined}
          disabled={!room||busy||(requested&&!launched.current&&!error)}
          onClick={()=>canStart?handleStartClick():void actuallyStart(true)}
        >
          {busy?"Starting…":canStart?"Start show · "+livePlayers.length+(livePlayers.length===1?" player":" players"):"Play solo on this device"}
        </button>
        {canStart&&<button onClick={openSettings}>{customPackTitle || mixLabel}</button>}
      </nav>
      {error && (
        <div
          role="alert"
          className="absolute bottom-2 left-1/2 z-50 -translate-x-1/2 bg-red-950 p-3"
        >
          {error}
        </div>
      )}
      {/* SETTINGS SHEET — slide-in from right */}
      <AnimatePresence>
        {settingsOpen && (
          <Fragment key="settings-sheet">
            <motion.div
              key="settings-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSettingsOpen(false)}
              className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
            />
            <motion.aside
              key="settings-panel"
              data-settings="true"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 260 }}
              className="fixed right-0 top-0 z-50 flex h-[100vh] w-full max-w-md flex-col overflow-y-auto border-l border-white/10 bg-[oklch(0.10_0.02_270)] p-5 shadow-2xl"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">Settings</h2>
                <button
                  onClick={() => setSettingsOpen(false)}
                  className="rounded-full p-2 text-white/60 hover:bg-white/10 hover:text-white"
                  aria-label="Close settings"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mb-5">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-amber-200/80">
                  Mode
                </h3>
                <p className="mb-2 text-[11px] leading-snug text-white/50">
                  Pick a vibe. Locks every question this game to one difficulty bucket.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { mode: null, emoji: "🎲", label: "Surprise Me", sub: "All difficulties" },
                      { mode: "easy", emoji: "🍦", label: "Chill Mode", sub: "Easy only" },
                      { mode: "medium", emoji: "🚗", label: "Cruise Mode", sub: "Medium only" },
                      { mode: "hard", emoji: "🔥", label: "Sweat Mode", sub: "Hard only" },
                      {
                        mode: "impossible",
                        emoji: "🧠",
                        label: "Galaxy Brain",
                        sub: "Impossible only",
                      },
                    ] as { mode: DifficultyMode; emoji: string; label: string; sub: string }[]
                  ).map((m) => {
                    const selected = difficultyMode === m.mode;
                    return (
                      <button
                        key={m.label}
                        onClick={() => {
                          setDifficultyModeState(m.mode);
                          if (room) {
                            setDifficultyModeFn({
                              data: {
                                roomCode: room.roomCode,
                                hostSessionId: room.hostSessionId,
                                mode: m.mode,
                              },
                            }).catch((e) => toast.error((e as Error).message));
                          }
                        }}
                        className={`flex items-center gap-2 rounded-lg border p-2 text-left transition ${
                          selected
                            ? "border-amber-300/60 bg-amber-300/15 text-amber-100 shadow-[0_0_0_1px_oklch(0.78_0.16_85/0.3)_inset]"
                            : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10"
                        }`}
                      >
                        <span className="text-lg leading-none">{m.emoji}</span>
                        <span className="flex-1 leading-tight">
                          <span className="block text-xs font-semibold">{m.label}</span>
                          <span className="block text-[10px] text-white/50">{m.sub}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mb-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-amber-200/80">
                    Categories
                  </h3>
                  <span className="text-[10px] uppercase tracking-widest text-white/40">
                    {enabledCats.size}/{availableCategories.length} on
                  </span>
                </div>
                <p className="mb-2 text-[11px] leading-snug text-white/50">
                  Questions are pulled at random from whatever's checked. Tap a category to toggle
                  it.
                </p>
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => persistEnabled(new Set(availableCategories.map((c) => c.name)))}
                    className="rounded-lg border border-amber-300/50 bg-amber-300/10 px-3 py-2 text-xs font-bold uppercase tracking-wider text-amber-100 transition hover:bg-amber-300/25"
                  >
                    ✓ Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => persistEnabled(new Set())}
                    className="rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-bold uppercase tracking-wider text-white/70 transition hover:bg-white/10"
                  >
                    ✕ Clear all
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {allCategories.length === 0 ? (
                    <div className="col-span-2 rounded-lg border border-dashed border-white/10 p-3 text-xs text-white/40">
                      Loading categories…
                    </div>
                  ) : (
                    allCategories.map((c) => {
                      const checked = enabledCats.has(c.name);
                      return (
                        <button
                          key={c.name}
                          onClick={() => toggleCategory(c.name)}
                          className={`relative flex items-center gap-2 rounded-lg border p-2 text-left transition ${
                            checked
                              ? "border-amber-300/60 bg-amber-300/15 text-amber-100"
                              : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10"
                          }`}
                        >
                          <span className="text-lg leading-none">{emojiForCategory(c.name)}</span>
                          <span className="flex-1 text-xs font-semibold leading-tight">
                            {c.name}
                          </span>
                          <span className="text-[10px] text-white/40">{c.count}</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="mb-5">
                <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-amber-200/80">
                  Game options
                </h3>
                <div className="flex flex-col gap-2 text-sm text-white/80">
                  <Toggle label="Allow late joiners" on={allowLate} onChange={setAllowLate} />
                  <Toggle
                    label="Team mode (red vs blue)"
                    on={teamMode}
                    onChange={(next) => {
                      setTeamMode(next);
                      if (room) {
                        toggleTeamModeFn({
                          data: {
                            roomCode: room.roomCode,
                            hostSessionId: room.hostSessionId,
                            enabled: next,
                          },
                        }).catch((e) => toast.error((e as Error).message));
                      }
                    }}
                  />
                  {!customPackTitle && (
                    <CustomCodeEntry
                      onSubmit={(code) => {
                        if (code) navigate({ to: "/host", search: { code } });
                      }}
                    />
                  )}
                  <div className="mic-mode">
                    <small>DJ MILES · {libraryState}</small>
                    {!muted && settingsOpen && library.length > 0 && (
                      <SoundCheck key={String(party)} lines={library} />
                    )}
                    <span>DJ Miles · Clean commentary</span>
                  </div>
                  <Toggle label="Mute audio" on={muted} onChange={toggleMute} />
                </div>
              </div>

              {/* Keyboard hints hidden — players don't need them. Spacebar pause still works. */}
            </motion.aside>
          </Fragment>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {paused && (
          <motion.div
            key="pause-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 grid place-items-center bg-background/85 backdrop-blur"
          >
            <div className="text-center">
              <div className="font-display text-7xl font-black">Paused</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      onClick={() => onChange(!on)}
      className="flex items-center justify-between rounded-xl border border-border bg-background/40 px-3 py-2"
    >
      <span>{label}</span>
      <span
        className={`relative inline-block h-5 w-9 rounded-full transition ${
          on ? "bg-primary" : "bg-muted"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-background shadow transition-all ${
            on ? "left-[18px]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

async function loadPlayers(roomId: string): Promise<Player[]|null> {
  const { data,error } = await supabase
    .from("players")
    .select("id, nickname, score, avatar_url, team, is_audience")
    .eq("room_id", roomId)
    .order("created_at", { ascending: true });
  return error?null:(data ?? []) as Player[];
}

function CustomCodeEntry({ onSubmit }: { onSubmit: (code: string) => void }) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="mt-[1vh] text-[clamp(0.65rem,1.2vh,0.8rem)] text-white/40 underline-offset-2 hover:text-amber-200 hover:underline"
      >
        Have a custom pack code?
      </button>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const code = value.trim().toUpperCase();
        if (code.length < 4) return;
        onSubmit(code);
      }}
      className="mt-[1vh] flex items-center gap-2"
    >
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value.toUpperCase())}
        placeholder="PACK CODE"
        maxLength={12}
        className="w-36 rounded-lg border border-amber-400/40 bg-black/40 px-3 py-1.5 text-center font-mono text-sm font-bold uppercase tracking-widest text-amber-200 focus:outline-none"
      />
      <button
        type="submit"
        className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300"
      >
        Load
      </button>
      <button
        type="button"
        onClick={() => setOpen(false)}
        className="text-xs text-white/40 hover:text-white"
      >
        ✕
      </button>
    </form>
  );
}
