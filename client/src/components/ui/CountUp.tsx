import React, { useEffect, useRef, useState } from 'react';

/**
 * Formatlangan raqamni (masalan "37 247 850 UZS", "-1 200", "12") noldan sanab chiqaradi.
 * Faqat butun sonli matnga ishlaydi; kasr, sana yoki boshqa ko'rinishdagi qiymat o'zgarmasdan chiqadi.
 * Harakatni kamaytirish sozlamasi yoqilgan bo'lsa — darhol yakuniy qiymat.
 */
const PATTERN = /^(\D*?)(-?\d{1,3}(?:[   ]\d{3})*|-?\d+)(\s*[^\d.,]*)$/;

const reduceMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const group = (n: number, sep: string) => {
  const s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return n < 0 ? `-${s}` : s;
};

export const CountUp: React.FC<{ value: React.ReactNode; duration?: number }> = ({ value, duration = 900 }) => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  const match = text ? PATTERN.exec(text.trim()) : null;
  const target = match ? Number(match[2].replace(/[   ]/g, '')) : NaN;
  const sep = match && / /.test(match[2]) ? ' ' : ' ';
  const animate = match && Number.isFinite(target) && Math.abs(target) >= 10 && !reduceMotion();

  const [shown, setShown] = useState<number>(animate ? 0 : target);
  const fromRef = useRef(0);

  useEffect(() => {
    if (!animate) return;
    const from = fromRef.current;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(from + (target - from) * eased);
      setShown(cur);
      if (p < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      fromRef.current = target;
    };
  }, [target, animate, duration]);

  if (!animate || !match) return <>{value}</>;
  return (
    <span aria-label={text!}>
      <span aria-hidden="true">
        {match[1]}
        {group(shown, sep)}
        {match[3]}
      </span>
    </span>
  );
};
