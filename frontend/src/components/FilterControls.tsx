import { Crosshair, Globe, Globe2, Map as MapIcon, Sparkles } from "lucide-react";
import type { AppMode, SourceFilterState, TimeWindow, ViewMode } from "../types";

interface FilterControlsProps {
  mode: AppMode;
  timeWindow: TimeWindow;
  onWindowChange: (window: TimeWindow) => void;
  sources: SourceFilterState;
  onToggleSource: (source: keyof SourceFilterState) => void;
  hosts: string[];
  selectedHost: string;
  onSelectHost: (host: string) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  animationsEnabled: boolean;
  onToggleAnimations: () => void;
  onRecenterHome: () => void;
}

const WINDOWS: { value: TimeWindow; label: string }[] = [
  { value: "1h", label: "1H" },
  { value: "24h", label: "24H" },
  { value: "7d", label: "7D" },
];

export function FilterControls({
  mode,
  timeWindow,
  onWindowChange,
  sources,
  onToggleSource,
  hosts,
  selectedHost,
  onSelectHost,
  viewMode,
  onViewModeChange,
  animationsEnabled,
  onToggleAnimations,
  onRecenterHome,
}: FilterControlsProps) {
  return (
    <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
      {mode === "threats" ? (
        <>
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
        </>
      ) : (
        /* Live Access Host Filter */
        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#0a0f1a]/75 px-3 py-1 shadow-2xl shadow-black/60 backdrop-blur-md">
          <Globe className="h-3 w-3 shrink-0 text-[#00e676]" />
          <label htmlFor="host-filter-select" className="sr-only">
            Filter by host
          </label>
          <select
            id="host-filter-select"
            value={selectedHost}
            onChange={(e) => onSelectHost(e.target.value)}
            className="bg-transparent pr-1 font-mono text-[11px] text-slate-200 focus:outline-none cursor-pointer"
          >
            <option value="all" className="bg-[#0a0f1a] text-slate-200">
              All Hosts ({hosts.length})
            </option>
            {hosts.map((host) => (
              <option key={host} value={host} className="bg-[#0a0f1a] text-slate-200">
                {host}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 3D Globe / 2D Map segmented toggle */}
      <div
        className="inline-flex items-center rounded-full border border-white/10 bg-[#0a0f1a]/75 p-0.5 shadow-2xl shadow-black/60 backdrop-blur-md"
        role="group"
        aria-label="Projection view"
      >
        <button
          type="button"
          onClick={() => onViewModeChange("3d")}
          aria-pressed={viewMode === "3d"}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium tracking-wider transition-colors ${
            viewMode === "3d"
              ? "bg-cyan-400/15 text-cyan-300 ring-1 ring-inset ring-cyan-400/35"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Globe2 className="h-3 w-3" />
          <span>3D GLOBE</span>
        </button>
        <button
          type="button"
          onClick={() => onViewModeChange("2d")}
          aria-pressed={viewMode === "2d"}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium tracking-wider transition-colors ${
            viewMode === "2d"
              ? "bg-cyan-400/15 text-cyan-300 ring-1 ring-inset ring-cyan-400/35"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <MapIcon className="h-3 w-3" />
          <span>2D MAP</span>
        </button>
      </div>

      {/* Animations toggle */}
      <button
        type="button"
        onClick={onToggleAnimations}
        aria-pressed={animationsEnabled}
        title={animationsEnabled ? "Disable motion and arc animations" : "Enable motion and arc animations"}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium tracking-wider shadow-2xl shadow-black/60 backdrop-blur-md transition-colors ${
          animationsEnabled
            ? "border-white/10 bg-[#0a0f1a]/75 text-slate-200 hover:border-cyan-400/40"
            : "border-white/10 bg-[#0a0f1a]/75 text-slate-500 hover:text-slate-300"
        }`}
      >
        <Sparkles className={`h-3 w-3 ${animationsEnabled ? "text-cyan-300" : "text-slate-500"}`} />
        <span>Animations: {animationsEnabled ? "ON" : "OFF"}</span>
      </button>

      {/* Recenter home button */}
      <button
        type="button"
        onClick={onRecenterHome}
        title="Center view on Home"
        aria-label="Center view on Home"
        className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-[#0a0f1a]/75 text-slate-300 shadow-2xl shadow-black/60 backdrop-blur-md transition-colors hover:border-cyan-400/40 hover:text-cyan-300"
      >
        <Crosshair className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
