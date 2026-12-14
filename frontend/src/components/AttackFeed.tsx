import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { AttackEvent } from "../types";

interface AttackFeedProps {
  events: AttackEvent[];
  selectedEventId: string | null;
  onSelectEvent: (event: AttackEvent) => void;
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

export function AttackFeed({
  events,
  selectedEventId,
  onSelectEvent,
  loading,
}: AttackFeedProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="pointer-events-auto w-[min(23rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-white/10 bg-[#0a0f1a]/78 shadow-2xl shadow-black/70 backdrop-blur-md">
      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        className="flex w-full items-center justify-between px-3.5 py-2 text-left transition-colors hover:bg-white/[0.03]"
        aria-expanded={!collapsed}
      >
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400/90" />
          <span className="text-[11px] font-medium uppercase tracking-widest text-slate-300">
            Live Feed
          </span>
          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-400">
            {events.length}
          </span>
        </div>
        {collapsed ? (
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>

      {!collapsed && (
        <div className="orbital-scroll max-h-60 overflow-y-auto border-t border-white/[0.07]">
          {loading && events.length === 0 ? (
            <div className="px-3.5 py-5 text-center font-mono text-[11px] text-slate-500">
              Loading telemetry...
            </div>
          ) : events.length === 0 ? (
            <div className="px-3.5 py-5 text-center font-mono text-[11px] text-slate-500">
              No attacks in active filter
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.04]">
              {events.map((evt) => {
                const isCrowdSec = evt.source === "crowdsec";
                const isSelected = evt.id === selectedEventId;
                return (
                  <li key={evt.id}>
                    <button
                      type="button"
                      onClick={() => onSelectEvent(evt)}
                      className={`group flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] transition-colors ${
                        isSelected
                          ? "bg-white/10"
                          : "hover:bg-white/[0.05]"
                      }`}
                    >
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-500">
                        {formatTime(evt.epoch)}
                      </span>

                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                          isCrowdSec
                            ? "bg-[#00e5ff]/15 text-[#00e5ff] ring-1 ring-inset ring-[#00e5ff]/30"
                            : "bg-[#ff6d00]/15 text-[#ff8f33] ring-1 ring-inset ring-[#ff6d00]/30"
                        }`}
                      >
                        {isCrowdSec ? "CS" : "F2B"}
                      </span>

                      <span className="shrink-0 font-mono text-[11px] text-slate-200 group-hover:text-white">
                        {evt.ip}
                      </span>

                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {evt.country || "--"}
                      </span>

                      <span
                        className="min-w-0 flex-1 truncate text-right font-mono text-[10px] text-slate-400 group-hover:text-slate-300"
                        title={evt.scenario}
                      >
                        {evt.scenario}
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
