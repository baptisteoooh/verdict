"use client";
import { useEffect, useRef } from "react";

type Colors = { yes: string; no: string; yesBack: string; noBack: string };

const smooth = (a: number, b: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/**
 * Two slowly twisting bands, one per side of a market, that merge into one line on the right:
 * the market settles. Colours come from the YES and NO tokens; the drawing pauses off screen and
 * stays still when the visitor asks for reduced motion.
 */
export function HeroRibbons({ className }: { className?: string }) {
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
    const read = (): Colors => ({ yes: color("yes"), no: color("no"), yesBack: color("yes-back"), noBack: color("no-back") });

    let w = 0;
    let h = 0;
    const resize = () => {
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

    const draw = (now: number) => {
      if (frame++ % 60 === 0) colors = read();
      pointer.x += (target.x - pointer.x) * 0.02;
      pointer.y += (target.y - pointer.y) * 0.02;
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      const bands = [
        { front: colors.no, back: colors.noBack, phase: Math.PI * 0.85, side: 1 },
        { front: colors.yes, back: colors.yesBack, phase: 0, side: -1 },
      ];
      const step = 5;
      for (const band of bands) {
        let prev: [number, number, number] | null = null;
        for (let x = -step; x <= w + step; x += step) {
          const u = x / Math.max(1, w);
          const settle = smooth(0.5, 0.92, u);
          const amp = h * 0.2 * (1 - settle * 0.96);
          const base = h * 0.5 + band.side * h * 0.1 * (1 - settle);
          const wave =
            Math.sin(u * 5.2 + t * 0.22 + band.phase + pointer.x * 0.4) * (0.65 + 0.35 * Math.sin(u * 2.1 - t * 0.12));
          const y = base + amp * wave + pointer.y * 8 * (1 - settle);
          const twist = Math.cos(u * 7.5 - t * 0.3 + band.phase);
          const half = h * 0.075 * (0.1 + 0.9 * Math.abs(twist)) * (1 - settle * 0.85);
          if (prev) {
            const [px, py, ph] = prev;
            ctx.fillStyle = twist > 0 ? band.front : band.back;
            ctx.beginPath();
            ctx.moveTo(px, py - ph);
            ctx.lineTo(x + 0.6, y - half);
            ctx.lineTo(x + 0.6, y + half);
            ctx.lineTo(px, py + ph);
            ctx.closePath();
            ctx.fill();
          }
          prev = [x, y, half];
        }
      }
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
    <div ref={wrapRef} className={`hero-ribbons ${className ?? ""}`} aria-hidden="true">
      <canvas ref={canvasRef} />
      <span data-probe="yes" style={{ color: "var(--yes)" }} hidden />
      <span data-probe="no" style={{ color: "var(--no)" }} hidden />
      <span data-probe="yes-back" style={{ color: "color-mix(in oklch, var(--yes) 50%, var(--bg))" }} hidden />
      <span data-probe="no-back" style={{ color: "color-mix(in oklch, var(--no) 50%, var(--bg))" }} hidden />
    </div>
  );
}
