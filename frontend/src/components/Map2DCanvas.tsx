import { useEffect, useMemo, useRef, useState } from "react";
import { geoGraticule10, geoNaturalEarth1, geoPath } from "d3-geo";
import { select } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import countriesTopology from "world-atlas/countries-110m.json";
import type { LatestArrival } from "../hooks/useAttackStream";
import type { AttackEvent, FocusTarget, HomeLocation } from "../types";

interface Map2DCanvasProps {
  arcs: AttackEvent[];
  home: HomeLocation;
  latestArrival: LatestArrival | null;
  focusTarget: FocusTarget | null;
  selectedEventId: string | null;
  animationsEnabled: boolean;
  onSelectArc?: (event: AttackEvent) => void;
}

interface HoveredArcState {
  event: AttackEvent;
  x: number;
  y: number;
}

export function Map2DCanvas({
  arcs,
  home,
  latestArrival,
  focusTarget,
  selectedEventId,
  animationsEnabled,
  onSelectArc,
}: Map2DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [size, setSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const transformRef = useRef<ZoomTransform>(zoomIdentity);
  transformRef.current = transform;
  const animFrameRef = useRef<number | null>(null);
  const [hoveredArc, setHoveredArc] = useState<HoveredArcState | null>(null);
  const [arrivalPulseKey, setArrivalPulseKey] = useState(0);

  const countryFeatures = useMemo(() => {
    const topo = countriesTopology as unknown as Topology<{
      countries: GeometryCollection;
    }>;
    return feature(topo, topo.objects.countries);
  }, []);

  const graticule = useMemo(() => geoGraticule10(), []);

  // Keep SVG responsive to viewport resizes
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      if (width > 0 && height > 0) {
        setSize({ width, height });
      }
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Configure d3-zoom pan & zoom
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 10])
      .on("zoom", (event) => {
        setTransform(event.transform);
      });

    zoomBehaviorRef.current = behavior;
    const svgSelection = select(svgEl);
    svgSelection.call(behavior);

    return () => {
      svgSelection.on(".zoom", null);
      zoomBehaviorRef.current = null;
    };
  }, []);

  const projection = useMemo(() => {
    const padX = Math.max(24, size.width * 0.04);
    const padTop = Math.max(58, size.height * 0.08);
    const padBottom = Math.max(36, size.height * 0.05);
    return geoNaturalEarth1().fitExtent(
      [
        [padX, padTop],
        [Math.max(padX + 100, size.width - padX), Math.max(padTop + 100, size.height - padBottom)],
      ],
      { type: "Sphere" }
    );
  }, [size.width, size.height]);

  const pathGenerator = useMemo(() => geoPath(projection), [projection]);

  const spherePath = useMemo(
    () => pathGenerator({ type: "Sphere" }) || "",
    [pathGenerator]
  );
  const graticulePath = useMemo(
    () => pathGenerator(graticule) || "",
    [pathGenerator, graticule]
  );
  const countriesPath = useMemo(
    () => pathGenerator(countryFeatures) || "",
    [pathGenerator, countryFeatures]
  );

  const homePoint = useMemo(
    () => projection([home.lon, home.lat]),
    [projection, home.lon, home.lat]
  );

  // Trigger a brief home ring highlight when an SSE attack arrives
  useEffect(() => {
    if (!latestArrival || !animationsEnabled) return;
    setArrivalPulseKey((k) => k + 1);
  }, [latestArrival, animationsEnabled]);

  // Smooth (or instant when animations OFF) pan/zoom on feed click or Home recenter
  useEffect(() => {
    if (!focusTarget || !svgRef.current || !zoomBehaviorRef.current) return;
    const svgEl = svgRef.current;
    const behavior = zoomBehaviorRef.current;
    const svgSelection = select(svgEl);

    const isHomeRecenter =
      Math.abs(focusTarget.lat - home.lat) < 0.0001 &&
      Math.abs(focusTarget.lng - home.lon) < 0.0001 &&
      (focusTarget.altitude ?? 0) >= 2.2;

    const targetTransform = (() => {
      if (isHomeRecenter) {
        return zoomIdentity;
      }
      const pt = projection([focusTarget.lng, focusTarget.lat]);
      if (!pt) return zoomIdentity;
      const scale = 3.2;
      const tx = size.width / 2 - pt[0] * scale;
      const ty = size.height / 2 - pt[1] * scale;
      return zoomIdentity.translate(tx, ty).scale(scale);
    })();

    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (!animationsEnabled) {
      svgSelection.call(behavior.transform, targetTransform);
      return;
    }

    const start = transformRef.current;
    const durationMs = 650;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const k = start.k + (targetTransform.k - start.k) * eased;
      const x = start.x + (targetTransform.x - start.x) * eased;
      const y = start.y + (targetTransform.y - start.y) * eased;
      svgSelection.call(behavior.transform, zoomIdentity.translate(x, y).scale(k));

      if (elapsed < 1) {
        animFrameRef.current = window.requestAnimationFrame(step);
      } else {
        animFrameRef.current = null;
      }
    };

    animFrameRef.current = window.requestAnimationFrame(step);
    return () => {
      if (animFrameRef.current !== null) {
        window.cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [focusTarget, projection, size.width, size.height, home.lat, home.lon, animationsEnabled]);

  const projectedArcs = useMemo(() => {
    if (!homePoint) return [];
    const [hx, hy] = homePoint;

    return arcs
      .map((evt) => {
        const origin = projection([evt.lon, evt.lat]);
        if (!origin) return null;
        const [ox, oy] = origin;
        const dx = hx - ox;
        const dy = hy - oy;
        const dist = Math.hypot(dx, dy);
        // Curve slightly northward / perpendicular so trajectories read cleanly
        const midX = (ox + hx) / 2;
        const midY = (oy + hy) / 2;
        const offset = Math.min(90, Math.max(14, dist * 0.22));
        const nx = dist > 1 ? -dy / dist : 0;
        const ny = dist > 1 ? dx / dist : -1;
        // Prefer upward arc curvature when near horizontal
        const sign = ny <= 0 ? 1 : -1;
        const cx = midX + nx * offset * sign;
        const cy = midY + ny * offset * sign - Math.min(26, dist * 0.06);

        return {
          event: evt,
          ox,
          oy,
          d: `M ${ox.toFixed(1)} ${oy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${hx.toFixed(1)} ${hy.toFixed(1)}`,
          color: evt.source === "crowdsec" ? "#00e5ff" : "#ff6d00",
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [arcs, homePoint, projection]);

  const invScale = 1 / Math.max(1, transform.k);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 h-full w-full select-none bg-[#05080f] cursor-grab active:cursor-grabbing"
      aria-label="OrbitalWatch 2D Global Attack Map"
    >
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        className="block h-full w-full"
      >
        <defs>
          <radialGradient id="orbital-ocean-grad" cx="50%" cy="48%" r="55%">
            <stop offset="0%" stopColor="#091326" />
            <stop offset="100%" stopColor="#040812" />
          </radialGradient>
        </defs>

        <g transform={transform.toString()}>
          {/* Ocean sphere */}
          <path
            d={spherePath}
            fill="url(#orbital-ocean-grad)"
            stroke="rgba(56, 189, 248, 0.22)"
            strokeWidth={1 * invScale}
          />

          {/* Subtle lat/lon graticule */}
          <path
            d={graticulePath}
            fill="none"
            stroke="rgba(56, 189, 248, 0.06)"
            strokeWidth={0.6 * invScale}
          />

          {/* Continents & country borders */}
          <path
            d={countriesPath}
            fill="#0d1729"
            stroke="rgba(56, 189, 248, 0.22)"
            strokeWidth={0.65 * invScale}
          />

          {/* Attack trajectory curves */}
          <g>
            {projectedArcs.map(({ event, d, ox, oy, color }) => {
              const isSelected = event.id === selectedEventId;
              return (
                <g key={event.id}>
                  {/* Subtle base trajectory */}
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeOpacity={animationsEnabled ? 0.22 : isSelected ? 0.92 : 0.58}
                    strokeWidth={(isSelected ? 2 : 1.15) * invScale}
                    strokeLinecap="round"
                  />

                  {/* Moving dash overlay when animations are enabled */}
                  {animationsEnabled && (
                    <path
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeOpacity={isSelected ? 1 : 0.85}
                      strokeWidth={(isSelected ? 2.2 : 1.45) * invScale}
                      strokeLinecap="round"
                      className="orbital-arc-animated"
                    />
                  )}

                  {/* Origin point */}
                  <circle
                    cx={ox}
                    cy={oy}
                    r={(isSelected ? 4.4 : 2.6) * invScale}
                    fill={color}
                    fillOpacity={isSelected ? 1 : 0.88}
                    stroke="#05080f"
                    strokeWidth={0.8 * invScale}
                  />

                  {/* Wider invisible hit target for easy hover & click */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={10 * invScale}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectArc?.(event);
                    }}
                    onMouseMove={(e) => {
                      setHoveredArc({
                        event,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    onMouseLeave={() => setHoveredArc(null)}
                  />
                </g>
              );
            })}
          </g>

          {/* Home target marker */}
          {homePoint && (
            <g transform={`translate(${homePoint[0]}, ${homePoint[1]})`}>
              {animationsEnabled && (
                <circle
                  key={arrivalPulseKey}
                  r={7 * invScale}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={1.2 * invScale}
                  className="orbital-ring-animated"
                />
              )}
              <circle
                r={4.2 * invScale}
                fill="#38bdf8"
                stroke="#05080f"
                strokeWidth={1.2 * invScale}
              />
              <g transform={`translate(0, ${-14 * invScale}) scale(${invScale})`}>
                <rect
                  x={-28}
                  y={-11}
                  width={56}
                  height={18}
                  rx={9}
                  fill="rgba(10, 15, 26, 0.85)"
                  stroke="rgba(56, 189, 248, 0.45)"
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={1.5}
                  textAnchor="middle"
                  fill="#e0f2fe"
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {home.label}
                </text>
              </g>
            </g>
          )}
        </g>
      </svg>

      {/* Hover tooltip */}
      {hoveredArc && (
        <div
          className="pointer-events-none fixed z-30 rounded-xl border border-white/15 bg-[#0a0f1a]/92 px-3 py-2 font-mono text-[11px] text-slate-200 shadow-2xl backdrop-blur-md"
          style={{
            left: Math.min(hoveredArc.x + 14, size.width - 240),
            top: Math.max(16, hoveredArc.y - 16),
          }}
        >
          <div className="mb-1 flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor:
                  hoveredArc.event.source === "crowdsec" ? "#00e5ff" : "#ff8f33",
              }}
            />
            <span
              className="font-semibold tracking-wider"
              style={{
                color:
                  hoveredArc.event.source === "crowdsec" ? "#00e5ff" : "#ff8f33",
              }}
            >
              {hoveredArc.event.source === "crowdsec" ? "CROWDSEC" : "FAIL2BAN"}
            </span>
            {(hoveredArc.event.city || hoveredArc.event.country) && (
              <span className="text-slate-400">
                · {[hoveredArc.event.city, hoveredArc.event.country].filter(Boolean).join(", ")}
              </span>
            )}
          </div>
          <div className="font-semibold text-white">{hoveredArc.event.ip}</div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {hoveredArc.event.scenario}
          </div>
        </div>
      )}
    </div>
  );
}
