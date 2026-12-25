import React, { useEffect, useRef } from 'react';

/** Yangi yil mavsumi: 1-dekabrdan 14-yanvargacha (Toshkent vaqti) — TV dashboarddagi bezak bilan bir xil */
export function isNewYearSeason(now = new Date()): boolean {
  const d = new Date(now.getTime() + 5 * 3_600_000);
  return d.getUTCMonth() === 11 || (d.getUTCMonth() === 0 && d.getUTCDate() <= 14);
}

/** Butun ERP ustida yengil qor. Bosishlarga xalaqit bermaydi, oynalar (modal) ostida turadi, sahifa yashirin bo'lsa to'xtaydi. */
export const NewYearSnow: React.FC = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  const on = isNewYearSeason();

  useEffect(() => {
    const cv = ref.current;
    const c = cv?.getContext('2d');
    if (!cv || !c || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    let W = 0, H = 0, raf = 0, last = 0;
    type Flake = { x: number; y: number; r: number; v: number; w: number; a: number };
    let flakes: Flake[] = [];
    const size = () => {
      const k = Math.min(devicePixelRatio || 1, 2);
      W = innerWidth;
      H = innerHeight;
      cv.width = W * k;
      cv.height = H * k;
      c.setTransform(k, 0, 0, k, 0, 0);
      // Telefonda kamroq, katta ekranda ko'proq (ko'pi bilan 140)
      const n = Math.min(140, Math.round((W * H) / 11_000));
      flakes = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 1.6 + Math.random() * 3.4, v: 22 + Math.random() * 45, w: Math.random() * 6.28, a: 0.4 + Math.random() * 0.5 }));
    };
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (t - last < 30) return; // ~30 kadr — eski kompyuterlarni qiynamaydi
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      c.clearRect(0, 0, W, H);
      // Oq fonda oq qor ko'rinmaydi — yorug' mavzuda muzdek ko'k
      c.fillStyle = document.documentElement.classList.contains('dark') ? '#ffffff' : '#7fb2f5';
      for (const f of flakes) {
        f.y += f.v * dt;
        f.w += dt * 0.9;
        f.x += Math.sin(f.w) * 14 * dt;
        if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
        c.globalAlpha = f.a;
        c.beginPath();
        c.arc(f.x, f.y, f.r, 0, 6.283);
        c.fill();
      }
    };
    size();
    raf = requestAnimationFrame(frame);
    addEventListener('resize', size);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', size);
    };
  }, [on]);

  return on ? <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 h-full w-full print:hidden" /> : null;
};
