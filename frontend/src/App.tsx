import { useCallback, useMemo, useRef, useState } from "react";
import { Activity, ShieldAlert } from "lucide-react";
import { AccessFeed } from "./components/AccessFeed";
import { AccessIpDetail } from "./components/AccessIpDetail";
import { AttackFeed } from "./components/AttackFeed";
import { FilterControls } from "./components/FilterControls";
import { GlobeCanvas } from "./components/GlobeCanvas";
import { Map2DCanvas } from "./components/Map2DCanvas";
import { StatsPill } from "./components/StatsPill";
import { useAccessStream } from "./hooks/useAccessStream";
import { useAttackStream } from "./hooks/useAttackStream";
import { usePreferences } from "./hooks/usePreferences";
import type { AccessIpGroup, ArrivalPulse, FocusTarget, VisualArc } from "./types";
import { accessGroupToVisualArc, attackToVisualArc } from "./utils/arcColors";

export default function App() {
  const {
    viewMode,
    setViewMode,
    appMode,
    setAppMode,
    animationsEnabled,
    toggleAnimations,
  } = usePreferences();

  const {
    timeWindow,
    setTimeWindow,
    sources,
    toggleSource,
    home,
    demoMode,
    connectionStatus: threatConnectionStatus,
    loading: threatLoading,
    counts: threatCounts,
    activeArcs: threatArcEvents,
    feedEvents: threatFeedEvents,
    latestArrival: threatLatestArrival,
  } = useAttackStream();

  const accessStream = useAccessStream(appMode === "access");

  // Fall back cleanly to THREATS mode if CADDY_LOG_PATH is not configured on backend
  const effectiveMode = accessStream.enabled ? appMode : "threats";

  const [selectedThreatId, setSelectedThreatId] = useState<string | null>(null);
  const [selectedAccessIp, setSelectedAccessIp] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const focusNonceRef = useRef(0);

  const selectedIpGroup = useMemo(() => {
    if (effectiveMode !== "access" || !selectedAccessIp) return null;
    return accessStream.ipGroups.find((g) => g.ip === selectedAccessIp) ?? null;
  }, [effectiveMode, selectedAccessIp, accessStream.ipGroups]);

  const threatVisualArcs = useMemo(
    () => threatArcEvents.map(attackToVisualArc),
    [threatArcEvents]
  );

  const accessVisualArcs = useMemo(
    () => accessStream.activeIpGroups.map(accessGroupToVisualArc),
    [accessStream.activeIpGroups]
  );

  const activeVisualArcs =
    effectiveMode === "access" ? accessVisualArcs : threatVisualArcs;

  const activeSelectedId =
    effectiveMode === "access" ? selectedAccessIp : selectedThreatId;

  const threatArrivalPulse = useMemo<ArrivalPulse | null>(() => {
    if (!threatLatestArrival) return null;
    return {
      seq: threatLatestArrival.seq,
      color: threatLatestArrival.event.source === "crowdsec" ? "#00e5ff" : "#ff6d00",
    };
  }, [threatLatestArrival]);

  const activeArrivalPulse =
    effectiveMode === "access" ? accessStream.latestArrival : threatArrivalPulse;

  const flyToCoordinates = useCallback((lat: number, lon: number) => {
    focusNonceRef.current += 1;
    setFocusTarget({
      lat,
      lng: lon,
      altitude: 1.75,
      nonce: focusNonceRef.current,
    });
  }, []);

  const handleSelectArc = useCallback(
    (arc: VisualArc) => {
      if (effectiveMode === "access") {
        setSelectedAccessIp(arc.ip);
      } else {
        setSelectedThreatId(arc.id);
      }
      flyToCoordinates(arc.lat, arc.lon);
    },
    [effectiveMode, flyToCoordinates]
  );

  const handleSelectThreatEvent = useCallback(
    (evt: { id: string; lat: number; lon: number }) => {
      setSelectedThreatId(evt.id);
      flyToCoordinates(evt.lat, evt.lon);
    },
    [flyToCoordinates]
  );

  const handleSelectAccessGroup = useCallback(
    (group: AccessIpGroup) => {
      setSelectedAccessIp(group.ip);
      flyToCoordinates(group.lat, group.lon);
    },
    [flyToCoordinates]
  );

  const handleRecenterHome = useCallback(() => {
    setSelectedThreatId(null);
    setSelectedAccessIp(null);
    focusNonceRef.current += 1;
    setFocusTarget({
      lat: home.lat,
      lng: home.lon,
      altitude: 2.35,
      nonce: focusNonceRef.current,
    });
  }, [home.lat, home.lon]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#05080f]">
      {/* Full-bleed 3D WebGL globe or 2D Flat Map */}
      {viewMode === "3d" ? (
        <GlobeCanvas
          arcs={activeVisualArcs}
          home={home}
          latestArrival={activeArrivalPulse}
          focusTarget={focusTarget}
          animationsEnabled={animationsEnabled}
          onSelectArc={handleSelectArc}
        />
      ) : (
        <Map2DCanvas
          arcs={activeVisualArcs}
          home={home}
          latestArrival={activeArrivalPulse}
          focusTarget={focusTarget}
          selectedEventId={activeSelectedId}
          animationsEnabled={animationsEnabled}
          onSelectArc={handleSelectArc}
        />
      )}

      {/* Subtle vignette around viewport edges for HUD legibility */}
      <div
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_center,transparent_58%,rgba(5,8,15,0.65)_100%)]"
        aria-hidden="true"
      />

      {/* Minimal Floating Mission Control HUD */}
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* Top-Left: Mode Switcher + Stats Pill */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            {accessStream.enabled && (
              <div
                className="inline-flex items-center rounded-full border border-white/10 bg-[#0a0f1a]/75 p-0.5 shadow-2xl shadow-black/60 backdrop-blur-md"
                role="group"
                aria-label="Mission control mode"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedThreatId(null);
                    setSelectedAccessIp(null);
                    setAppMode("threats");
                  }}
                  aria-pressed={effectiveMode === "threats"}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium tracking-wider transition-colors ${
                    effectiveMode === "threats"
                      ? "bg-cyan-400/15 text-cyan-300 ring-1 ring-inset ring-cyan-400/35"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <ShieldAlert className="h-3 w-3" />
                  <span>THREATS</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedThreatId(null);
                    setSelectedAccessIp(null);
                    setAppMode("access");
                  }}
                  aria-pressed={effectiveMode === "access"}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium tracking-wider transition-colors ${
                    effectiveMode === "access"
                      ? "bg-[#00e676]/15 text-[#00e676] ring-1 ring-inset ring-[#00e676]/35"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Activity className="h-3 w-3" />
                  <span>LIVE ACCESS</span>
                </button>
              </div>
            )}

            <StatsPill
              mode={effectiveMode}
              threatCounts={threatCounts}
              accessCounts={accessStream.counts}
              connectionStatus={
                effectiveMode === "access"
                  ? accessStream.connectionStatus
                  : threatConnectionStatus
              }
              demoMode={demoMode}
              windowLabel={timeWindow.toUpperCase()}
              animationsEnabled={animationsEnabled}
            />
          </div>

          <FilterControls
            mode={effectiveMode}
            timeWindow={timeWindow}
            onWindowChange={setTimeWindow}
            sources={sources}
            onToggleSource={toggleSource}
            hosts={accessStream.hosts}
            selectedHost={accessStream.selectedHost}
            onSelectHost={accessStream.setSelectedHost}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            animationsEnabled={animationsEnabled}
            onToggleAnimations={toggleAnimations}
            onRecenterHome={handleRecenterHome}
          />
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          {effectiveMode === "access" ? (
            <>
              <AccessFeed
                groups={accessStream.ipGroups}
                totalHits={accessStream.counts.total}
                selectedIp={selectedAccessIp}
                onSelectGroup={handleSelectAccessGroup}
                loading={accessStream.loading}
              />
              {selectedIpGroup && (
                <AccessIpDetail
                  group={selectedIpGroup}
                  onClose={() => setSelectedAccessIp(null)}
                />
              )}
            </>
          ) : (
            <AttackFeed
              events={threatFeedEvents}
              selectedEventId={selectedThreatId}
              onSelectEvent={handleSelectThreatEvent}
              loading={threatLoading}
            />
          )}
        </div>
      </div>
    </main>
  );
}
