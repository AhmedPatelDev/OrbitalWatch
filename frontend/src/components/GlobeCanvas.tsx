import { useEffect, useMemo, useRef, useState } from "react";
import Globe, { type GlobeInstance } from "globe.gl";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import countriesTopology from "world-atlas/countries-110m.json";
import type { LatestArrival } from "../hooks/useAttackStream";
import type { AttackEvent, FocusTarget, HomeLocation } from "../types";

interface GlobeCanvasProps {
  arcs: AttackEvent[];
  home: HomeLocation;
  latestArrival: LatestArrival | null;
  focusTarget: FocusTarget | null;
  animationsEnabled: boolean;
  onSelectArc?: (event: AttackEvent) => void;
}

interface ArcDatum {
  id: string;
  event: AttackEvent;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  source: AttackEvent["source"];
  dashOffset: number;
  animateTime: number;
}

interface PointDatum {
  id: string;
  lat: number;
  lng: number;
  color: string;
  radius: number;
  altitude: number;
}

interface RingDatum {
  id: string;
  lat: number;
  lng: number;
  color: string;
  maxR: number;
  speed: number;
  repeatPeriod: number;
}

const EARTH_NIGHT_TEXTURE = "/textures/earth-night.jpg";
const EARTH_BUMP_TEXTURE = "/textures/earth-topology.png";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function hashFraction(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

function buildRingColorFn(hex: string): (t: number) => string {
  const isCrowdSec = hex === "#00e5ff";
  const isFail2ban = hex === "#ff6d00";
  const rgb = isCrowdSec
    ? "0, 229, 255"
    : isFail2ban
      ? "255, 109, 0"
      : "56, 189, 248";
  return (t: number) => `rgba(${rgb}, ${Math.max(0, 1 - t).toFixed(3)})`;
}

export function GlobeCanvas({
  arcs,
  home,
  latestArrival,
  focusTarget,
  animationsEnabled,
  onSelectArc,
}: GlobeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<GlobeInstance | null>(null);
  const isHoveringRef = useRef(false);
  const isDraggingRef = useRef(false);
  const animationsEnabledRef = useRef(animationsEnabled);
  animationsEnabledRef.current = animationsEnabled;
  const onSelectArcRef = useRef(onSelectArc);
  onSelectArcRef.current = onSelectArc;

  const [burstRings, setBurstRings] = useState<RingDatum[]>([]);

  const countryFeatures = useMemo(() => {
    const topo = countriesTopology as unknown as Topology<{
      countries: GeometryCollection;
    }>;
    return feature(topo, topo.objects.countries).features;
  }, []);

  // Initialize globe.gl WebGL instance once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const globe = new Globe(container, { animateIn: animationsEnabledRef.current });
    globeRef.current = globe;

    globe.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    globe
      .width(container.clientWidth || window.innerWidth)
      .height(container.clientHeight || window.innerHeight)
      .backgroundColor("#05080f")
      .globeImageUrl(EARTH_NIGHT_TEXTURE)
      .bumpImageUrl(EARTH_BUMP_TEXTURE)
      .showAtmosphere(true)
      .atmosphereColor("#0ea5e9")
      .atmosphereAltitude(0.16)
      // Tactical vector outlines (renders crisply offline & online)
      .polygonsData(countryFeatures)
      .polygonCapColor(() => "rgba(0, 0, 0, 0)")
      .polygonSideColor(() => "rgba(0, 0, 0, 0)")
      .polygonStrokeColor(() => "rgba(56, 189, 248, 0.16)")
      .polygonAltitude(0.002)
      // Animated incoming attack arcs
      .arcStartLat((d) => (d as ArcDatum).startLat)
      .arcStartLng((d) => (d as ArcDatum).startLng)
      .arcEndLat((d) => (d as ArcDatum).endLat)
      .arcEndLng((d) => (d as ArcDatum).endLng)
      .arcColor((d: object) =>
        (d as ArcDatum).source === "crowdsec"
          ? ["rgba(0, 229, 255, 0.14)", "#00e5ff"]
          : ["rgba(255, 109, 0, 0.14)", "#ff6d00"]
      )
      .arcAltitudeAutoScale(0.36)
      .arcStroke(0.55)
      .arcDashLength(0.42)
      .arcDashGap(0.58)
      .arcDashInitialGap((d) => (d as ArcDatum).dashOffset)
      .arcDashAnimateTime((d) => (d as ArcDatum).animateTime)
      .arcsTransitionDuration(250)
      .arcLabel((d: object) => {
        const evt = (d as ArcDatum).event;
        const badgeColor = evt.source === "crowdsec" ? "#00e5ff" : "#ff8f33";
        const sourceLabel = evt.source === "crowdsec" ? "CROWDSEC" : "FAIL2BAN";
        const locationParts = [evt.city, evt.country].filter(Boolean).join(", ");
        return `
          <div style="background:rgba(10,15,26,0.92);border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:8px 10px;backdrop-filter:blur(8px);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#e2e8f0;box-shadow:0 10px 25px rgba(0,0,0,0.6);">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">
              <span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${badgeColor};"></span>
              <span style="color:${badgeColor};font-weight:600;letter-spacing:0.06em;">${sourceLabel}</span>
              ${locationParts ? `<span style="color:#94a3b8;">· ${escapeHtml(locationParts)}</span>` : ""}
            </div>
            <div style="color:#ffffff;font-weight:600;">${escapeHtml(evt.ip)}</div>
            <div style="color:#94a3b8;font-size:10px;margin-top:2px;">${escapeHtml(evt.scenario)}</div>
          </div>
        `;
      })
      .onArcClick((arc) => {
        const evt = (arc as ArcDatum).event;
        onSelectArcRef.current?.(evt);
      })
      // Origin + home surface markers
      .pointLat((d) => (d as PointDatum).lat)
      .pointLng((d) => (d as PointDatum).lng)
      .pointColor((d) => (d as PointDatum).color)
      .pointRadius((d) => (d as PointDatum).radius)
      .pointAltitude((d) => (d as PointDatum).altitude)
      .pointsTransitionDuration(200)
      // Home pulsing & target rings
      .ringLat((d) => (d as RingDatum).lat)
      .ringLng((d) => (d as RingDatum).lng)
      .ringColor((d: object) => buildRingColorFn((d as RingDatum).color))
      .ringMaxRadius((d) => (d as RingDatum).maxR)
      .ringPropagationSpeed((d) => (d as RingDatum).speed)
      .ringRepeatPeriod((d) => (d as RingDatum).repeatPeriod)
      // Home label marker
      .htmlLat((d) => (d as HomeLocation).lat)
      .htmlLng((d) => (d as HomeLocation).lon)
      .htmlAltitude(0.025)
      .htmlElement((d: object) => {
        const loc = d as HomeLocation;
        const el = document.createElement("div");
        el.style.pointerEvents = "none";
        el.style.transform = "translate(-50%, -135%)";
        el.innerHTML = `
          <div style="display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:9999px;background:rgba(10,15,26,0.82);border:1px solid rgba(56,189,248,0.45);backdrop-filter:blur(6px);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;font-weight:600;letter-spacing:0.06em;color:#e0f2fe;white-space:nowrap;box-shadow:0 0 12px rgba(14,165,233,0.28);">
            <span style="width:5px;height:5px;border-radius:9999px;background:#38bdf8;box-shadow:0 0 6px #38bdf8;"></span>
            <span>${escapeHtml(loc.label)}</span>
          </div>
        `;
        return el;
      });

    // Camera & OrbitControls tuning
    const controls = globe.controls();
    controls.autoRotate = animationsEnabledRef.current;
    controls.autoRotateSpeed = 0.35;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 140;
    controls.maxDistance = 520;

    const syncRotation = () => {
      controls.autoRotate =
        animationsEnabledRef.current && !isHoveringRef.current && !isDraggingRef.current;
    };

    const handleControlStart = () => {
      isDraggingRef.current = true;
      syncRotation();
    };
    const handleControlEnd = () => {
      isDraggingRef.current = false;
      syncRotation();
    };
    const handlePointerEnter = () => {
      isHoveringRef.current = true;
      syncRotation();
    };
    const handlePointerLeave = () => {
      isHoveringRef.current = false;
      syncRotation();
    };

    controls.addEventListener("start", handleControlStart);
    controls.addEventListener("end", handleControlEnd);
    container.addEventListener("pointerenter", handlePointerEnter);
    container.addEventListener("pointerleave", handlePointerLeave);

    globe.pointOfView({ lat: home.lat, lng: home.lon, altitude: 2.35 }, 0);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          globe.width(width).height(height);
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      controls.removeEventListener("start", handleControlStart);
      controls.removeEventListener("end", handleControlEnd);
      container.removeEventListener("pointerenter", handlePointerEnter);
      container.removeEventListener("pointerleave", handlePointerLeave);
      globe._destructor();
      globeRef.current = null;
    };
  }, [countryFeatures]);

  // Toggle globe rotation, arc dashes, and rings dynamically when Animations changes
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;

    const controls = globe.controls();
    controls.autoRotate =
      animationsEnabled && !isHoveringRef.current && !isDraggingRef.current;

    if (animationsEnabled) {
      globe
        .arcDashLength(0.42)
        .arcDashGap(0.58)
        .arcDashInitialGap((d) => (d as ArcDatum).dashOffset)
        .arcDashAnimateTime((d) => (d as ArcDatum).animateTime)
        .arcsTransitionDuration(250);
    } else {
      setBurstRings([]);
      globe
        .arcDashLength(1)
        .arcDashGap(0)
        .arcDashInitialGap(0)
        .arcDashAnimateTime(0)
        .arcsTransitionDuration(0)
        .ringsData([]);
    }
  }, [animationsEnabled]);

  // Trigger a pulsing ring at Home whenever a new real-time attack arrives
  useEffect(() => {
    if (!latestArrival || !animationsEnabled) return;
    const { seq, event } = latestArrival;
    const ringId = `arrival-${seq}`;
    const color = event.source === "crowdsec" ? "#00e5ff" : "#ff6d00";

    setBurstRings((prev) => [
      ...prev.slice(-8),
      {
        id: ringId,
        lat: home.lat,
        lng: home.lon,
        color,
        maxR: 6.5,
        speed: 3.4,
        repeatPeriod: 1200,
      },
    ]);

    const timer = window.setTimeout(() => {
      setBurstRings((prev) => prev.filter((item) => item.id !== ringId));
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [latestArrival, home.lat, home.lon, animationsEnabled]);

  // Smoothly (or instantly) focus camera and pulse a target ring on feed click or Home recenter
  useEffect(() => {
    if (!focusTarget || !globeRef.current) return;
    globeRef.current.pointOfView(
      {
        lat: focusTarget.lat,
        lng: focusTarget.lng,
        altitude: focusTarget.altitude ?? 1.85,
      },
      animationsEnabled ? 950 : 0
    );

    if (!animationsEnabled) return;

    const ringId = `focus-${focusTarget.nonce}`;
    setBurstRings((prev) => [
      ...prev.slice(-8),
      {
        id: ringId,
        lat: focusTarget.lat,
        lng: focusTarget.lng,
        color: "#38bdf8",
        maxR: 4.5,
        speed: 2.8,
        repeatPeriod: 900,
      },
    ]);

    const timer = window.setTimeout(() => {
      setBurstRings((prev) => prev.filter((item) => item.id !== ringId));
    }, 2800);

    return () => window.clearTimeout(timer);
  }, [focusTarget, animationsEnabled]);

  // Sync arcs, points, rings, and home marker into globe.gl
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;

    const arcData: ArcDatum[] = arcs.map((evt) => {
      const frac = hashFraction(evt.id);
      return {
        id: evt.id,
        event: evt,
        startLat: evt.lat,
        startLng: evt.lon,
        endLat: home.lat,
        endLng: home.lon,
        source: evt.source,
        dashOffset: frac,
        animateTime: 1850 + Math.round(frac * 750),
      };
    });

    const originPoints: PointDatum[] = arcs.map((evt) => ({
      id: evt.id,
      lat: evt.lat,
      lng: evt.lon,
      color: evt.source === "crowdsec" ? "rgba(0, 229, 255, 0.8)" : "rgba(255, 109, 0, 0.8)",
      radius: 0.22,
      altitude: 0.005,
    }));

    const homePoint: PointDatum = {
      id: "home-beacon",
      lat: home.lat,
      lng: home.lon,
      color: "#38bdf8",
      radius: 0.48,
      altitude: 0.015,
    };

    const ambientHomeRing: RingDatum = {
      id: "home-ambient",
      lat: home.lat,
      lng: home.lon,
      color: "#38bdf8",
      maxR: 3.2,
      speed: 1.4,
      repeatPeriod: 2400,
    };

    globe
      .arcsData(arcData)
      .pointsData([homePoint, ...originPoints])
      .ringsData(animationsEnabled ? [ambientHomeRing, ...burstRings] : [])
      .htmlElementsData([home]);
  }, [arcs, home, burstRings, animationsEnabled]);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 h-full w-full cursor-grab active:cursor-grabbing"
      aria-label="OrbitalWatch 3D Global Attack Visualization"
    />
  );
}
