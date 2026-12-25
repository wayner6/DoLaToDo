import { useEffect, useMemo, useRef, useState } from "react";
import type { TagCountItem } from "@dolatodo/core";

interface TagGlobe3DProps {
  tags: TagCountItem[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  hint?: string;
}

interface Point3D {
  x: number;
  y: number;
  z: number;
}

const GLOBE_COLORS = [
  "#0a84ff",
  "#8b5cf6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#6366f1",
];

function fibonacciSphere(count: number): Point3D[] {
  if (count <= 0) return [];
  if (count === 1) return [{ x: 0, y: 0, z: 1 }];
  const points: Point3D[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    points.push({
      x: Math.cos(theta) * radiusAtY,
      y,
      z: Math.sin(theta) * radiusAtY,
    });
  }
  return points;
}

function rotatePoint(p: Point3D, rx: number, ry: number): Point3D {
  // Rotate around Y axis
  const cosY = Math.cos(ry);
  const sinY = Math.sin(ry);
  const x1 = p.x * cosY + p.z * sinY;
  const z1 = -p.x * sinY + p.z * cosY;
  // Rotate around X axis
  const cosX = Math.cos(rx);
  const sinX = Math.sin(rx);
  const y2 = p.y * cosX - z1 * sinX;
  const z2 = p.y * sinX + z1 * cosX;
  return { x: x1, y: y2, z: z2 };
}

export function TagGlobe3D({
  tags,
  selectedTags,
  onToggleTag,
  hint,
}: TagGlobe3DProps) {
  const [angles, setAngles] = useState({ rx: 0.28, ry: 0.35 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    lastX: number;
    lastY: number;
    vx: number;
    vy: number;
  }>({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0,
    vx: 0.0045,
    vy: 0.0008,
  });

  const tagPoints = useMemo(() => fibonacciSphere(tags.length), [tags.length]);
  const bgDots = useMemo(() => fibonacciSphere(56), []);

  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const d = dragRef.current;
      if (!d.active) {
        // Gently ease inertia back toward calm auto-spin
        d.vx = d.vx * 0.96 + 0.0042 * 0.04;
        d.vy = d.vy * 0.95;
        setAngles((prev) => ({
          rx: Math.max(-1.25, Math.min(1.25, prev.rx + d.vy)),
          ry: prev.ry + d.vx,
        }));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const radius = 112;
  const perspective = 380;

  return (
    <div className="tag-globe-wrap">
      <div
        className="tag-globe-stage"
        onPointerDown={(e) => {
          dragRef.current.active = true;
          dragRef.current.moved = false;
          dragRef.current.lastX = e.clientX;
          dragRef.current.lastY = e.clientY;
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d.active) return;
          const dx = e.clientX - d.lastX;
          const dy = e.clientY - d.lastY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) d.moved = true;
          d.lastX = e.clientX;
          d.lastY = e.clientY;
          d.vx = dx * 0.008;
          d.vy = dy * 0.008;
          setAngles((prev) => ({
            rx: Math.max(-1.25, Math.min(1.25, prev.rx + dy * 0.008)),
            ry: prev.ry + dx * 0.008,
          }));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
        }}
      >
        <div className="tag-globe-halo" aria-hidden />
        {bgDots.map((dot, idx) => {
          const r = rotatePoint(dot, angles.rx, angles.ry);
          const scale = perspective / (perspective - r.z * radius);
          const x = r.x * radius * scale;
          const y = r.y * radius * scale;
          const opacity = Math.max(0.08, Math.min(0.45, (r.z + 1.2) / 2.2));
          return (
            <span
              key={idx}
              className="tag-globe-dot"
              aria-hidden
              style={{
                transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(2)})`,
                opacity,
              }}
            />
          );
        })}

        {tags.map((item, idx) => {
          const pt = tagPoints[idx] ?? { x: 0, y: 0, z: 1 };
          const r = rotatePoint(pt, angles.rx, angles.ry);
          const scale = perspective / (perspective - r.z * radius);
          const x = r.x * radius * scale;
          const y = r.y * radius * scale;
          const depth = (r.z + 1) / 2; // 0 (back) .. 1 (front)
          const opacity = 0.34 + depth * 0.66;
          const active = selectedTags.includes(item.tag);
          const dotColor = GLOBE_COLORS[idx % GLOBE_COLORS.length];

          return (
            <button
              key={item.tag}
              type="button"
              className={`tag-globe-node ${active ? "active" : ""}`}
              style={{
                transform: `translate3d(-50%, -50%, 0) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${(0.74 + depth * 0.34).toFixed(3)})`,
                opacity,
                zIndex: Math.round(depth * 100) + (active ? 120 : 10),
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (dragRef.current.moved) return;
                onToggleTag(item.tag);
              }}
            >
              <span
                className="tag-globe-orb"
                style={{ backgroundColor: dotColor }}
              />
              <span className="tag-globe-label">#{item.tag}</span>
              <span className="tag-globe-count">{item.count}</span>
            </button>
          );
        })}
      </div>
      {hint ? <div className="tag-globe-hint">{hint}</div> : null}
    </div>
  );
}
