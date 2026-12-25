import axios from 'axios';

/**
 * Qurilmani bloklash (egasi, 25.12.2026): blokda butun sayt shu brauzerda yopiladi, faqat ADMIN login/paroli ochadi.
 * Kirish tokeni qurilmadan O'CHIRILADI, o'rniga server bergan "muhr" qoladi — shuning uchun sahifani yangilash ham, brauzer
 * xotirasini titkilash ham ma'lumotni ochmaydi (tokensiz server hech narsa bermaydi).
 */
const KEY = 'device_lock';
interface LockState { seal: string; back: string }

export function readDeviceLock(): LockState | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

/** Server muhr bermasa (aloqa yo'q) — xato otadi va qurilma bloklanmaydi */
export async function lockDevice(): Promise<void> {
  const { data } = await axios.post<{ seal: string }>('/api/tv/lock', {}, { timeout: 20_000 });
  localStorage.setItem(KEY, JSON.stringify({ seal: data.seal, back: window.location.pathname + window.location.search }));
  localStorage.removeItem('token');
  localStorage.removeItem('finmodel_user');
  // To'liq qayta yuklash: xotirada qolgan raqamlar va token ham yo'qoladi
  window.location.reload();
}

export async function unlockDevice(username: string, password: string): Promise<void> {
  const lock = readDeviceLock();
  const { data } = await axios.post<{ token: string | null }>(
    '/api/tv/unlock',
    { username, password, seal: lock?.seal },
    { baseURL: import.meta.env.VITE_API_URL || undefined, timeout: 20_000 }
  );
  if (data.token) localStorage.setItem('token', data.token);
  localStorage.removeItem(KEY);
  window.location.replace(data.token ? lock?.back || '/' : '/login');
}

/** Boshqa oynada bloklansa/ochilsa — shu oyna ham yangilanadi */
export function watchDeviceLock(): () => void {
  const on = (e: StorageEvent) => {
    if (e.key === KEY) window.location.reload();
  };
  window.addEventListener('storage', on);
  return () => window.removeEventListener('storage', on);
}
