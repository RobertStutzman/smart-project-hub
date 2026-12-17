import { topicKey, socialCue } from "@/lib/miles";
import { sideCall } from "@/lib/after-hours";
import { useEffect, useState } from "react";
import { Line, ballot, directions } from "../show/SideB";
import { useRecording } from "../show/Booth";
import { sting, RecordMeter } from "../show/Director";
import { ASYM_LABELS, type AsymFormat } from "@/lib/asymmetry";

type Player = {
  id: string;
  session_id: string;
  nickname: string;
  avatar_url: string | null;
  score: number;
  current_round_score: number | null;
};

type Submission = {
  text?: string;
  choice?: "agree" | "disagree";
  statements?: string[];
  lieIndex?: number;
};

type Props = {
  format: AsymFormat;
  prompt: string;
  players: Player[]; // non-audience
  sourceSessionId: string | null;
  submissions: Record<string, Submission>;
  votes: Record<string, string | number>;
  endsAt: string | null;
};

function useCountdown(endsAt: string | null): number {
  const [n, setN] = useState(() => calc(endsAt));
  useEffect(() => {
    setN(calc(endsAt));
    if (!endsAt) return;
    const id = window.setInterval(() => setN(calc(endsAt)), 250);
    return () => window.clearInterval(id);
  }, [endsAt]);
  return n;
}
function calc(endsAt: string | null): number {
  if (!endsAt) return 0;
  const ms = new Date(endsAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 1000));
}

function Booth({
  line,
  moment = "idle_interject",
  delay = 7000,
}: {
  line: string;
  moment?: string;
  delay?: number;
}) {
  const { audio, cue } = useRecording(moment, true, false, delay);
  return (
    <footer>
      {audio ? (
        <RecordMeter audio={audio} guest={cue?.voice === "sasha"} />
      ) : (
        <div className="miles">
          <i />
        </div>
      )}
      <div>
        <small>{cue?.voice === "sasha" ? "Sasha" : "DJ Miles"} / After Hours</small>
        <p>{audio ? cue?.text : line}</p>
      </div>
    </footer>
  );
}
export function AsymSubmitStage({
  format,
  prompt,
  players,
  sourceSessionId,
  submissions,
  endsAt,
}: Props) {
  const secs = useCountdown(endsAt);
  const truth = format === "two_truths";
  const target = truth ? 1 : players.length;
  const count = truth
    ? Number(!!submissions[sourceSessionId ?? ""]?.statements)
    : players.filter((p) => submissions[p.session_id]).length;
  const source = players.find((p) => p.session_id === sourceSessionId);
  return (
    <section className="studio broadcast">
      <header>
        {ASYM_LABELS[format]} <b>{secs}s</b>
      </header>
      <small>{truth ? source?.nickname + " is writing" : directions[format]}</small>
      <h1>{prompt}</h1>
      <div className="levels">
        {Array.from({ length: target }, (_, i) => (
          <i key={i} data-lit={i < count} />
        ))}
      </div>
      <small>
        {count} / {target} sealed
      </small>
      <Booth
        line={
          {
            hot_take: "Phones down. When the room splits, hold ’em high.",
            two_truths: "Good news. Nobody here is under oath.",
            finish_sentence: "Make it a sentence you’d hate to see in a work email.",
            crowd_pleaser: "Anonymous for now. I kept the receipts.",
          }[format]
        }
      />
    </section>
  );
}

function usePage(length: number, size: number, delay: number) {
  const [n, set] = useState(0);
  const pages = Math.max(1, Math.ceil(length / size));
  useEffect(() => {
    if (pages === 1) return;
    const id = setInterval(() => set((v) => (v + 1) % pages), delay);
    return () => clearInterval(id);
  }, [pages, delay]);
  return (n % pages) * size;
}
export function AsymVoteStage({
  format,
  prompt,
  players,
  sourceSessionId,
  submissions,
  votes,
  endsAt,
}: Props) {
  const secs = useCountdown(endsAt);
  const truth = format === "two_truths";
  const items = truth
    ? (submissions[sourceSessionId ?? ""]?.statements ?? []).map((text, i) => ({
        text,
        label: String(i + 1),
      }))
    : ballot(submissions);
  const start = usePage(items.length, 4, 3500);
  return (
    <section className="studio broadcast voting">
      <header>
        {truth ? "Find the lie" : "Vote on your phone"} · {Object.keys(votes).length}/
        {players.length - Number(truth)} in <b>{secs}s</b>
      </header>
      <h2>{prompt}</h2>
      <div className="ballots">
        {items.slice(start, start + 4).map((it) => (
          <article key={it.label}>
            <b>{it.label}</b>
            {it.text}
          </article>
        ))}
      </div>
      <small>
        {truth ? "One fake. Two very questionable life choices." : "Authors revealed after voting"}
      </small>
    </section>
  );
}

