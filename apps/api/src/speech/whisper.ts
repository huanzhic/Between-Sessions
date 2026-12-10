import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VoiceTranscript, voiceSampleRate, voiceWavHeaderBytes, voiceWavLimit } from "@between-sessions/contracts";

export type TranscribeVoice = (audio: Buffer, signal: AbortSignal) => Promise<string>;

export class VoiceError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export function voiceWav(input: unknown): input is Buffer {
  if (!Buffer.isBuffer(input) || input.length <= voiceWavHeaderBytes || input.length > voiceWavLimit || input.length % 2) return false;
  return input.toString("ascii", 0, 4) === "RIFF" && input.readUInt32LE(4) === input.length - 8
    && input.toString("ascii", 8, 16) === "WAVEfmt " && input.readUInt32LE(16) === 16
    && input.readUInt16LE(20) === 1 && input.readUInt16LE(22) === 1 && input.readUInt32LE(24) === voiceSampleRate
    && input.readUInt32LE(28) === voiceSampleRate * 2 && input.readUInt16LE(32) === 2 && input.readUInt16LE(34) === 16
    && input.toString("ascii", 36, 40) === "data" && input.readUInt32LE(40) === input.length - voiceWavHeaderBytes;
}

export function createWhisperTranscriber(localDirectory: string, env: NodeJS.ProcessEnv): TranscribeVoice | undefined {
  const bin = env.WHISPER_BIN?.trim() || join(localDirectory, process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli");
  const model = env.WHISPER_MODEL?.trim() || join(localDirectory, "ggml-base.bin");
  if (!existsSync(bin) || !existsSync(model)) return undefined;
  let processing = false;
  return async (audio, signal) => {
    if (!audio.subarray(voiceWavHeaderBytes).some((byte) => byte !== 0)) {
      throw new VoiceError(422, "no-speech", "No speech was detected. Try recording again.");
    }
    if (processing) throw new VoiceError(429, "voice-busy", "Voice transcription is busy. Try again in a moment.");
    processing = true;
    try {
      const directory = await mkdtemp(join(tmpdir(), "between-sessions-voice-"));
      const output = join(directory, "transcript");
      let text: string;
      try {
        // The Windows CLI sends its stdout file mode to CON. Use a temporary text output while keeping audio in stdin.
        await new Promise<void>((resolve, reject) => {
          let failure: Error | null = null;
          const child = execFile(bin, ["-m", model, "-f", "-", "-l", "auto", "-ng", "-np", "-nt", "-otxt", "-of", output], {
            signal, timeout: 75_000, maxBuffer: 256 * 1024, windowsHide: true,
          }, (error) => { failure = error; });
          // An abort can call the callback before the process has finished writing its temporary output.
          child.once("close", () => failure ? reject(failure) : resolve());
          child.stdin?.on("error", () => {}).end(audio);
        });
        text = (await readFile(`${output}.txt`, "utf8")).trim();
      } catch {
        throw new VoiceError(503, "voice-unavailable", "Could not transcribe this clip. Try again or type your note.");
      } finally {
        await rm(`${output}.txt`, { force: true });
        await rmdir(directory);
      }
      const transcript = VoiceTranscript.safeParse({ text });
      if (!transcript.success || /^\[(?:blank_audio|silence)\]$/i.test(text)) {
        throw new VoiceError(422, "no-speech", "No speech was detected. Try recording again.");
      }
      return transcript.data.text;
    } finally { processing = false; }
  };
}
