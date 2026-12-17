type Standing = {
  nickname: string;
  score: number;
  current_round_score?: number;
  is_audience?: boolean;
};
export function photoFinish(players: Standing[]) {
  const live = players.filter((p) => !p.is_audience).sort((a, b) => b.score - a.score);
  const [a, b] = live;
  if (!a) return "";
  if (!b) return a.nickname + " gets both armrests.";
  if (a.score === b.score) return "Dead heat. Nobody touch the trophy.";
  const margin = (a.score - b.score).toLocaleString();
  const before = (p: Standing) => p.score - (p.current_round_score ?? 0);
  return live.some((p) => before(p) > before(a))
    ? a.nickname + " steals it by " + margin + ". Somebody check the security footage."
    : a.nickname + " holds on by " + margin + ". " + b.nickname + ", practice starts Monday.";
}
export function boothCall(
  rows: (Standing & { current_answer: number | null })[],
  correct: number,
  q: number,
) {
  const live = rows.filter((p) => !p.is_audience),
    locked = live.filter((p) => p.current_answer != null);
  const right = locked.filter((p) => p.current_answer === correct);
  if (!locked.length) return "I’ve had louder Tuesdays at the DMV.";
  if (!right.length)
    return locked.length > 1 && locked.every((p) => p.current_answer === locked[0].current_answer)
      ? "You all picked the same wrong answer. Was there a meeting?"
      : [
          "Nobody got it. The houseplant is still tied for first.",
          "Zero correct. Good thing this isn’t the emergency exit quiz.",
        ][q % 2];
  if (right.length === live.length) return "Everybody got it. Put the group chat on the table.";
  if (right.length === 1) return right[0].nickname + " knew it. The rest of you brought vibes.";
  const before = (p: Standing) => p.score - (p.current_round_score ?? 0);
  const prev = [...live].sort((a, b) => before(b) - before(a));
  const [a, b] = [...live].sort((a, b) => b.score - a.score);
  if (a.score > b.score && before(prev[0]) > before(a))
    return a.nickname + " just took " + prev[0].nickname + "’s seat. Still warm.";
  const miss = locked.find((p) => p.current_answer !== correct);
  return miss
    ? [
        miss.nickname + ", blink twice if your thumb acted alone.",
        miss.nickname + " was testing the wrong button. It works.",
        miss.nickname + ", we’ll edit that out of the wedding video.",
      ][q % 3]
    : "The quiet ones are doing the math.";
}
export function sideCall(kind: string, name: string, votes: number, total: number, prompt = "") {
  if (kind === "two_truths")
    return !total
      ? "My witness has left the group chat."
      : votes === total
        ? name + " fooled everyone. Get that résumé in before they check."
        : votes
          ? name + " fooled " + votes + ". HR would like a word."
          : "That poker face came with subtitles.";
  if (kind === "hot_take")
    return !total
      ? "My microphone is getting lonely."
      : votes * 2 === total
        ? "A perfect split. Separate checks, please."
        : !votes || votes === total
          ? "Unanimous. Nobody gets paid. Welcome to the internship."
          : "There goes the group vacation. Two separate Airbnbs.";
  if (!votes) return "No votes. Even my mother left me on read.";
  if (kind === "finish_sentence")
    return /wedding/i.test(prompt)
      ? name + ", we said finish the sentence. You ended the engagement."
      : /alien/i.test(prompt)
        ? name + ", NASA just blocked your number."
        : /dentist/i.test(prompt)
          ? name + ", that’s why I floss before the appointment."
          : name + ", that sentence just got its own publicist.";
  return votes === total
    ? name + " swept the room. Tip your ghostwriter."
    : name + " got laughs. Please don’t start a podcast.";
}

export function encoreLine(name: string, gap: number, streak: number, fast: number) {
  if (!gap) return "Shared trophy. Please agree on a pickup schedule.";
  if (gap <= 100) return name + " wins by " + gap + ". I’ve seen wider gaps in a hotel curtain.";
  if (streak >= 4)
    return name + " got " + streak + " in a row. Please act surprised at the family reunion.";
  if (fast >= 3) return name + " was fastest " + fast + " times. That thumb has its own agent.";
  return name + " wins. Here comes the humble speech rehearsed in the car.";
}
