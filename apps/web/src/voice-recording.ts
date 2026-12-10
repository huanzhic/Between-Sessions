import { VoiceTranscript, voiceDurationSeconds, voiceSampleRate, voiceWavHeaderBytes } from "@between-sessions/contracts";
import { RequestError } from "./connection-api";

export async function recordingWav(recording: Blob): Promise<Blob> {
  const context = new OfflineAudioContext(1, 1, voiceSampleRate);
  const audio = await context.decodeAudioData(await recording.arrayBuffer());
  const frames = Math.min(audio.length, voiceSampleRate * voiceDurationSeconds);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel));
  const buffer = new ArrayBuffer(voiceWavHeaderBytes + frames * 2);
  const view = new DataView(buffer);
  const tag = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index));
  };
  tag(0, "RIFF"); view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, "WAVEfmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, voiceSampleRate, true); view.setUint32(28, voiceSampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, frames * 2, true);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (const channel of channels) sum += channel[frame];
    const sample = Math.max(-1, Math.min(1, sum / channels.length));
    view.setInt16(voiceWavHeaderBytes + frame * 2, sample * (sample < 0 ? 0x8000 : 0x7fff), true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function transcribeRecording(path: string, audio: Blob, signal: AbortSignal) {
  const response = await fetch(`/api${path}`, {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "audio/wav" }, body: audio,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, data?.error?.message ?? "Could not transcribe this recording.");
  return VoiceTranscript.parse(data).text;
}
