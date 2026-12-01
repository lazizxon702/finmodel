import type { Request } from 'express';

/**
 * So'rov yuborilgan IP manzil. Server proksi (Vercel) ortida turadi: haqiqiy manzil platforma qo'yadigan
 * `x-real-ip` / `x-forwarded-for` sarlavhasida keladi; lokalda — to'g'ridan-to'g'ri ulanish manzili.
 * "::ffff:1.2.3.4" ko'rinishi oddiy IPv4 ga keltiriladi.
 */
export function clientIp(req: Request): string {
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v || '').split(',')[0].trim();
  const ip = pick(req.headers['x-real-ip']) || pick(req.headers['x-forwarded-for']) || req.ip || req.socket?.remoteAddress || '';
  return ip.replace(/^::ffff:/, '');
}
