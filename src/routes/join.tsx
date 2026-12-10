import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useServerFn } from "@tanstack/react-start";
import { joinRoom, updatePlayerAvatar } from "@/lib/rooms.functions";
import { getOrCreateSessionId, loadPlayerSession, savePlayerSession } from "@/lib/player-session";
import { supabase } from "@/integrations/supabase/client";
import { SelfieCapture } from "@/components/SelfieCapture";
import { LegalFooter } from "@/components/LegalFooter";
import { playFunnySoundById } from "@/lib/funny-sounds";
import { useLobbyChatter } from "@/hooks/use-lobby-chatter";

const searchSchema = z.object({
  code: z.string().optional(),
});

export const Route = createFileRoute("/join")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Join a game — Beat the Drop Trivia" },
      { name: "description", content: "Enter the 4-letter room code from the host's screen." },
      { property: "og:title", content: "Join — Beat the Drop Trivia" },
      { property: "og:description", content: "Type the code, pick a nickname, play." },
    ],
  }),
  component: JoinPage,
  errorComponent: JoinRouteError,
});

function JoinRouteError({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  return (
    <main className="grid min-h-screen place-items-center bg-zinc-950 px-6 text-amber-50">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-3xl font-black text-amber-200">Join didn’t load</h1>
        <p className="mt-3 text-sm text-amber-100/75">
          Refresh this page, or go to droptrivia.app/join and type the game PIN.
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
            Enter code
          </a>
        </div>
      </div>
    </main>
  );
}

type Step = "form" | "consent" | "selfie";
const sanitizeCode = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 4);

function JoinPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/join" });
  const joinFn = useServerFn(joinRoom);
  const updateAvatarFn = useServerFn(updatePlayerAvatar);

  const [code, setCode] = useState(() => sanitizeCode(search.code ?? ""));
  const [nickname, setNickname] = useState("");
  const [showCodeInput, setShowCodeInput] = useState(
    () => sanitizeCode(search.code ?? "").length !== 4,
  );
  const [addPhoto, setAddPhoto] = useState(false);
  const joinInFlight = useRef(false);
  const selfieInFlight = useRef(false);

  // Read saved data only after hydration. Prefer the new QR code over the old room.
  useEffect(() => {
    const existing = loadPlayerSession();
    if (search.code !== undefined) setCode(sanitizeCode(search.code));
    else if (existing) setCode((value) => value || existing.roomCode);
    if (existing) setNickname((value) => value || existing.nickname);
  }, [search.code]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("form");
  const [sessionId, setSessionId] = useState<string>("");
  const [playerId, setPlayerId] = useState("");

  useLobbyChatter();

  const trimmedNickname = nickname.trim();
  const codeOk = code.length === 4;
  const nickOk = trimmedNickname.length >= 1;
  const canSubmit = codeOk && nickOk && !submitting;

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (joinInFlight.current) return;
    setError(null);
    if (!codeOk || !nickOk) {
      setError(
        codeOk
          ? "Enter a nickname to join."
          : "Enter the 4-letter room code from the host’s screen.",
      );
      return;
    }
    joinInFlight.current = true;
    setSubmitting(true);
    try {
      const sid = getOrCreateSessionId();
      const result = await joinFn({
        data: { roomCode: code, nickname: trimmedNickname, sessionId: sid },
      });
      savePlayerSession({ sessionId: sid, roomCode: code, nickname: trimmedNickname });
      setSessionId(sid);
      setPlayerId(result.playerId);
      // Preview the funny sound this player is locked into for the game.
      try {
        playFunnySoundById(result.funnySoundId, result.playerId);
      } catch {
        /* Sound preview is non-critical; never block joining. */
      }
      if (addPhoto) setStep("consent");
      else void navigate({ to: "/play" });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      joinInFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handleSelfie(blob: Blob) {
    if (selfieInFlight.current || !playerId) return;
    selfieInFlight.current = true;
    try {
      const path = `${code}/${playerId}-${Date.now()}.jpg`;
      const { error: upErr } = await supabase.storage
        .from("avatars")
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;
      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      await updateAvatarFn({
        data: { roomCode: code, sessionId, avatarUrl: data.publicUrl },
      });
    } catch (e) {
      console.error(e);
    } finally {
      navigate({ to: "/play" });
    }
  }

  return (
    <main
      className="relative min-h-screen text-amber-50"
      style={{
        background:
          "radial-gradient(ellipse 90% 60% at 50% 0%, oklch(0.22 0.04 270 / 0.95), oklch(0.06 0.02 270) 70%)",
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 60% 40% at 50% 110%, oklch(0.55 0.18 60 / 0.25), transparent 60%)",
        }}
      />
      <div className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 py-10">
        <button
          onClick={() => navigate({ to: "/" })}
          className="self-start text-sm text-amber-200/70 hover:text-amber-100"
        >
          ← Home
        </button>

        {step === "form" ? (
          <div className="my-auto rounded-3xl border border-amber-300/20 bg-white/5 p-6 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)] backdrop-blur">
            <h1 className="font-display text-4xl font-bold tracking-tight">
              <span className="bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 bg-clip-text text-transparent">
                Join the game
              </span>
            </h1>
            <p className="mt-2 text-sm text-amber-100/70">
              {showCodeInput
                ? "Enter the room code from the host’s screen."
                : "Pick the name you want on the scoreboard."}
            </p>

            <form onSubmit={handleJoin} className="mt-6 flex flex-col gap-5" aria-busy={submitting}>
              {showCodeInput ? (
                <div>
                  <label
                    htmlFor="join-room-code"
                    className="mb-2 block text-xs uppercase tracking-[0.2em] text-amber-200/70"
                  >
                    Room code
                  </label>
                  <input
                    id="join-room-code"
                    value={code}
                    onChange={(e) => setCode(sanitizeCode(e.target.value))}
                    inputMode="text"
                    autoCapitalize="characters"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="ABCD"
                    className="w-full rounded-2xl border border-amber-300/30 bg-black/30 px-5 py-5 text-center font-mono text-4xl font-black tracking-[0.4em] text-amber-100 placeholder:text-amber-200/30 outline-none focus:border-amber-300"
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between rounded-2xl border border-amber-300/25 bg-amber-300/10 px-4">
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-amber-100/75">Room</span>
                    <span className="font-mono text-xl font-black tracking-widest text-amber-100">
                      {code}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCodeInput(true)}
                    className="min-h-11 px-2 text-sm font-semibold text-amber-200 hover:text-white"
                  >
                    Change
                  </button>
                </div>
              )}
              <div>
                <label
                  htmlFor="join-nickname"
                  className="mb-2 block text-xs uppercase tracking-[0.2em] text-amber-200/70"
                >
                  Nickname
                </label>
                <input
                  id="join-nickname"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value.slice(0, 20))}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Your name"
                  className="w-full rounded-2xl border border-amber-300/30 bg-black/30 px-5 py-4 text-lg text-amber-50 placeholder:text-amber-200/30 outline-none focus:border-amber-300"
                />
              </div>

              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-1 text-sm text-amber-100/80">
                <input
                  type="checkbox"
                  checked={addPhoto}
                  onChange={(event) => setAddPhoto(event.target.checked)}
                  className="size-5 shrink-0 accent-amber-300"
                />
                Add a profile photo <span className="text-amber-100/55">(optional)</span>
              </label>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100"
                >
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={submitting}
                className={`rounded-full px-6 py-4 text-base font-bold uppercase tracking-wider transition ${
                  canSubmit
                    ? "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-[0_0_40px_oklch(0.85_0.18_85/0.35)] hover:brightness-110"
                    : "bg-white/10 text-amber-100/40"
                }`}
              >
                {submitting ? "Joining…" : "Join game"}
              </button>
            </form>
            <div className="mt-6 text-center text-xs text-amber-100/60">
              <button
                type="button"
                onClick={() => navigate({ to: "/audience", search: { code: code || undefined } })}
                className="font-semibold text-amber-200 underline underline-offset-2 hover:text-amber-100"
              >
                Watch as audience
              </button>
            </div>
          </div>
        ) : step === "consent" ? (
          <div className="my-auto rounded-3xl border border-amber-300/20 bg-white/5 p-6 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.6)] backdrop-blur">
            <h1 className="font-display text-3xl font-black tracking-tight">
              <span className="bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 bg-clip-text text-transparent">
                Add a profile photo
              </span>
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-amber-100/80">
              Your selfie is shown to other players on the TV and leaderboard. We store it on our
              server for up to <strong className="text-amber-200">24 hours</strong>, then it's
              automatically deleted.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-amber-100/80">
              You can skip it and play without a photo. By tapping{" "}
              <strong className="text-amber-200">Allow camera</strong>, you agree to our{" "}
              <Link
                to="/legal/privacy"
                className="underline underline-offset-2 hover:text-amber-100"
              >
                Privacy Policy
              </Link>
              .
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button
                onClick={() => navigate({ to: "/play" })}
                className="flex-1 rounded-full border border-amber-300/30 bg-white/5 px-6 py-4 text-sm font-bold uppercase tracking-wider text-amber-100 hover:bg-white/10"
              >
                Skip selfie
              </button>
              <button
                onClick={() => setStep("selfie")}
                className="flex-1 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-6 py-4 text-sm font-bold uppercase tracking-wider text-amber-950 shadow-[0_0_40px_oklch(0.85_0.18_85/0.35)] hover:brightness-110"
              >
                Allow camera
              </button>
            </div>
          </div>
        ) : (
          <div className="my-auto">
            <h1 className="font-display text-3xl font-black tracking-tight">
              <span className="bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 bg-clip-text text-transparent">
                Take a selfie
              </span>
            </h1>
            <p className="mt-2 text-sm text-amber-100/70">
              Shown on the TV next to your score. Deleted within 24 hours.
            </p>
            <div className="mt-8">
              <SelfieCapture
                onCapture={(b) => void handleSelfie(b)}
                onSkip={() => navigate({ to: "/play" })}
              />
            </div>
          </div>
        )}
        <LegalFooter />
      </div>
    </main>
  );
}
