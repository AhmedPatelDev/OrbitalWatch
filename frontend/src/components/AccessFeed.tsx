import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { AccessIpGroup } from "../types";
import { getAccessStatusColors } from "../utils/arcColors";

interface AccessFeedProps {
  groups: AccessIpGroup[];
  totalHits: number;
  selectedIp: string | null;
  onSelectGroup: (group: AccessIpGroup) => void;
  loading: boolean;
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
  if (delta < 60) return `${delta}s`;
  const mins = Math.floor(delta / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h`;
}

export function AccessFeed({
  groups,
  totalHits,
  selectedIp,
  onSelectGroup,
  loading,
}: AccessFeedProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [nowSec, setNowSec] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Date.now() / 1000);
    }, 2000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="pointer-events-auto w-[min(31rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-white/10 bg-[#0a0f1a]/78 shadow-2xl shadow-black/70 backdrop-blur-md">
      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        className="flex w-full items-center justify-between px-3.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
        aria-expanded={!collapsed}
      >
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#00e676]" />
          <span className="text-[11px] font-medium uppercase tracking-widest text-slate-300">
            Live Access
          </span>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
            {groups.length} IPs
          </span>
          <span className="font-mono text-[10px] tabular-nums text-slate-500">
            · {totalHits.toLocaleString()} hits
          </span>
        </div>
        {collapsed ? (
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>

      {!collapsed && (
        <div className="orbital-scroll max-h-64 overflow-y-auto border-t border-white/[0.07]">
          {loading && groups.length === 0 ? (
            <div className="px-3.5 py-5 text-center font-mono text-[11px] text-slate-500">
              Waiting for Caddy access stream...
            </div>
          ) : groups.length === 0 ? (
            <div className="px-3.5 py-5 text-center font-mono text-[11px] text-slate-500">
              No HTTP access hits yet
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.04]">
              {groups.map((group) => {
                const isSelected = group.ip === selectedIp;
                const latest = group.latestEvent;
                const statusSpec = getAccessStatusColors(latest.status);
                const hostSummary =
                  group.hosts.length > 1
                    ? `${latest.host} +${group.hosts.length - 1}`
                    : latest.host;
                const age = formatRelativeAge(group.lastEpoch, nowSec);

                return (
                  <li key={group.ip}>
                    <button
                      type="button"
                      onClick={() => onSelectGroup(group)}
                      className={`group flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] transition-colors ${
                        isSelected
                          ? "bg-white/12 ring-1 ring-inset ring-cyan-400/30"
                          : "hover:bg-white/[0.05]"
                      }`}
                    >
                      <span
                        className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500"
                        title={`Last update: ${group.lastTimestamp}`}
                      >
                        {formatTime(group.lastEpoch)}{" "}
                        <span className="text-slate-600">({age})</span>
                      </span>

                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums ${statusSpec.badgeClass}`}
                      >
                        {latest.status}
                      </span>

                      <span className="shrink-0 font-mono text-[11px] text-slate-200 group-hover:text-white">
                        {group.ip}
                      </span>

                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        ({group.country || "--"})
                      </span>

                      <span
                        className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-slate-400 group-hover:text-slate-300"
                        title={group.hosts.join(", ")}
                      >
                        {hostSummary}
                      </span>

                      <span className="shrink-0 rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-slate-200">
                        {group.hitCount}×
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
