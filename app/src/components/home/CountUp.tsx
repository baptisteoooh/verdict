"use client";
import { useEffect, useRef } from "react";

const fmt = (n: number, decimals: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/**
 * A figure that counts up once when it first scrolls into view. The final value is rendered on the
 * server, so it reads correctly without JavaScript, in captures and with reduced motion; the width
 * is reserved by an invisible copy so the line does not jitter while it counts.
 */
export function CountUp({ to, decimals = 0, duration = 900 }: { to: number; decimals?: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const final = fmt(to, decimals);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const k = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - k, 3);
          el.textContent = fmt(to * eased, decimals);
          if (k < 1) raf = requestAnimationFrame(tick);
        };
        el.textContent = fmt(0, decimals);
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, decimals, duration]);

  return (
    <span className="cu">
      <span className="cu-ghost" aria-hidden="true">
        {final}
      </span>
      <span ref={ref} className="cu-live">
        {final}
      </span>
    </span>
  );
}
