import { it, expect } from "vitest";
import { rotate, socialCue, revealCue, nightTracks, cues } from "./miles";
it("distinguishes a genuine split from a unanimous or empty vote", () => {
  expect(socialCue("hot_take", 2, 2, false)).toBe("hot_tie");
  expect(socialCue("hot_take", 2, 1, false)).toBe("hot_minority");
  expect(socialCue("hot_take", 0, 0, false)).toBe("round_recap");
  expect(socialCue("hot_take", 0, 3, false)).toBe("round_recap");
  expect(socialCue("crowd_pleaser", 0, 0, false)).toBe("round_recap");
});
it("keeps a solo winner distinct from unanimous results", () => {
  expect(revealCue(1, 1)).toBe("all_correct");
  expect(revealCue(1, 5)).toBe("solo");
  expect(revealCue(0, 5)).toBe("all_wrong");
  expect(revealCue(2, 5, true)).toBe("streak_milestone");
});
it("plays a full rotation before repeats", () => {
  const seen: string[] = [];
  const list = ["a", "b", "c"].map((text) => ({ text }));
  expect(Array.from({ length: 5 }, () => rotate(list, seen, () => 0)?.text)).toEqual([
    "a",
    "b",
    "c",
    "a",
    "b",
  ]);
  expect(rotate([], seen)).toBeUndefined();
});
it("only loads unique approved files and moments", () => {
  expect(nightTracks.length).toBeGreaterThan(0);
  expect(new Set(nightTracks.map((x) => x.file)).size).toBe(nightTracks.length);
  for (const t of nightTracks) {
    expect(cues[t.moment]).toBeTruthy();
    expect(t.file).toMatch(/^persona_[a-z0-9_]+_9[23]\d{3}\.mp3$/);
    expect(t.ms).toBeGreaterThan(200);
  }
});
import { topicKey } from "./miles";
it("has three punchlines per topic and skips unknown prompts",()=>{
 expect(topicKey("Unknown prompt")).toBe("")
 for(let i=0;i<60;i++)expect(nightTracks.filter(t=>t.moment==="topic"+String(i).padStart(2,"0"))).toHaveLength(3)
})
