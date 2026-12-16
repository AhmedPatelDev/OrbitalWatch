import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AccessCounts,
  AccessEvent,
  AccessIpGroup,
  AccessRecentResponse,
  ArrivalPulse,
  ConnectionStatus,
} from "../types";
import { getAccessStatusColors } from "../utils/arcColors";

const MAX_CLIENT_ACCESS_EVENTS = 5000;

export function useAccessStream(active: boolean) {
  const [enabled, setEnabled] = useState<boolean>(false);
  const [events, setEvents] = useState<AccessEvent[]>([]);
  const [maxArcs, setMaxArcs] = useState<number>(100);
  const [selectedHost, setSelectedHost] = useState<string>("all");
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("connecting");
  const [loading, setLoading] = useState<boolean>(true);
  const [latestArrival, setLatestArrival] = useState<ArrivalPulse | null>(null);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const arrivalSeqRef = useRef(0);
  const selectedHostRef = useRef(selectedHost);
  selectedHostRef.current = selectedHost;

  // Initial fetch to discover whether CADDY_LOG_PATH / DEMO_MODE is active and seed recent hits
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    fetch("/api/access/recent?limit=2000", { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as AccessRecentResponse;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setEnabled(Boolean(data.enabled));
        setMaxArcs(data.max_arcs);
        const capped = data.events.slice(0, MAX_CLIENT_ACCESS_EVENTS);
        seenIdsRef.current = new Set(capped.map((e) => e.id));
        setEvents(capped);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setEnabled(false);
        setLoading(false);
      });

    return () => controller.abort();
  }, []);

  // Subscribe to dedicated /api/access/stream only when Live Access mode is enabled & active
  useEffect(() => {
    if (!enabled || !active) {
      return;
    }

    let closed = false;
    let source: EventSource | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      setConnectionStatus((prev) => (prev === "connected" ? "reconnecting" : "connecting"));

      source = new EventSource("/api/access/stream");

      source.addEventListener("connected", () => {
        if (!closed) setConnectionStatus("connected");
      });

      source.addEventListener("access", (evt) => {
        if (closed) return;
        try {
          const incoming = JSON.parse((evt as MessageEvent).data) as AccessEvent;
          if (seenIdsRef.current.has(incoming.id)) return;
          seenIdsRef.current.add(incoming.id);

          setEvents((prev) => {
            const next = [incoming, ...prev].slice(0, MAX_CLIENT_ACCESS_EVENTS);
            seenIdsRef.current = new Set(next.map((item) => item.id));
            return next;
          });

          if (
            selectedHostRef.current === "all" ||
            incoming.host === selectedHostRef.current
          ) {
            arrivalSeqRef.current += 1;
            setLatestArrival({
              seq: arrivalSeqRef.current,
              color: getAccessStatusColors(incoming.status).color,
            });
          }
        } catch {
          // ignore malformed access payload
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
  }, [enabled, active]);

  const hosts = useMemo(() => {
    const set = new Set<string>();
    for (const evt of events) {
      if (evt.host) set.add(evt.host);
    }
    return Array.from(set).sort();
  }, [events]);

  // Reset host filter if that host ages out of the ring buffer
  useEffect(() => {
    if (selectedHost !== "all" && !hosts.includes(selectedHost)) {
      setSelectedHost("all");
    }
  }, [hosts, selectedHost]);

  const filteredEvents = useMemo(() => {
    if (selectedHost === "all") return events;
    return events.filter((evt) => evt.host === selectedHost);
  }, [events, selectedHost]);

  const counts = useMemo<AccessCounts>(() => {
    let ok = 0;
    let warn = 0;
    let error = 0;
    for (const evt of filteredEvents) {
      if (evt.status >= 500) error += 1;
      else if (evt.status >= 400) warn += 1;
      else ok += 1;
    }
    return {
      total: filteredEvents.length,
      ok,
      warn,
      error,
    };
  }, [filteredEvents]);

  const ipGroups = useMemo<AccessIpGroup[]>(() => {
    const byIp = new Map<
      string,
      {
        events: AccessEvent[];
        hostsSet: Set<string>;
        okCount: number;
        warnCount: number;
        errorCount: number;
      }
    >();

    for (const evt of filteredEvents) {
      let bucket = byIp.get(evt.ip);
      if (!bucket) {
        bucket = {
          events: [],
          hostsSet: new Set<string>(),
          okCount: 0,
          warnCount: 0,
          errorCount: 0,
        };
        byIp.set(evt.ip, bucket);
      }
      bucket.events.push(evt);
      if (evt.host) bucket.hostsSet.add(evt.host);
      if (evt.status >= 500) bucket.errorCount += 1;
      else if (evt.status >= 400) bucket.warnCount += 1;
      else bucket.okCount += 1;
    }

    const groups: AccessIpGroup[] = [];
    for (const [ip, bucket] of byIp.entries()) {
      bucket.events.sort((a, b) => b.epoch - a.epoch);
      const latest = bucket.events[0];
      groups.push({
        ip,
        country: latest.country,
        city: latest.city,
        lat: latest.lat,
        lon: latest.lon,
        lastEpoch: latest.epoch,
        lastTimestamp: latest.timestamp,
        latestEvent: latest,
        hitCount: bucket.events.length,
        okCount: bucket.okCount,
        warnCount: bucket.warnCount,
        errorCount: bucket.errorCount,
        hosts: Array.from(bucket.hostsSet).sort(),
        events: bucket.events,
      });
    }

    groups.sort((a, b) => b.lastEpoch - a.lastEpoch);
    return groups;
  }, [filteredEvents]);

  const activeIpGroups = useMemo(
    () => ipGroups.slice(0, maxArcs),
    [ipGroups, maxArcs]
  );

  return {
    enabled,
    hosts,
    selectedHost,
    setSelectedHost,
    connectionStatus,
    loading,
    counts,
    ipGroups,
    activeIpGroups,
    latestArrival,
  };
}