export function AsymRevealStage({
  format,
  prompt,
  players,
  sourceSessionId,
  submissions,
  votes,
  scoringDeltas,
}: Props & { scoringDeltas: Record<string, number> }) {
  useEffect(() => {
    const t = setTimeout(() => sting("hit"), 420);
    return () => clearTimeout(t);
  }, []);
  const all = Object.values(votes);
  const ranked = ballot(submissions)
    .map((it) => ({
      ...it,
      n: all.filter((v) => v === it.key).length,
      name: players.find((p) => p.session_id === it.key)?.nickname,
    }))
    .sort((a, b) => b.n - a.n);
  const wins = ranked.filter((it) => it.n && it.n === ranked[0]?.n);
  const top = wins[usePage(wins.length, 1, Math.max(1200, 8000 / Math.max(1, wins.length)))];
  const source = players.find((p) => p.session_id === sourceSessionId);
  const sub = submissions[sourceSessionId ?? ""];
  const lie = sub?.lieIndex;
  const guesses = Object.entries(votes).filter(([sid]) => sid !== sourceSessionId);
  const fooled = guesses.filter(([, v]) => Number(v) !== lie).length;
  const agree = Object.values(submissions).filter((s) => s.choice === "agree").length;
  const disagree = Object.values(submissions).filter((s) => s.choice === "disagree").length;
  const split = agree + disagree;
  const finish = format === "finish_sentence";
  const start = usePage(players.length, 8, 2600);
  let quip = "";
  let body;
  if (format === "hot_take") {
    quip = !split
      ? "Dead air. My producer loves that."
      : agree === disagree
        ? "A tie. I’ll notify the Supreme Court."
        : !agree || !disagree
          ? "Unanimous. That’s unsettling."
          : "The group chat is about to split into two smaller group chats.";
    body = (
      <>
        <h2>{prompt}</h2>
        <div className="split">
          <strong>{agree} Agree</strong>
          <strong>{disagree} Disagree</strong>
        </div>
        <div className="meter">
          <i style={{ width: (split ? (100 * agree) / split : 50) + "%" }} />
        </div>
        <small>
          Phones up ·{" "}
          {split === 0
            ? "No picks"
            : agree === disagree
              ? "Even split"
              : !agree || !disagree
                ? "Unanimous"
                : (agree < disagree ? "Agree" : "Disagree") + " wins the minority bonus"}
        </small>
      </>
    );
  } else if (format === "two_truths") {
    quip =
      lie == null
        ? "We lost our witness."
        : fooled
          ? "Keep that face. You’re calling in sick tomorrow."
          : "That poker face came with subtitles.";
    body =
      lie == null ? (
        <h1>No statements filed</h1>
      ) : (
        <>
          <small>
            {source?.nickname} fooled {fooled} of {guesses.length} voters
          </small>
          <h1>{sub.statements?.[lie]}</h1>
          <div className="verdict">
            {sub.statements?.map((_, i) => (
              <strong key={i} data-lie={lie === i}>
                #{i + 1} {lie === i ? "Lie" : "True"} · {guesses.filter(([, v]) => +v === i).length}{" "}
                vote{guesses.filter(([, v]) => +v === i).length === 1 ? "" : "s"}
              </strong>
            ))}
          </div>
        </>
      );
  } else {
    quip = finish
      ? "And that’s why we’re on after midnight."
      : "And just like that, someone’s putting “comedian” in their bio.";
    body = !top ? (
      <h1>No votes cast</h1>
    ) : (
      <>
        <small>
          {wins.length > 1 ? "Tied for first" : finish ? "The winning line" : "Crowd favorite"} ·{" "}
          {top.label} / {top.name} · {top.n} of {all.length} votes
        </small>
        {finish ? (
          <h1 key={top.key}>
            <Line prompt={prompt} ending={top.text} />
          </h1>
        ) : (
          <>
            <h1 key={top.key}>“{top.text}”</h1>
            <div className="vote-bars">
              {ranked.slice(0, 4).map((it) => (
                <span key={it.key}>
                  {it.label} · {it.name}
                  <i style={{ width: (100 * it.n) / top.n + "%" }} />
                  {it.n}
                </span>
              ))}
            </div>
          </>
        )}
      </>
    );
  }
  return (
    <section className="studio broadcast payoff" data-format={format}>
      <div className="rim" aria-hidden />
      <header>
        {ASYM_LABELS[format]} <b>On air</b>
      </header>
      {body}
      <div className="payout">
        {players.slice(start, start + 8).map((p) => (
          <span key={p.id}>
            {p.nickname} <b>+{scoringDeltas[p.session_id] ?? 0}</b>
          </span>
        ))}
      </div>
      <Booth
        line={
          format === "hot_take"
            ? sideCall(format, "", agree, split)
            : format === "two_truths" && lie != null
              ? sideCall(format, source?.nickname ?? "Our witness", fooled, guesses.length)
              : top && wins.length === 1
                ? sideCall(format, top.name ?? "Our winner", top.n, all.length, prompt)
                : quip
        }
        delay={950}
        moment={
          topicKey(prompt) ||
          socialCue(
            format,
            agree,
            disagree,
            format === "two_truths" ? lie != null && guesses.length > 0 : wins.length === 1,
          )
        }
      />
    </section>
  );
}
