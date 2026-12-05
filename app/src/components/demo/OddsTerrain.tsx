"use client";
import { useEffect, useRef } from "react";

type Colors = { yes: string; no: string; ink: string; bg: string };

/** "rgb(a, b, c)" → "rgba(a, b, c, alpha)" */
const alpha = (c: string, a: number) => {
  const [r = 0, g = 0, b = 0] = (c.match(/[\d.]+/g) ?? []).map(Number);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
};

/**
 * The band above the demo: a wireframe landscape of odds drifting slowly sideways, drawn on a 2D
 * canvas with a hand-rolled perspective (no 3D library). YES rows in green, every third in
 * terracotta. Bleeds to the viewport edges, pauses off screen, holds a still frame for reduced
 * motion.
 */
export function OddsTerrain() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const probe = (name: string) => {
      const el = wrap.querySelector<HTMLElement>(`[data-probe="${name}"]`);
      return el ? getComputedStyle(el).color : "rgb(0, 0, 0)";
    };
    const read = (): Colors => ({
      yes: probe("yes"),
      no: probe("no"),
      ink: probe("ink"),
      bg: probe("bg"),
    });

    let w = 0;
    let h = 0;
    const place = () => {
      const host = wrap.parentElement;
      if (!host) return;
      wrap.style.left = `${-host.getBoundingClientRect().left}px`;
      wrap.style.width = `${document.documentElement.clientWidth}px`;
    };
    const resize = () => {
      place();
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    ro.observe(document.documentElement);
    resize();

    const pointer = { x: 0, tx: 0 };
    const onMove = (e: PointerEvent) => {
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let colors = read();
    let frame = 0;

    /* ---------- terrain: a wireframe surface of odds, drifting sideways ---------- */
    const COLS = 64;
    const ROWS = 14;
    const DRIFT = 0.35; // columns per second, right to left
    const drawTerrain = (t: number) => {
      const horizon = -h * 0.06;
      const camX = pointer.x * 40;
      const height = (gx: number, gz: number) =>
        Math.sin(gx * 0.21 + t * 0.12 + gz * 0.5) * 0.55 +
        Math.sin(gx * 0.07 - t * 0.06 + gz * 0.23) * 0.9 +
        Math.sin(gx * 0.5 + gz * 0.9 - t * 0.2) * 0.18;
      // the surface slides sideways: column c on screen samples the terrain at c + base
      const off = t * DRIFT;
      const base = Math.floor(off);
      const frac = off - base;
      const project = (c: number, z: number, y: number) => {
        const depth = 1 + (ROWS - z) * 0.55; // larger = farther
        const sx = w / 2 + ((c - frac - COLS / 2) * (w / COLS) * 1.6 - camX) / depth;
        const sy = horizon + (h * 1.3) / depth - (y * 30) / depth;
        return [sx, sy, depth] as const;
      };
      ctx.lineWidth = 1;
      for (let r = 0; r <= ROWS; r++) {
        ctx.beginPath();
        let depth = 1;
        for (let c = 0; c <= COLS + 1; c++) {
          const [sx, sy, d] = project(c, r, height(c + base, r));
          depth = d;
          if (c === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        const near = 1 - (depth - 1) / (ROWS * 0.55);
        ctx.lineWidth = 0.8 + near * 0.9;
        ctx.strokeStyle = alpha(
          r % 3 === 0 ? colors.no : colors.yes,
          0.12 + near * 0.5,
        );
        ctx.stroke();
      }
      // columns, faint, to make it a mesh; they travel with the surface
      for (let c = 0; c <= COLS + 1; c++) {
        if ((c + base) % 2 !== 0) continue;
        ctx.beginPath();
        for (let r = 0; r <= ROWS; r++) {
          const [sx, sy] = project(c, r, height(c + base, r));
          if (r === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = alpha(colors.ink, 0.18);
        ctx.stroke();
      }
    };

    const start = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      if (frame++ % 90 === 0) colors = read();
      pointer.x += (pointer.tx - pointer.x) * 0.03;
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      drawTerrain(t);
    };
    const loop = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const io = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (!entry.isIntersecting) return;
      resize();
      if (reduce) draw(start + 4000);
      else raf = requestAnimationFrame(loop);
    });
    io.observe(wrap);

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  return (
    <div ref={wrapRef} className="roles-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} />
      <span data-probe="yes" style={{ color: "var(--yes)" }} hidden />
      <span data-probe="no" style={{ color: "var(--no)" }} hidden />
      <span data-probe="ink" style={{ color: "var(--line-strong)" }} hidden />
      <span data-probe="bg" style={{ color: "var(--bg)" }} hidden />
    </div>
  );
}
