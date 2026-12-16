export type AttackSource = "crowdsec" | "fail2ban";

export type TimeWindow = "1h" | "24h" | "7d";

export type ViewMode = "3d" | "2d";

export type AppMode = "threats" | "access";

export type ConnectionStatus = "connecting" | "connected" | "reconnecting";

export interface AttackEvent {
  id: string;
  source: AttackSource;
  timestamp: string;
  epoch: number;
  ip: string;
  country: string | null;
  city: string | null;
  lat: number;
  lon: number;
  scenario: string;
  bantime: number | null;
}

export interface AccessEvent {
  id: string;
  timestamp: string;
  epoch: number;
  ip: string;
  country: string | null;
  city: string | null;
  lat: number;
  lon: number;
  host: string;
  method: string;
  uri: string;
  status: number;
  duration: number;
}

export interface AccessIpGroup {
  ip: string;
  country: string | null;
  city: string | null;
  lat: number;
  lon: number;
  lastEpoch: number;
  lastTimestamp: string;
  latestEvent: AccessEvent;
  hitCount: number;
  okCount: number;
  warnCount: number;
  errorCount: number;
  hosts: string[];
  events: AccessEvent[];
}

export interface HomeLocation {
  lat: number;
  lon: number;
  label: string;
}

export interface EventCounts {
  total: number;
  crowdsec: number;
  fail2ban: number;
}

export interface AccessCounts {
  total: number;
  ok: number;
  warn: number;
  error: number;
}

export interface EventsResponse {
  window: TimeWindow;
  home: HomeLocation;
  max_arcs: number;
  demo_mode: boolean;
  counts: EventCounts;
  events: AttackEvent[];
}

export interface AccessRecentResponse {
  enabled: boolean;
  home: HomeLocation;
  max_arcs: number;
  demo_mode: boolean;
  hosts: string[];
  events: AccessEvent[];
}

export interface ConfigResponse {
  home: HomeLocation;
  max_arcs: number;
  demo_mode: boolean;
  access_enabled: boolean;
  sources: Record<string, boolean>;
}

export interface SourceFilterState {
  crowdsec: boolean;
  fail2ban: boolean;
}

export interface FocusTarget {
  lat: number;
  lng: number;
  altitude?: number;
  nonce: number;
}

export interface VisualArc {
  id: string;
  lat: number;
  lon: number;
  ip: string;
  country: string | null;
  city: string | null;
  color: string;
  tailColor: string;
  badgeLabel: string;
  detail: string;
  timestamp: string;
}

export interface ArrivalPulse {
  seq: number;
  color: string;
}
