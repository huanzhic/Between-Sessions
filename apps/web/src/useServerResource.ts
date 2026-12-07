import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, RequestError } from "./connection-api";

export function useServerResource<T>(read: () => Promise<T>, onRejected: () => void, interval = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const alive = useRef(true);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++sequence.current;
    try { const next = await read(); if (alive.current && ticket === sequence.current) { setData(next); setError(""); } }
    catch (failure) {
      if (!alive.current || ticket !== sequence.current) return;
      setError(errorMessage(failure));
      if (failure instanceof RequestError && [401, 403].includes(failure.status)) { setData(undefined); onRejected(); }
    }
  }, [read, onRejected]);
  useEffect(() => {
    alive.current = true; void refresh();
    const check = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", check);
    const timer = interval ? window.setInterval(check, interval) : undefined;
    return () => { alive.current = false; sequence.current++; window.removeEventListener("focus", check); if (timer) clearInterval(timer); };
  }, [refresh, interval]);
  return { data, error, refresh };
}
