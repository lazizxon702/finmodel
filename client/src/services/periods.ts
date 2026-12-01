import { useEffect, useState } from 'react';
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';

/**
 * Davrlar (oy) — klient yordamchilari (TZ 1-bosqich, 2-bo'lim; 01.12.2026):
 *   usePeriods()            — oylar holati (OPEN / REVIEW / CLOSED), bir marta yuklanadi va keshlanadi;
 *   installPeriodReasonRetry — server "PERIOD_REASON" qaytarsa (o'tgan, tekshiruvdagi oyga yozish) sabab so'raydi
 *                              va so'rovni sabab bilan qayta yuboradi. Qaror serverda — bu faqat qulaylik.
 */
export type PeriodStatus = 'OPEN' | 'REVIEW' | 'CLOSED';

export interface PeriodRow {
  ym: string;
  status: PeriodStatus;
  closedAt: string | null;
  isCurrent: boolean;
}

export interface PeriodsState {
  current: string;
  periods: PeriodRow[];
}

let cache: Promise<PeriodsState> | null = null;
const listeners = new Set<() => void>();

function load(): Promise<PeriodsState> {
  if (!cache) {
    cache = axios
      .get('/api/periods')
      .then((res) => res.data as PeriodsState)
      .catch((err) => {
        cache = null;
        throw err;
      });
  }
  return cache;
}

/** Davr yopilgandan keyin chaqiriladi — hamma joyda holat yangilanadi */
export function refreshPeriods() {
  cache = null;
  listeners.forEach((fn) => fn());
}

export function usePeriods(): PeriodsState | null {
  const [state, setState] = useState<PeriodsState | null>(null);
  useEffect(() => {
    let alive = true;
    const run = () =>
      load()
        .then((s) => alive && setState(s))
        .catch(() => undefined);
    run();
    listeners.add(run);
    return () => {
      alive = false;
      listeners.delete(run);
    };
  }, []);
  return state;
}

/** Yozuvi yo'q oy uchun ham holat (server qoidasi bilan bir xil: joriy — ochiq, o'tgan — tekshiruvda, eskisi — yopilgan) */
export function statusOf(state: PeriodsState | null, ym: string): PeriodStatus | null {
  if (!state) return null;
  const row = state.periods.find((p) => p.ym === ym);
  if (row) return row.status;
  if (ym >= state.current) return 'OPEN';
  return ym === shiftYm(state.current, -1) ? 'REVIEW' : 'CLOSED';
}

/**
 * Sana kiritish mumkin bo'lgan eng eski kun: yopilmagan (ochiq yoki tekshiruvdagi) eng eski oyning 1-sanasi.
 * Kalendar `min` uchun — yopilgan oy tanlanmaydi (qaror baribir serverda).
 */
export function minWritableYmd(state: PeriodsState | null): string | undefined {
  if (!state) return undefined;
  let ym = state.current;
  for (let i = 0; i < 36; i++) {
    const prev = shiftYm(ym, -1);
    if (statusOf(state, prev) === 'CLOSED') break;
    ym = prev;
  }
  return `${ym}-01`;
}

/** "2026-12", -1 → "2026-11" */
export function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Oyning oxirgi kuni: "2026-11" → "2026-11-30" */
export function lastDayOfYm(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

// Oy nomlari qo'lda: brauzerlarning ko'pida o'zbekcha (uz-Latn) oy nomi yo'q ("M12" chiqadi)
const MONTHS: Record<string, string[]> = {
  uz: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

/** "2026-11" → "Noyabr 2026" (til bo'yicha) */
export function monthLabel(ym: string, language: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${(MONTHS[language] || MONTHS.en)[(m || 1) - 1]} ${y}`;
}

type RetryConfig = InternalAxiosRequestConfig & { _periodRetried?: boolean };

/**
 * Server 400 + code "PERIOD_REASON" qaytarsa: foydalanuvchidan sabab so'raladi va so'rov
 * `periodReason` bilan bir marta qayta yuboriladi (POST/PUT — tanada, DELETE — query'da).
 */
export function installPeriodReasonRetry(): () => void {
  const id = axios.interceptors.response.use(undefined, async (error: AxiosError<{ error?: string; code?: string }>) => {
    const config = error.config as RetryConfig | undefined;
    const data = error.response?.data;
    if (!config || config._periodRetried || error.response?.status !== 400 || data?.code !== 'PERIOD_REASON') {
      return Promise.reject(error);
    }
    const reason = window.prompt(data.error || 'Sababini yozing')?.trim();
    if (!reason) return Promise.reject(error);
    config._periodRetried = true;
    if ((config.method || '').toLowerCase() === 'delete') {
      config.params = { ...(config.params || {}), periodReason: reason };
    } else {
      let body: unknown = config.data;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch {
          body = {};
        }
      }
      config.data = { ...((body as Record<string, unknown>) || {}), periodReason: reason };
    }
    return axios.request(config);
  });
  return () => axios.interceptors.response.eject(id);
}
