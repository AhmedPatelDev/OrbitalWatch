import { useEffect, useState, type UIEvent } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { AccessIpGroup } from "../types";
import { getAccessStatusColors } from "../utils/arcColors";

const INITIAL_VISIBLE_IPS = 100;
const LOAD_MORE_STEP = 100;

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

export function AccessFeed({
  groups,
  totalHits,
  selectedIp,
  onSelectGroup,
  loading,
}: AccessFeedProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_IPS);

  useEffect(() => {
    if (groups.length <= INITIAL_VISIBLE_IPS) {
      setVisibleCount(INITIAL_VISIBLE_IPS);
    }
  }, [groups.length]);

  const visibleGroups = groups.slice(0, visibleCount);
  const hasMore = groups.length > visibleCount;

  const handleScroll = (e: UIEvent<HTMLDivElement>) => {
    if (!hasMore) return;
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 36) {
      setVisibleCount((prev) => Math.min(groups.length, prev + LOAD_MORE_STEP));
    }
  };

  return (
    <div className="pointer-events-auto w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-white/10 bg-[#0a0f1a]/78 shadow-2xl shadow-black/70 backdrop-blur-md">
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
          <span
            className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300"
            title={`${totalHits.toLocaleString()} total requests`}
          >
            {groups.length} IPs
          </span>
        </div>
        {collapsed ? (
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>

      {!collapsed && (
        <div
          onScroll={handleScroll}
          className="orbital-scroll max-h-72 overflow-y-auto border-t border-white/[0.07]"
        >
          {loading && groups.length === 0 ? (
            <div className="px-3.5 py-5 text-center font-mono text-[11px] text-slate-500">
              Waiting for Caddy access stream...
            </div>
          ) : groups.length === 0 ? (
            <div className="px-3.5 py-5 text-center font-mono text-[11px] text-slate-500">
              No HTTP access hits yet
            </div>
          ) : (
            <>
              <ul className="divide-y divide-white/[0.04]">
                {visibleGroups.map((group) => {
                  const isSelected = group.ip === selectedIp;
                  const statusSpec = getAccessStatusColors(group.latestEvent.status);

                  return (
                    <li key={group.ip}>
                      <button
                        type="button"
                        onClick={() => onSelectGroup(group)}
                        className={`group flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[11px] transition-colors ${
                          isSelected
                            ? "bg-white/12 ring-1 ring-inset ring-cyan-400/30"
                            : "hover:bg-white/[0.05]"
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: statusSpec.color }}
                          title={`Latest HTTP ${group.latestEvent.status}`}
                        />

                        <span
                          className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500"
                          title={`Last update: ${group.lastTimestamp}`}
                        >
                          {formatTime(group.lastEpoch)}
                        </span>

                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-200 group-hover:text-white">
                          {group.ip}
                        </span>

                        <span className="shrink-0 font-mono text-[10px] text-slate-500">
                          {group.country || "--"}
                        </span>

                        <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                          {group.hitCount}×
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {hasMore && (
                <div className="border-t border-white/[0.05] px-3 py-1.5 text-center font-mono text-[10px] text-slate-500">
                  Showing {visibleGroups.length} of {groups.length} IPs — scroll for more
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
