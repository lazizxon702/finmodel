import { personNameKey, tashkentClock, tashkentDayRange } from './calculation.service';

/**
 * TV dashboard (egasi, 24.12.2026): agentlar reytingi — bugun, shu hafta (dushanbadan) va shu oy (500 mln poygasi).
 * FAKTIK yechilgan limit (egasi, 24.12.2026): chek kiritilishi bilan qo'shiladi (tasdiq kutilmaydi), RAD ETILGANI ayriladi,
 * hamma provayder kiradi — ilova (Uzum, Hamroh ...) cheklari ham. Kunlar Asia/Tashkent bo'yicha.
 */
export const TV_MONTH_GOAL = 500_000_000;

export interface TvDealRow {
  id: string;
  /** Chek vaqti (kun va soat shundan olinadi) */
  at: Date;
  amount: number;
  storeName?: string | null;
  agent?: { id: string; name: string; agency: string } | null;
}

type TvAgentRef = NonNullable<TvDealRow['agent']>;
/**
 * Chek kimning reytingiga yoziladi: tanlangan operator; tanlanmagan bo'lsa — chekni kiritgan operator/agentning o'zi
 * (o'z agentligida shu ismli yozuv bo'lsa — o'shanga qo'shiladi). Admin/registrator kiritgan operatorsiz chek — faqat jamiga.
 */
export function tvAgentOf(
  agent: TvAgentRef | null,
  creator: { id: string; fullName: string; role: string; agency: string; agent: TvAgentRef | null } | null,
  known: TvAgentRef[]
): TvAgentRef | null {
  if (agent) return agent;
  if (!creator || !['OPERATOR', 'AGENT'].includes(creator.role)) return null;
  if (creator.agent) return creator.agent;
  // AGENT o'zi kiritgan chek: agentlik nomidagi yozuv — uning o'zi (login ismi "Shax", yozuvi "Shaxzod" bo'lsa ham ikki qatorga bo'linmaydi)
  const names = [creator.fullName, ...(creator.role === 'AGENT' ? [creator.agency] : [])].map(personNameKey);
  const same = creator.agency
    ? names.map((n) => known.find((a) => a.agency === creator.agency && personNameKey(a.name) === n)).find(Boolean)
    : undefined;
  return same || { id: `user:${creator.id}`, name: creator.fullName, agency: creator.agency };
}

const DAY = 86_400_000;
const at0 = (ymd: string) => tashkentDayRange(ymd).start!.getTime();
const ymdOf = (ms: number) => tashkentClock(new Date(ms)).ymd;
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** Kerakli davrlar: joriy kun/hafta/oy boshi va grafiklar uchun oldingi 4 hafta, 4 oy */
export function tvPeriods(now: Date) {
  const { ymd, weekday } = tashkentClock(now);
  const day = at0(ymd);
  const week = day - (weekday - 1) * DAY;
  const ym = ymd.slice(0, 7);
  const months = [-4, -3, -2, -1, 0].map((n) => at0(`${shiftMonth(ym, n)}-01`));
  return { ymd, ym, day, week, months, from: new Date(Math.min(months[0], week - 28 * DAY)) };
}

export function buildTvLeaderboard(rows: TvDealRow[], now: Date) {
  const p = tvPeriods(now);
  const t = now.getTime();
  const deals = rows.map((r) => ({ ...r, ms: r.at.getTime(), amount: Number(r.amount) || 0 }));
  // Vaqti hozirdan keyin bo'lgan bugungi chek (kun o'rtasi belgisi) ham bugunga kiradi — kun oxirigacha olinadi
  const dayEnd = p.day + DAY;
  const between = (from: number, to: number) => deals.filter((d) => d.ms >= from && d.ms < to);
  const total = (list: { amount: number }[]) => Math.round(list.reduce((s, d) => s + d.amount, 0));

  const today = between(p.day, dayEnd);
  const week = between(p.week, dayEnd);
  const month = between(p.months[4], dayEnd);

  const agents = new Map<string, { id: string; name: string; agency: string; today: number; todayCount: number; week: number; month: number }>();
  for (const d of deals) {
    if (!d.agent || d.ms >= dayEnd || d.ms < Math.min(p.week, p.months[4])) continue;
    const a = agents.get(d.agent.id) || { ...d.agent, today: 0, todayCount: 0, week: 0, month: 0 };
    if (d.ms >= p.day) {
      a.today += d.amount;
      a.todayCount++;
    }
    if (d.ms >= p.week) a.week += d.amount;
    if (d.ms >= p.months[4]) a.month += d.amount;
    agents.set(d.agent.id, a);
  }

  const hours = Array(24).fill(0);
  for (const d of today) hours[Math.floor(tashkentClock(d.at).minutes / 60)] += d.amount;

  const days = [6, 5, 4, 3, 2, 1, 0].map((n) => between(p.day - n * DAY, p.day - (n - 1) * DAY));
  const prevMonthEnd = Math.min(p.months[3] + (t - p.months[4]), p.months[4]);

  return {
    now: now.toISOString(),
    ymd: p.ymd,
    ym: p.ym,
    weekStart: ymdOf(p.week),
    goal: TV_MONTH_GOAL,
    today: { total: total(today), count: today.length, prev: total(between(p.day - DAY, t - DAY)) },
    // Oldingi hafta/oy — xuddi shu vaqtgacha bo'lgan qismi bilan solishtiriladi
    week: { total: total(week), prev: total(between(p.week - 7 * DAY, t - 7 * DAY)) },
    month: { total: total(month), prev: total(between(p.months[3], prevMonthEnd)) },
    charts: {
      days: days.map(total),
      counts: days.map((l) => l.length),
      weeks: [4, 3, 2, 1, 0].map((n) => total(between(p.week - n * 7 * DAY, p.week - (n - 1) * 7 * DAY))),
      months: p.months.map((from, i) => total(between(from, p.months[i + 1] ?? dayEnd))),
    },
    hours: hours.map((v) => Math.round(v)),
    agents: [...agents.values()].map((a) => ({ ...a, today: Math.round(a.today), week: Math.round(a.week), month: Math.round(a.month) })),
    feed: deals
      .filter((d) => d.agent && d.ms < dayEnd)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 4)
      .map((d) => ({ id: d.id, name: d.agent!.name, agentId: d.agent!.id, agency: d.agent!.agency, amount: d.amount, at: d.at.toISOString(), store: d.storeName || '' })),
  };
}
