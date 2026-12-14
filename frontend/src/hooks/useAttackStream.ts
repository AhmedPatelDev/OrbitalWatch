import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AttackEvent,
  ConnectionStatus,
  EventCounts,
  EventsResponse,
  HomeLocation,
  SourceFilterState,
  TimeWindow,
} from "../types";

const WINDOW_SECONDS: Record<TimeWindow, number> = {
  "1h": 3600,
  "24h": 86400,
  "7d": 604800,
};

const MAX_CLIENT_EVENTS = 2500;
const FEED_LIMIT = 25;

const DEFAULT_HOME: HomeLocation = {
  lat: 53.75,
  lon: -2.48,
  label: "Home",
};

export interface LatestArrival {
  seq: number;
  event: AttackEvent;
}

export function useAttackStream() {
  const [timeWindow, setTimeWindow] = useState<TimeWindow>("24h");
  const [sources, setSources] = useState<SourceFilterState>({
    crowdsec: true,
    fail2ban: true,
  });
  const [events, setEvents] = useState<AttackEvent[]>([]);
  const [home, setHome] = useState<HomeLocation>(DEFAULT_HOME);
  const [maxArcs, setMaxArcs] = useState<number>(100);
  const [demoMode, setDemoMode] = useState<boolean>(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("connecting");
  const [loading, setLoading] = useState<boolean>(true);
  const [latestArrival, setLatestArrival] = useState<LatestArrival | null>(null);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const windowRef = useRef<TimeWindow>(timeWindow);
  windowRef.current = timeWindow;

  const arrivalSeqRef = useRef(0);

  // Fetch snapshot whenever the time window changes
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    fetch(`/api/events?window=${timeWindow}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as EventsResponse;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        const capped = data.events.slice(0, MAX_CLIENT_EVENTS);
        seenIdsRef.current = new Set(capped.map((e) => e.id));
        setEvents(capped);
        setHome(data.home);
        setMaxArcs(data.max_arcs);
        setDemoMode(data.demo_mode);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setLoading(false);
      });

    return () => controller.abort();
  }, [timeWindow]);

  // Subscribe to real-time SSE stream
  useEffect(() => {
    let closed = false;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      setConnectionStatus((prev) => (prev === "connected" ? "reconnecting" : "connecting"));

      source = new EventSource("/api/stream");

      source.addEventListener("connected", (evt) => {
        if (closed) return;
        setConnectionStatus("connected");
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as { demo_mode?: boolean };
          if (typeof payload.demo_mode === "boolean") {
            setDemoMode(payload.demo_mode);
          }
        } catch {
          // ignore malformed metadata
        }
      });

      source.addEventListener("attack", (evt) => {
        if (closed) return;
        try {
          const incoming = JSON.parse((evt as MessageEvent).data) as AttackEvent;
          if (seenIdsRef.current.has(incoming.id)) return;
          seenIdsRef.current.add(incoming.id);

          const cutoff = Date.now() / 1000 - WINDOW_SECONDS[windowRef.current];

          setEvents((prev) => {
            const next = [incoming, ...prev]
              .filter((item) => item.epoch >= cutoff)
              .slice(0, MAX_CLIENT_EVENTS);
            seenIdsRef.current = new Set(next.map((item) => item.id));
            return next;
          });

          arrivalSeqRef.current += 1;
          setLatestArrival({
            seq: arrivalSeqRef.current,
            event: incoming,
          });
        } catch {
          // ignore malformed event payload
        }
      });

      source.onopen = () => {
        if (!closed) setConnectionStatus("connected");
      };

      source.onerror = () => {
        if (closed) return;
        setConnectionStatus("reconnecting");
        if (source) {
          source.close();
          source = null;
        }
        if (reconnectTimer === null) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 3000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (source) {
        source.close();
      }
    };
  }, []);

  const toggleSource = useCallback((key: keyof SourceFilterState) => {
    setSources((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  const counts = useMemo<EventCounts>(() => {
    let crowdsec = 0;
    let fail2ban = 0;
    for (const evt of events) {
      if (evt.source === "crowdsec") crowdsec += 1;
      else if (evt.source === "fail2ban") fail2ban += 1;
    }
    return {
      total: events.length,
      crowdsec,
      fail2ban,
    };
  }, [events]);

  const filteredEvents = useMemo(
    () => events.filter((evt) => sources[evt.source]),
    [events, sources]
  );

  const activeArcs = useMemo(
    () => filteredEvents.slice(0, maxArcs),
    [filteredEvents, maxArcs]
  );

  const feedEvents = useMemo(
    () => filteredEvents.slice(0, FEED_LIMIT),
    [filteredEvents]
  );

  return {
    timeWindow,
    setTimeWindow,
    sources,
    toggleSource,
    home,
    maxArcs,
    demoMode,
    connectionStatus,
    loading,
    counts,
    activeArcs,
    feedEvents,
    latestArrival,
  };
}
