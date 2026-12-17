export const drafts = {
  all_wrong: ["The houseplant tied you.", "Group hug. Then tutoring.", "Even the buzzer flinched."],
  all_correct: [
    "Who left the answers out?",
    "Look at you, sharing a brain!",
    "Quick, call your teachers!",
  ],
  intro_hype: [
    "Welcome! I checked your references. Your moms think you can win.",
    "Winner gets bragging rights. Last place gets the fitted sheet to fold.",
    "My DJ name was taken. Apparently, there’s already a Bluetooth speaker.",
  ],
  leader_changed: [
    "New leader! Somebody reset the seat and mirrors.",
    "That victory speech is now a rough draft.",
    "That lead expired faster than a free trial.",
  ],
  round_recap: [
    "I’ve seen less drama in a family group chat with a missing charger.",
    "Some of you are playing chess. Somebody’s eating the pieces.",
    "We checked the replay. Blaming the Wi-Fi has been denied.",
  ],
  final_hype: [
    "Your points have asked to speak to a financial advisor.",
    "Now’s a great time to find out who lied about being good at trivia.",
    "Take a good look at those points. Get a picture together.",
  ],
};
export function matchesMoment(path: string, moment: string) {
  return path.startsWith("persona/persona_" + moment + "_");
}
