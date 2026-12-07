import { useEffect, useId, useRef, useState } from "react";
import { voiceDurationSeconds, VoiceTranscript } from "@between-sessions/contracts";
import { RequestError } from "../connection-api";
import { recordingWav, transcribeRecording } from "../voice-recording";
import { WorkspaceDialog } from "./WorkspaceDialog";

function releaseMicrophone(stream?: MediaStream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export function VoiceNoteDialog({ endpoint, remaining, onInsert, onClose }: {
  endpoint: string; remaining: number; onInsert: (text: string) => void; onClose: () => void;
}) {
  const [phase, setPhase] = useState<"ready" | "permission" | "recording" | "transcribing" | "preview">("ready");
  const [seconds, setSeconds] = useState(0);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const transcriptId = useId();
  const operation = useRef<AbortController | undefined>(undefined);
  const media = useRef<MediaRecorder | undefined>(undefined);

  useEffect(() => () => {
    operation.current?.abort();
    if (media.current?.state === "recording") media.current.stop();
    releaseMicrophone(media.current?.stream);
  }, []);

  async function start() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined" || typeof OfflineAudioContext === "undefined") {
      setError("Microphone recording needs a supported browser and HTTPS or localhost. You can still type your note.");
      return;
    }
    const current = new AbortController();
    operation.current = current;
    setPhase("permission");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current.signal.aborted) { releaseMicrophone(stream); return; }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"]
        .find((format) => MediaRecorder.isTypeSupported(format));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      media.current = recorder;
      let clock: number | undefined;
      let limit: number | undefined;
      const clean = () => {
        window.clearInterval(clock);
        window.clearTimeout(limit);
        releaseMicrophone(stream);
      };
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onerror = () => {
        clean();
        if (current.signal.aborted) return;
        current.abort();
        setError("The recording stopped unexpectedly. Try again or type your note.");
        setPhase("ready");
      };
      recorder.onstop = async () => {
        clean();
        if (current.signal.aborted) return;
        setPhase("transcribing");
        try {
          const recording = new Blob(chunks, { type: recorder.mimeType });
          const audio = await recordingWav(recording);
          if (current.signal.aborted) return;
          const transcript = await transcribeRecording(endpoint, audio, current.signal);
          if (current.signal.aborted) return;
          setText(transcript);
          setPhase("preview");
        } catch (failure) {
          if (current.signal.aborted) return;
          setError(failure instanceof RequestError ? failure.message : "Could not read the recording. Try again or type your note.");
          setPhase("ready");
        }
      };
      recorder.start();
      const startedAt = performance.now();
      setSeconds(0);
      setPhase("recording");
      clock = window.setInterval(() => setSeconds(Math.min(voiceDurationSeconds, Math.floor((performance.now() - startedAt) / 1000))), 250);
      limit = window.setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, voiceDurationSeconds * 1000);
    } catch (failure) {
      releaseMicrophone(stream);
      if (current.signal.aborted) return;
      setError(failure instanceof DOMException && failure.name === "NotAllowedError"
        ? "Allow microphone access in your browser or type your note."
        : "Could not start the microphone. Check your connection or type your note.");
      setPhase("ready");
    }
  }

  const canInsert = VoiceTranscript.safeParse({ text }).success && text.trim().length <= remaining;
  return <WorkspaceDialog className="voice-note-dialog" title="Record a note" onClose={onClose}>
    {phase === "ready" && <>
      <p>Record up to {voiceDurationSeconds} seconds, then check the text before adding it to your notes.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" onClick={() => void start()}>Start recording</button>
    </>}
    {phase === "permission" && <p role="status">Waiting for microphone permission…</p>}
    {phase === "recording" && <>
      <div className="voice-recording-status">
        <span className="voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
        <div><strong>Recording</strong> <time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time></div>
      </div>
      <button type="button" onClick={() => { if (media.current?.state === "recording") media.current.stop(); }}>Stop recording</button>
    </>}
    {phase === "transcribing" && <p role="status">Transcribing your recording…</p>}
    {phase === "preview" && <>
      <div><label htmlFor={transcriptId}>Transcript</label>
        <textarea id={transcriptId} rows={4} value={text} onChange={(event) => setText(event.target.value)} />
      </div>
      {text.trim().length > remaining && <p className="error" role="status">Shorten the transcript to fit in your notes.</p>}
      <div className="actions">
        <button type="button" className="secondary" onClick={() => { setText(""); setPhase("ready"); }}>Record again</button>
        <button type="button" disabled={!canInsert} onClick={() => onInsert(text.trim())}>Insert into notes</button>
      </div>
    </>}
  </WorkspaceDialog>;
}
