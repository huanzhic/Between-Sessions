import { z } from "zod";

export const voiceDurationSeconds = 60;
export const voiceSampleRate = 16_000;
export const voiceWavHeaderBytes = 44;
export const voiceWavLimit = voiceWavHeaderBytes + voiceDurationSeconds * voiceSampleRate * 2;
export const VoiceTranscript = z.strictObject({ text: z.string().trim().min(1).max(12_000) });
