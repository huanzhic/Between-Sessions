export type TaskTemplate = { id: string; title: string; category: string; instructions: string };
export const categories = ["Movement", "Reflection", "Mindfulness", "Routine", "Other"];
export const presets: TaskTemplate[] = [
  { id: "walk", title: "Take a short walk", category: "Movement", instructions: "Choose a comfortable route and walk at your own pace." },
  { id: "topic", title: "Prepare a topic for next session", category: "Reflection", instructions: "Write down one topic you would like to bring to your next session." },
  { id: "breathing", title: "Notice your breathing", category: "Mindfulness", instructions: "Set aside a quiet moment to notice how you breathe." },
  { id: "routine", title: "Try a brief wind-down routine", category: "Routine", instructions: "Set aside a few quiet minutes before bedtime." },
  { id: "breathwork-skill", title: "Practice a breathwork skill", category: "Mindfulness", instructions: "Practice the breathwork skill you discussed with your therapist." },
  { id: "soft-daylight", title: "Spend time in soft daylight", category: "Routine", instructions: "Follow the daylight activity you planned with your therapist." },
  { id: "window", title: "Sit by a window", category: "Routine", instructions: "Spend some time sitting by a window." },
  { id: "meditation-10", title: "Do a 10-minute meditation", category: "Mindfulness", instructions: "Use the meditation practice you discussed with your therapist." },
  { id: "gym-training", title: "Go to the gym", category: "Movement", instructions: "Do the gym training you planned." },
  { id: "social-connection", title: "Connect with someone", category: "Other", instructions: "Reach out to someone you would like to connect with." },
  { id: "screen-free-bedtime", title: "Try a screen-free bedtime routine", category: "Routine", instructions: "Follow the screen-free wind-down you planned before bed." },
];
export function isTemplates(value: unknown): value is TaskTemplate[] {
  return Array.isArray(value) && value.every((x) => x && ["id", "title", "category", "instructions"].every((k) => typeof x[k] === "string"));
}
