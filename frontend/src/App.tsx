import { useCallback, useRef, useState } from "react";
import { AttackFeed } from "./components/AttackFeed";
import { FilterControls } from "./components/FilterControls";
import { GlobeCanvas } from "./components/GlobeCanvas";
import { Map2DCanvas } from "./components/Map2DCanvas";
import { StatsPill } from "./components/StatsPill";
import { useAttackStream } from "./hooks/useAttackStream";
import { usePreferences } from "./hooks/usePreferences";
import type { AttackEvent, FocusTarget } from "./types";

export default function App() {
  const {
    timeWindow,
    setTimeWindow,
    sources,
    toggleSource,
    home,
    demoMode,
    connectionStatus,
    loading,
    counts,
    activeArcs,
    feedEvents,
    latestArrival,
  } = useAttackStream();

  const { viewMode, setViewMode, animationsEnabled, toggleAnimations } =
    usePreferences();

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const focusNonceRef = useRef(0);

  const handleSelectEvent = useCallback((evt: AttackEvent) => {
    setSelectedEventId(evt.id);
    focusNonceRef.current += 1;
    setFocusTarget({
      lat: evt.lat,
      lng: evt.lon,
      altitude: 1.75,
      nonce: focusNonceRef.current,
    });
  }, []);

  const handleRecenterHome = useCallback(() => {
    setSelectedEventId(null);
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
          arcs={activeArcs}
          home={home}
          latestArrival={latestArrival}
          focusTarget={focusTarget}
          animationsEnabled={animationsEnabled}
          onSelectArc={handleSelectEvent}
        />
      ) : (
        <Map2DCanvas
          arcs={activeArcs}
          home={home}
          latestArrival={latestArrival}
          focusTarget={focusTarget}
          selectedEventId={selectedEventId}
          animationsEnabled={animationsEnabled}
          onSelectArc={handleSelectEvent}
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
          <StatsPill
            counts={counts}
            connectionStatus={connectionStatus}
            demoMode={demoMode}
            windowLabel={timeWindow.toUpperCase()}
            animationsEnabled={animationsEnabled}
          />

          <FilterControls
            timeWindow={timeWindow}
            onWindowChange={setTimeWindow}
            sources={sources}
            onToggleSource={toggleSource}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            animationsEnabled={animationsEnabled}
            onToggleAnimations={toggleAnimations}
            onRecenterHome={handleRecenterHome}
          />
        </div>

        <div className="flex items-end justify-start">
          <AttackFeed
            events={feedEvents}
            selectedEventId={selectedEventId}
            onSelectEvent={handleSelectEvent}
            loading={loading}
          />
        </div>
      </div>
    </main>
  );
}
