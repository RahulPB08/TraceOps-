import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback
} from "react";
import { useAuth } from "./AuthContext.jsx";
import { useToast } from "./ToastContext.jsx";
import { createSseClient } from "../realtime/sseClient.js";

const RealtimeMonitoringContext = createContext(null);
const MAX_SEEN_IDS = 500;

export function RealtimeMonitoringProvider({ projectId, children }) {
  const { token, isAuthenticated } = useAuth();
  const { notify } = useToast();

  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [lastEventAt, setLastEventAt] = useState(null);
  const [liveRequests, setLiveRequests] = useState([]);

  const clientRef = useRef(null);
  const subscribersRef = useRef(new Set());
  const seenIdsRef = useRef(new Set());
  const seenQueueRef = useRef([]);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const rememberEventId = useCallback((id) => {
    if (!id) return true;
    if (seenIdsRef.current.has(id)) return false;
    seenIdsRef.current.add(id);
    seenQueueRef.current.push(id);
    if (seenQueueRef.current.length > MAX_SEEN_IDS) {
      const oldest = seenQueueRef.current.shift();
      seenIdsRef.current.delete(oldest);
    }
    return true;
  }, []);

  useEffect(() => {
    seenIdsRef.current.clear();
    seenQueueRef.current = [];
    setLiveRequests([]);
    setLastEventAt(null);

    if (!projectId || !isAuthenticated || !token) {
      setConnectionStatus("disconnected");
      return undefined;
    }

    const baseUrl = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(/\/+$/, "");
    const streamUrl = `${baseUrl}/projects/${encodeURIComponent(projectId)}/events/stream`;

    const client = createSseClient({
      url: streamUrl,
      getToken: () => tokenRef.current,
      onStatusChange: (status) => {
        setConnectionStatus(status);
      },
      onEvent: ({ id, event, data }) => {
        if (!rememberEventId(id)) return;
        const occurredAt = data?.occurredAt || new Date().toISOString();
        setLastEventAt(occurredAt);

        if (event === "telemetry.batch_ingested" && Array.isArray(data?.data?.summaries)) {
          setLiveRequests((prev) => {
            const incoming = data.data.summaries;
            const seenReq = new Set(prev.map((r) => r.requestId));
            const uniqueNew = incoming.filter((r) => r.requestId && !seenReq.has(r.requestId));
            if (uniqueNew.length === 0) return prev;
            return [...uniqueNew, ...prev].slice(0, 100);
          });
        }

        if (event === "incident.created" && data?.data?.title) {
          notify(`Incident detected: ${data.data.title}`, "error");
        }

        for (const listener of subscribersRef.current) {
          try {
            listener({ id, type: event, envelope: data });
          } catch {
            // Isolate individual widget subscribers.
          }
        }
      }
    });

    clientRef.current = client;
    client.start();

    const onOnline = () => client.reconnect();
    const onOffline = () => setConnectionStatus("disconnected");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      client.stop();
      clientRef.current = null;
    };
  }, [projectId, isAuthenticated, token, rememberEventId, notify]);

  const subscribe = useCallback((listener) => {
    subscribersRef.current.add(listener);
    return () => {
      subscribersRef.current.delete(listener);
    };
  }, []);

  const pause = useCallback(() => clientRef.current?.pause(), []);
  const resume = useCallback(() => clientRef.current?.resume(), []);
  const reconnect = useCallback(() => clientRef.current?.reconnect(), []);
  const clearLiveRequests = useCallback(() => setLiveRequests([]), []);

  const value = useMemo(
    () => ({
      connectionStatus,
      isLive: connectionStatus === "connected",
      lastEventAt,
      liveRequests,
      clearLiveRequests,
      subscribe,
      pause,
      resume,
      reconnect
    }),
    [
      connectionStatus,
      lastEventAt,
      liveRequests,
      clearLiveRequests,
      subscribe,
      pause,
      resume,
      reconnect
    ]
  );

  return (
    <RealtimeMonitoringContext.Provider value={value}>
      {children}
    </RealtimeMonitoringContext.Provider>
  );
}

export function useRealtimeMonitoring() {
  return useContext(RealtimeMonitoringContext);
}
