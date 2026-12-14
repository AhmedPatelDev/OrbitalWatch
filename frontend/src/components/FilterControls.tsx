import { Crosshair } from "lucide-react";
import type { SourceFilterState, TimeWindow } from "../types";

interface FilterControlsProps {
  timeWindow: TimeWindow;
  onWindowChange: (window: TimeWindow) => void;
  sources: SourceFilterState;
  onToggleSource: (source: keyof SourceFilterState) => void;
  onRecenterHome: () => void;
}

const WINDOWS: { value: TimeWindow; label: string }[] = [
  { value: "1h", label: "1H" },
  { value: "24h", label: "24H" },
  { value: "7d", label: "7D" },
];

export function FilterControls({
  timeWindow,
  onWindowChange,
  sources,
  onToggleSource,
  onRecenterHome,
}: FilterControlsProps) {
  return (
    <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
      {/* Time-window selector */}
      <div
        className="inline-flex items-center rounded-full border border-white/10 bg-[#0a0f1a]/75 p-0.5 shadow-2xl shadow-black/60 backdrop-blur-md"
        role="group"
        aria-label="Time window"
      >
        {WINDOWS.map((item) => {
          const active = timeWindow === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => onWindowChange(item.value)}
              className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-medium tracking-wider transition-colors ${
                active
                  ? "bg-white/15 text-white shadow-inner"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Source toggles */}
      <div
        className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#0a0f1a]/75 p-0.5 shadow-2xl shadow-black/60 backdrop-blur-md"
        role="group"
        aria-label="Attack sources"
      >
        <button
          type="button"
          onClick={() => onToggleSource("crowdsec")}
          aria-pressed={sources.crowdsec}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-all ${
            sources.crowdsec
              ? "bg-[#00e5ff]/15 text-[#00e5ff] ring-1 ring-inset ring-[#00e5ff]/40"
              : "text-slate-500 hover:text-slate-300"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full transition-opacity ${
              sources.crowdsec ? "bg-[#00e5ff] shadow-[0_0_6px_#00e5ff]" : "bg-slate-600"
            }`}
          />
          <span>CrowdSec</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleSource("fail2ban")}
          aria-pressed={sources.fail2ban}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-all ${
            sources.fail2ban
              ? "bg-[#ff6d00]/15 text-[#ff8f33] ring-1 ring-inset ring-[#ff6d00]/40"
              : "text-slate-500 hover:text-slate-300"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full transition-opacity ${
              sources.fail2ban ? "bg-[#ff6d00] shadow-[0_0_6px_#ff6d00]" : "bg-slate-600"
            }`}
          />
          <span>Fail2ban</span>
        </button>
      </div>

      {/* Recenter home button */}
      <button
        type="button"
        onClick={onRecenterHome}
        title="Center globe on Home"
        aria-label="Center globe on Home"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1a]/75 text-slate-300 shadow-2xl shadow-black/60 backdrop-blur-md transition-colors hover:border-cyan-400/40 hover:text-cyan-300"
      >
        <Crosshair className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
