import type { WeeklySummarySources } from "./weekly-summary.js";

// Entirely fictional patient reports for local prompt evaluation.
export const summaryPromptV01Demo: WeeklySummarySources = {
  kind: "treatment_interval",
  sourceDraftVersion: 1,
  period: { previousSession: "2026-11-12", nextSession: "2026-11-19" },
  tasks: [
    { id: "breathwork", title: "Breathwork", completed: true, completionStatus: "completed",
      completionNote: "I tried two minutes of breathwork on Monday. I felt a little calmer afterward.", answers: [] },
    { id: "walking", title: "Walking", completed: false, completionStatus: "partially_completed",
      completionNote: "I planned five walks and took two five-minute walks. Rain stopped me on the other days.", answers: [] },
    { id: "sunlight", title: "Natural sunlight", completed: false, completionStatus: "not_completed",
      completionNote: "I did not go outside for sunlight because of the rain.", answers: [] },
    { id: "window", title: "Sitting by a window", completed: true, completionStatus: "completed",
      completionNote: "I sat by a window for five minutes on two days. I did not go outside on those days.", answers: [] },
    { id: "meditation", title: "10-minute meditation", completed: false, completionStatus: "partially_completed",
      completionNote: "I tried once for four minutes, then stopped because I felt restless. I did not finish ten minutes.", answers: [] },
    { id: "gym", title: "Gym training", completed: false, completionStatus: "not_completed",
      completionNote: "I did not go to the gym because my work shift ran late.", answers: [] },
    { id: "social", title: "Social connection", completed: true, completionStatus: "completed",
      completionNote: "I called a friend on Saturday and felt supported.", answers: [] },
    { id: "sleep", title: "Sleep routines", completed: false, completionStatus: "partially_completed",
      completionNote: "I followed my bedtime routine on three of seven nights. I did not have trouble sleeping.", answers: [] },
    { id: "screen", title: "Screen time", completed: false, completionStatus: "partially_completed",
      completionNote: "On two evenings I reduced screen time from sixty to forty-five minutes. Other evenings were unchanged.", answers: [] },
    { id: "meals", title: "Regular meals", completed: false, completionStatus: "not_completed",
      completionNote: "I skipped lunch on two busy workdays and did not meet my regular-meals goal.", answers: [] },
    { id: "habits", title: "Small habits", completed: true, completionStatus: "completed",
      completionNote: "I drank a glass of water after brushing my teeth on three days.", answers: [] },
  ],
  personalMessage: "My main concern is fitting these activities around work. Earlier this interval I felt tense, about 7 out of 10. Today I feel calmer, about 4 out of 10. My coworker felt anxious, but I felt okay when we talked. Calling my friend helped me feel supported. I am willing to try smaller steps. Next week I want to walk for five minutes on Tuesday and Thursday and put my phone away ten minutes before bed on two evenings.",
};
