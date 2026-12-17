import tracks from "./night-tracks.json";
export const cues: Record<string, string> = {
  intro_hype: "Welcome",
  question_open: "Question opens",
  all_correct: "Perfect room",
  all_wrong: "Everyone missed",
  solo: "Lone genius",
  split_correct: "Mixed results",
  streak_milestone: "On a streak",
  leader_changed: "New leader",
  round_recap: "Round recap",
  hot_tie: "Hot Take · tie",
  hot_minority: "Hot Take · minority",
  bluff: "Two Truths",
  crowd: "Crowd Pleaser",
  finish: "Finish the Sentence",
  final_hype: "Final wager",
  winner: "Champion",
  credits_open: "Sign-off",
  rematch: "Rematch",
};
export type Track = { moment: string; file: string; text: string; ms: number };
export const nightTracks: Track[] = tracks;
export function socialCue(format: string, agree: number, disagree: number, hasWinner: boolean) {
  if (format === "hot_take")
    return !agree || !disagree ? "round_recap" : agree === disagree ? "hot_tie" : "hot_minority";
  if (format === "two_truths") return hasWinner ? "bluff" : "round_recap";
  if (!hasWinner) return "round_recap";
  return format === "finish_sentence" ? "finish" : "crowd";
}
export function revealCue(right: number, total: number, streak = false) {
  if (!right) return "all_wrong";
  if (right === total) return "all_correct";
  if (right === 1) return "solo";
  return streak ? "streak_milestone" : "split_correct";
}
export function rotate<T extends { text: string }>(
  items: T[],
  last: string[],
  random = Math.random,
) {
  if (!items.length) return;
  const unseen = items.filter((x) => !last.includes(x.text));
  const oldest = last.find((line) => items.some((x) => x.text === line));
  const pick = unseen.length
    ? unseen[Math.floor(random() * unseen.length)]
    : (items.find((x) => x.text === oldest) ?? items[0]);
  const i = last.indexOf(pick.text);
  if (i >= 0) last.splice(i, 1);
  last.push(pick.text);
  return pick;
}
const keys=[4154322006, 185454346, 3072985301, 2483612614, 3122012598, 394429474, 4040253397, 232197689, 744847799, 734994122, 707903741, 3644450083, 1733361086, 351479372, 3602904839, 1726774422, 3818958004, 3407621828, 3314889349, 550492078, 857174977, 278894400, 3239946804, 2378994579, 2511215833, 1276919983, 3378252286, 3276629934, 3177232739, 2475144829, 4252876657, 3466501723, 1975422263, 2761980114, 4073777463, 1800584648, 1727493208, 1733908532, 2968043969, 1649565417, 916264386, 887175124, 3427347911, 879294814, 1748183968, 3431967244, 1503747202, 459369736, 2322522949, 2312628369, 538720643, 1647741628, 3617320899, 3099590064, 2271152369, 1374226065, 2108034195, 1577302709, 1552799221, 3551988013]
export function topicKey(prompt:string){
 let h=2166136261
 for(const c of prompt)h=Math.imul(h^c.codePointAt(0)!,16777619)>>>0
 const i=keys.indexOf(h)
 return i<0?"":"topic"+String(i).padStart(2,"0")
}
keys.forEach((_,i)=>{cues["topic"+String(i).padStart(2,"0")]="Special prompt "+(i+1)})
