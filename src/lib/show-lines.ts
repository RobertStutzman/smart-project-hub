import { nightTracks } from "./miles";
const catalogue = new Map(nightTracks.map((t) => ["persona/" + t.file, t]));
export type BoothLine = {
  moment: string;
  voice: "standard" | "adult" | "sasha";
  text: string;
  url: string;
  ms?: number;
};
export type ClipRow = { storage_path: string; category: string; label: string };
const folders = [
  ["Persona", "persona/persona_", "standard"],
  ["Persona Adult Elf", "persona-adult-elf/persona_adult_", "adult"],
  ["Persona Adult Female", "persona-adult-female/persona_adult_f_", "sasha"],
] as const;
// Restrict selection to short, generic recordings. A named roast should never
// call out someone who isn't playing in this room.
export function selectBoothLines(rows: ClipRow[], _party: boolean) {
  const byCue = new Map<string, (Omit<BoothLine, "url"> & { path: string })[]>();
  for (const row of rows) {
    const folder = folders.find(
      ([category, prefix]) => row.category === category && row.storage_path.startsWith(prefix),
    );
    if (!folder || folder[2] !== "standard") continue;
    const special = catalogue.get(row.storage_path);
    if (special) {
      if (special.text === row.label) {
        const key = "new:" + special.moment;
        const group = byCue.get(key) ?? [];
        group.push({
          moment: special.moment,
          voice: "standard",
          text: row.label,
          path: row.storage_path,
          ms: special.ms,
        });
        byCue.set(key, group);
      }
      continue;
    }
    if (/_9[23]\d{3}\.mp3$/.test(row.storage_path)) continue;
    const match =
      /^(intro_hype|all_wrong|all_correct|round_recap|round_transition|split_correct|idle_interject|leader_changed|final_hype|credits_open|question_open|comeback|first_blood|streak_milestone)_\d+\.mp3$/.exec(
        row.storage_path.slice(folder[1].length),
      );
    if (!match || !row.label.trim() || row.label.length > 86 || /[{}]/.test(row.label)) continue;
    const moment = match[1],
      voice = folder[2],
      key = voice + moment;
    const group = byCue.get(key) ?? [];
    group.push({ moment, voice, text: row.label, path: row.storage_path });
    byCue.set(key, group);
  }
  return Array.from(byCue.values()).flatMap((group) => {
    for (let i = group.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [group[i], group[j]] = [group[j], group[i]];
    }
    if (group[0]?.ms) return group.slice(0, 8);
    // Reserve one spot for the new clean set once recordings are registered.
    const featured = group.findIndex((c) => /_9100[0-2]\.mp3$/.test(c.path));
    if (featured > 4) [group[0], group[featured]] = [group[featured], group[0]];
    return group.slice(0, 5);
  });
}
