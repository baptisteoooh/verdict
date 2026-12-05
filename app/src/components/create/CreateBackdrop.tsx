"use client";
import { useEffect, useRef } from "react";

type Colors = { yes: string; no: string; ink: string };

/**
 * Quiet dressing behind the Create heading: the home page's dot grid laid flat in perspective,
 * rolling slowly like a swell. Crests take the Yes colour, troughs the No colour. It bleeds to
 * the viewport edges, pauses off screen and holds still for reduced motion.
 */
export function CreateBackdrop() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const color = (name: string) => {
      const el = wrap.querySelector<HTMLElement>(`[data-probe="${name}"]`);
      return el ? getComputedStyle(el).color : "#000";
    };
    const read = (): Colors => ({ yes: color("yes"), no: color("no"), ink: color("ink") });

    let w = 0;
    let h = 0;
    // bleed to the viewport edges whatever column the heading sits in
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

    const pointer = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      target.x = (e.clientX / window.innerWidth) * 2 - 1;
      target.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let colors = read();
    let frame = 0;
    let raf = 0;
    const start = performance.now();

    const COLS = 64;
    const ROWS = 22;
    const draw = (now: number) => {
      if (frame++ % 60 === 0) colors = read();
      pointer.x += (target.x - pointer.x) * 0.01;
      pointer.y += (target.y - pointer.y) * 0.01;
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      const horizon = h * 0.1;
      const f = h * 0.85;
      for (let r = ROWS - 1; r >= 0; r--) {
        const z = 0.6 + (r / (ROWS - 1)) * 3.4;
        const near = 1 - (z - 0.6) / 3.4;
        for (let i = 0; i < COLS; i++) {
          const X = (i / (COLS - 1) - 0.5) * 7.2;
          const lift =
            Math.sin(X * 0.9 + t * 0.18 + pointer.x * 0.5) * 0.22 +
            Math.sin(z * 1.7 - t * 0.13) * 0.18 +
            Math.sin((X + z) * 0.6 + t * 0.08 + pointer.y * 0.5) * 0.12;
          const sx = w / 2 + (X * f) / z;
          if (sx < -6 || sx > w + 6) continue;
          const sy = horizon + ((1.25 - lift) * f) / z;
          if (sy > h + 6) continue;
          const k = Math.max(-1, Math.min(1, lift / 0.4));
          ctx.globalAlpha = 0.18 + 0.42 * near;
          ctx.fillStyle = k > 0.3 ? colors.yes : k < -0.3 ? colors.no : colors.ink;
          const s = 0.5 + 1.3 * near * (0.6 + 0.4 * Math.abs(k));
          ctx.beginPath();
          ctx.arc(sx, sy, s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    const loop = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const io = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (!entry.isIntersecting) return;
      resize();
      if (reduce) draw(start + 6000);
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
    <div ref={wrapRef} className="create-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} />
      <span data-probe="yes" style={{ color: "var(--yes)" }} hidden />
      <span data-probe="no" style={{ color: "var(--no)" }} hidden />
      <span data-probe="ink" style={{ color: "var(--line-strong)" }} hidden />
    </div>
  );
}
