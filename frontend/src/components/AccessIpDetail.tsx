import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { AccessIpGroup } from "../types";
import { getAccessStatusColors } from "../utils/arcColors";

interface AccessIpDetailProps {
  group: AccessIpGroup;
  onClose: () => void;
}

function formatTime(epoch: number): string {
  const date = new Date(epoch * 1000);
  return date.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatRelativeAge(epoch: number, nowSec: number): string {
  const delta = Math.max(0, Math.floor(nowSec - epoch));
  if (delta < 60) return `${delta}s ago`;
  const mins = Math.floor(delta / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`;
  return `${seconds.toFixed(2)}s`;
}

export function AccessIpDetail({ group, onClose }: AccessIpDetailProps) {
  const [nowSec, setNowSec] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Date.now() / 1000);
    }, 2000);
    return () => window.clearInterval(timer);
  }, []);

  const locationLabel = [group.city, group.country].filter(Boolean).join(", ") || "Unknown";

  return (
    <section
      className="pointer-events-auto w-[min(36rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-white/15 bg-[#0a0f1a]/86 shadow-2xl shadow-black/75 backdrop-blur-md"
      aria-label={`Access details for ${group.ip}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-white">
              {group.ip}
            </span>
            <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {locationLabel}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-slate-500">
              {group.lat.toFixed(2)}, {group.lon.toFixed(2)}
            </span>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
            <span title={group.lastTimestamp}>
              Last update: <span className="text-slate-200">{formatTime(group.lastEpoch)}</span>{" "}
              <span className="text-slate-500">({formatRelativeAge(group.lastEpoch, nowSec)})</span>
            </span>
            <span className="text-slate-600">·</span>
            <span className="tabular-nums text-slate-300">
              {group.hitCount} {group.hitCount === 1 ? "request" : "requests"}
            </span>
            <span className="text-slate-600">·</span>
            <span className="inline-flex items-center gap-2 tabular-nums">
              <span className="text-[#00e676]">{group.okCount} ok</span>
              <span className="text-[#ffc145]">{group.warnCount} 4xx</span>
              <span className="text-[#ff4d6d]">{group.errorCount} 5xx</span>
            </span>
          </div>

          {group.hosts.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {group.hosts.map((host) => (
                <span
                  key={host}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300"
                >
                  {host}
                </span>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close IP details"
          aria-label="Close IP details"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-slate-400 transition-colors hover:border-white/20 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Scrollable list of all accesses from this IP */}
      <div className="orbital-scroll max-h-64 overflow-y-auto">
        <ul className="divide-y divide-white/[0.04]">
          {group.events.map((evt) => {
            const statusSpec = getAccessStatusColors(evt.status);
            const targetPath = `${evt.host}${evt.uri}`;
            return (
              <li
                key={evt.id}
                className="flex items-center gap-2 px-3.5 py-1.5 text-[11px] hover:bg-white/[0.03]"
              >
                <span
                  className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500"
                  title={evt.timestamp}
                >
                  {formatTime(evt.epoch)}
                </span>

                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums ${statusSpec.badgeClass}`}
                >
                  {evt.status}
                </span>

                <span className="shrink-0 font-mono text-[10px] font-semibold text-slate-300">
                  {evt.method}
                </span>

                <span
                  className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-200"
                  title={targetPath}
                >
                  {targetPath}
                </span>

                <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                  {formatDuration(evt.duration)}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
