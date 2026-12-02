"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export const REFRESH_EVENT = "verdict:refresh";

/** Ask every polling hook to refetch now (after a confirmed transaction). */
export function refreshAll() {
  window.dispatchEvent(new Event(REFRESH_EVENT));
}

/** Fetch now, then every `intervalMs` while the tab is visible. */
export function usePoll<T>(fn: (() => Promise<T>) | null, deps: unknown[], intervalMs = 10_000) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  const seq = useRef(0);
  const inFlight = useRef(false);

  useEffect(() => {
    fnRef.current = fn;
  });

  const refresh = useCallback(async (fromTimer = false) => {
    const f = fnRef.current;
    // A slow RPC must not let timer ticks pile up and discard every answer.
    if (fromTimer && inFlight.current) return;
    if (!f) {
      seq.current++;
      setData(undefined);
      setLoading(false);
      return;
    }
    const id = ++seq.current;
    inFlight.current = true;
    try {
      const v = await f();
      if (id === seq.current) {
        setData(v);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError(e);
    } finally {
      if (id === seq.current) {
        setLoading(false);
        inFlight.current = false;
      }
    }
  }, []);

  const firstRun = useRef(true);
  useEffect(() => {
    // Inputs changed (e.g. another wallet): drop the previous result so the UI
    // never shows one wallet's data under another.
    if (!firstRun.current) {
      seq.current++;
      setData(undefined);
      setError(null);
      setLoading(true);
    }
    firstRun.current = false;
    void refresh();
    const t = intervalMs
      ? setInterval(() => {
          if (document.visibilityState === "visible") void refresh(true);
        }, intervalMs)
      : undefined;
    const onRefresh = () => void refresh();
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => {
      clearInterval(t);
      window.removeEventListener(REFRESH_EVENT, onRefresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs, refresh]);

  return { data, error, loading, refresh };
}
