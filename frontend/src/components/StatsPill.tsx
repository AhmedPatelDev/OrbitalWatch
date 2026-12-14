import type { AccessCounts, AppMode, ConnectionStatus, EventCounts } from "../types";

interface StatsPillProps {
  mode: AppMode;
  threatCounts: EventCounts;
  accessCounts: AccessCounts;
  connectionStatus: ConnectionStatus;
  demoMode: boolean;
  windowLabel: string;
  animationsEnabled: boolean;
}

const STATUS_META: Record<
  ConnectionStatus,
  { dotClass: string; pingClass: string; title: string }
> = {
  connected: {
    dotClass: "bg-emerald-400",
    pingClass: "bg-emerald-400/70",
    title: "Live stream connected",
  },
  connecting: {
    dotClass: "bg-amber-400",
    pingClass: "bg-amber-400/60",
    title: "Connecting to live stream",
  },
  reconnecting: {
    dotClass: "bg-rose-500",
    pingClass: "bg-rose-500/60",
    title: "Reconnecting to live stream",
  },
};

export function StatsPill({
  mode,
  threatCounts,
  accessCounts,
  connectionStatus,
  demoMode,
  windowLabel,
  animationsEnabled,
}: StatsPillProps) {
  const status = STATUS_META[connectionStatus];
  const isAccess = mode === "access";

  return (
    <div
      className="pointer-events-auto inline-flex items-center gap-3 rounded-full border border-white/10 bg-[#0a0f1a]/75 px-3.5 py-2 text-xs text-slate-200 shadow-2xl shadow-black/60 backdrop-blur-md"
      title={status.title}
    >
      <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
        {animationsEnabled && (
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping ${status.pingClass}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${status.dotClass}`} />
      </span>

      <div className="flex items-baseline gap-1.5">
        <span className="font-mono text-sm font-semibold tabular-nums text-white">
          {(isAccess ? accessCounts.total : threatCounts.total).toLocaleString()}
        </span>
        <span className="text-[11px] uppercase tracking-wider text-slate-400">
          {isAccess ? "HITS" : windowLabel}
        </span>
      </div>

      <span className="h-3.5 w-px bg-white/10" aria-hidden="true" />

      {isAccess ? (
        <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-[#00e676]" title="2xx / 3xx responses">
            <span className="h-1.5 w-1.5 rounded-full bg-[#00e676] shadow-[0_0_6px_#00e676]" />
            <span>{accessCounts.ok.toLocaleString()}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#ffc145]" title="4xx responses">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ffab00] shadow-[0_0_6px_#ffab00]" />
            <span>{accessCounts.warn.toLocaleString()}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#ff4d6d]" title="5xx responses">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ff1744] shadow-[0_0_6px_#ff1744]" />
            <span>{accessCounts.error.toLocaleString()}</span>
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
          <span className="inline-flex items-center gap-1.5 text-cyan-300" title="CrowdSec alerts">
            <span className="h-1.5 w-1.5 rounded-full bg-[#00e5ff] shadow-[0_0_6px_#00e5ff]" />
            <span>{threatCounts.crowdsec.toLocaleString()}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300" title="Fail2ban bans">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ff6d00] shadow-[0_0_6px_#ff6d00]" />
            <span>{threatCounts.fail2ban.toLocaleString()}</span>
          </span>
        </div>
      )}

      {demoMode && (
        <>
          <span className="h-3.5 w-px bg-white/10" aria-hidden="true" />
          <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-widest text-cyan-300">
            Demo
          </span>
        </>
      )}
    </div>
  );
}
