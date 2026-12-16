import type { AccessEvent, AccessIpGroup, AttackEvent, VisualArc } from "../types";

export interface StatusColorSpec {
  color: string;
  tailColor: string;
  badgeClass: string;
}

export function getAccessStatusColors(status: number): StatusColorSpec {
  if (status >= 500) {
    return {
      color: "#ff1744",
      tailColor: "rgba(255, 23, 68, 0.16)",
      badgeClass: "bg-[#ff1744]/15 text-[#ff4d6d] ring-1 ring-inset ring-[#ff1744]/35",
    };
  }
  if (status >= 400) {
    return {
      color: "#ffab00",
      tailColor: "rgba(255, 171, 0, 0.16)",
      badgeClass: "bg-[#ffab00]/15 text-[#ffc145] ring-1 ring-inset ring-[#ffab00]/35",
    };
  }
  return {
    color: "#00e676",
    tailColor: "rgba(0, 230, 118, 0.16)",
    badgeClass: "bg-[#00e676]/15 text-[#00e676] ring-1 ring-inset ring-[#00e676]/35",
  };
}

export function attackToVisualArc(evt: AttackEvent): VisualArc {
  const isCrowdSec = evt.source === "crowdsec";
  return {
    id: evt.id,
    lat: evt.lat,
    lon: evt.lon,
    ip: evt.ip,
    country: evt.country,
    city: evt.city,
    color: isCrowdSec ? "#00e5ff" : "#ff6d00",
    tailColor: isCrowdSec ? "rgba(0, 229, 255, 0.14)" : "rgba(255, 109, 0, 0.14)",
    badgeLabel: isCrowdSec ? "CROWDSEC" : "FAIL2BAN",
    detail: evt.scenario,
    timestamp: evt.timestamp,
  };
}

export function accessToVisualArc(evt: AccessEvent): VisualArc {
  const spec = getAccessStatusColors(evt.status);
  return {
    id: evt.id,
    lat: evt.lat,
    lon: evt.lon,
    ip: evt.ip,
    country: evt.country,
    city: evt.city,
    color: spec.color,
    tailColor: spec.tailColor,
    badgeLabel: `${evt.status} ${evt.method}`,
    detail: `${evt.host}${evt.uri}`,
    timestamp: evt.timestamp,
  };
}

export function accessGroupToVisualArc(group: AccessIpGroup): VisualArc {
  const latest = group.latestEvent;
  const spec = getAccessStatusColors(latest.status);
  return {
    id: group.ip,
    lat: group.lat,
    lon: group.lon,
    ip: group.ip,
    country: group.country,
    city: group.city,
    color: spec.color,
    tailColor: spec.tailColor,
    badgeLabel:
      group.hitCount > 1
        ? `${latest.status} ${latest.method} · ${group.hitCount}×`
        : `${latest.status} ${latest.method}`,
    detail: `${latest.host}${latest.uri}`,
    timestamp: group.lastTimestamp,
  };
}
