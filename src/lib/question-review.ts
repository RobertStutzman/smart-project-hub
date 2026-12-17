import { dedupeKey } from "./dedupe";
type Entry = {
  id: string;
  question_text: string;
  category: string;
  correct_answer: string;
  wrong_1: string;
  wrong_2: string;
  wrong_3: string;
  tts_path?: string | null;
  content_rating?: string;
  difficulty: string;
};
export const checks = {
  repeat: "Repeated wording",
  conflict: "Different answer keys",
  options: "Repeated or blank choices",
  long: "Long on TV",
  audio: "No voice path",
  mature: "Adult archive",
};
export type Check = keyof typeof checks;
export const answers = (q: Entry) => [q.correct_answer, q.wrong_1, q.wrong_2, q.wrong_3];
export function review(rows: Entry[]) {
  const text = (s: string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const groups = new Map<string, Entry[]>();
  for (const q of rows) {
    const k = dedupeKey(q.question_text) || text(q.question_text);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(q);
  }
  const flags = new Map<string, Check[]>(),
    counts = { repeat: 0, conflict: 0, options: 0, long: 0, audio: 0, mature: 0 };
  for (const g of groups.values()) {
    const conflict = new Set(g.map((q) => text(q.correct_answer))).size > 1;
    for (const q of g) {
      const f: Check[] = [],
        a = answers(q).map(text);
      if (g.length > 1) f.push("repeat");
      if (conflict) f.push("conflict");
      if (a.includes("") || new Set(a).size !== 4) f.push("options");
      if (q.question_text.length > 140 || a.some((s) => s.length > 55)) f.push("long");
      if (!q.tts_path) f.push("audio");
      if (q.content_rating === "ma") f.push("mature");
      flags.set(q.id, f);
      for (const k of f) counts[k]++;
    }
  }
  return { flags, counts };
}
