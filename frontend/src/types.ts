export type AttackSource = "crowdsec" | "fail2ban";

export type TimeWindow = "1h" | "24h" | "7d";

export type ViewMode = "3d" | "2d";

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

export interface EventsResponse {
  window: TimeWindow;
  home: HomeLocation;
  max_arcs: number;
  demo_mode: boolean;
  counts: EventCounts;
  events: AttackEvent[];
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
