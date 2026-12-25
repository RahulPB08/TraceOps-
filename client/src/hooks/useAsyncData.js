import { useState, useEffect, useCallback, useRef } from "react";
import { extractErrorMessage } from "../api/http.js";

export function useAsyncData(fetcher, deps, { enabled = true, pollIntervalMs = 0 } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState(null);
  const requestIdRef = useRef(0);
  const fetcherRef = useRef(fetcher);

  fetcherRef.current = fetcher;

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!enabled) {
        setLoading(false);
        return;
      }

      const currentId = ++requestIdRef.current;
      if (!silent) {
        setLoading(true);
      }
      setError(null);

      try {
        const result = await fetcherRef.current();
        if (currentId === requestIdRef.current) {
          setData(result);
          setError(null);
        }
      } catch (err) {
        if (currentId === requestIdRef.current) {
          setError(extractErrorMessage(err));
        }
      } finally {
        if (currentId === requestIdRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, ...deps]
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!enabled || !pollIntervalMs || pollIntervalMs <= 0) {
      return undefined;
    }

    const id = window.setInterval(() => {
      void load({ silent: true });
    }, pollIntervalMs);

    return () => window.clearInterval(id);
  }, [enabled, pollIntervalMs, load]);

  return { data, loading, error, reload: load, setData };
}
