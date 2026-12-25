import markup from './board.html?raw';

/** GET /api/tv/leaderboard javobi */
export interface TvAgent { id: string; name: string; agency: string; today: number; todayCount: number; week: number; month: number }
export interface TvData {
  now: string; ymd: string; ym: string; weekStart: string; goal: number;
  today: { total: number; count: number; prev: number };
  week: { total: number; prev: number };
  month: { total: number; prev: number };
  charts: { days: number[]; counts: number[]; weeks: number[]; months: number[] };
  hours: number[];
  agents: TvAgent[];
  feed: { id: string; name: string; agentId: string; agency: string; amount: number; at: string; store: string }[];
}

interface Options {
  demo: boolean;
  load: () => Promise<TvData>;
  /** Qurilmani bloklash; xato bo'lsa (aloqa yo'q) qurilma ochiq qoladi va tugmada aytiladi */
  onLock: () => Promise<void>;
  exitLabel: string;
  onExit: () => void;
}

const COL = ['#ffcf5c', '#7cc8ff', '#ff8f70', '#b79cff', '#5fe0b0', '#ffa3c7', '#9fe870', '#ffd59a', '#8ab4ff', '#ff9a5a', '#7ee0e0', '#e6c6ff', '#c8d36a', '#ffb4a8'];
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
const REFRESH_MS = 10_000;
const CELEBRATE_MS = 14_000;
const FONTS = 'https://fonts.googleapis.com/css2?family=Unbounded:wght@600;700;800&family=Manrope:wght@500;600;700;800&display=swap';

const fmt = (v: number) => Math.round(v).toLocaleString('ru-RU').replace(/[\u00a0\u202f,]/g, ' ');
const mln = (v: number) => (v / 1e6).toFixed(1).replace('.', ',');
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const ini = (n: string) => n.replace(/[^\p{L}]/gu, '').slice(0, 2).toUpperCase();
const colorOf = (id: string) => COL[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COL.length];
const av = (a: { id: string; name: string }) => `<div class="av" style="background:${colorOf(a.id)}">${esc(ini(a.name))}</div>`;
/** Toshkent vaqti (televizorning o'z soat mintaqasiga bog'liq emas) — UTC getter'lari bilan o'qiladi */
const tashkent = (d: Date) => new Date(d.getTime() + 5 * 3_600_000);
const p2 = (n: number) => String(n).padStart(2, '0');
const hm = (iso: string) => { const d = tashkent(new Date(iso)); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
const dm = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}`;

/** Doskani host elementga o'rnatadi; qaytgan funksiya hammasini to'xtatadi */
export function mountTvBoard(host: HTMLElement, opts: Options): () => void {
  if (!document.querySelector('link[data-tv-fonts]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = FONTS;
    l.dataset.tvFonts = '1';
    document.head.appendChild(l);
  }
  // Shadow DOM: dashboard uslublari ilovaning uslublari bilan aralashmaydi
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
  root.innerHTML = markup;
  const $ = <T extends Element = HTMLElement>(id: string) => root.getElementById(id) as unknown as T;
  let stopped = false;
  const stops: (() => void)[] = [];
  const every = (fn: () => void, ms: number) => { const id = window.setInterval(fn, ms); stops.push(() => clearInterval(id)); };

  const fit = () => {
    const s = Math.min(innerWidth / 1920, innerHeight / 1080);
    $('stage').style.transform = `translate(${(innerWidth - 1920 * s) / 2}px,${(innerHeight - 1080 * s) / 2}px) scale(${s})`;
  };
  addEventListener('resize', fit);
  stops.push(() => removeEventListener('resize', fit));

  // ───────── O'rin o'zgarishi: tartib oxirgi marta o'zgargandagi farq ko'rsatiladi ─────────
  const track = () => {
    let last: string[] = [];
    let base: string[] = [];
    let period = '';
    return (ids: string[], key: string) => {
      if (key !== period) { period = key; last = ids; base = ids; }
      else if (ids.join() !== last.join()) { base = last; last = ids; }
      return (id: string, pos: number) => {
        const was = base.indexOf(id);
        const d = was < 0 ? 0 : was - pos;
        return d > 0 ? `<div class="ch u">▲${d}</div>` : d < 0 ? `<div class="ch d">▼${-d}</div>` : '<div class="ch z">•</div>';
      };
    };
  };
  const trackDay = track();
  const trackWeek = track();

  function spark(id: string, vals: number[], col: string) {
    const svg = $<SVGElement>(id);
    const max = Math.max(...vals), min = Math.min(...vals) * 0.85, n = vals.length - 1;
    const pts = vals.map((v, i) => [(i / n) * 300, 92 - ((v - min) / (max - min || 1)) * 70]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    svg.innerHTML = `<defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".45"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs><path d="${d} L300 100 L0 100Z" fill="url(#g${id})"/><path d="${d}" fill="none" stroke="${col}" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  }
  const pill = (cur: number, prev: number) => {
    if (prev <= 0) return '';
    const d = ((cur - prev) / prev) * 100;
    return `<span class="pill ${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1).replace('.', ',')}%</span> `;
  };
  const rank = (list: TvAgent[], k: 'today' | 'week' | 'month') => list.filter((a) => a[k] > 0).sort((a, b) => b[k] - a[k]);
  const empty = (text: string) => `<div class="empty">${text}</div>`;

  let lastFeed: string | null = null; // oxirgi chek vaqti (rad etilib yo'qolgan chek "yangi" deb yonmasin)
  function draw(d: TvData) {
    const mName = MONTHS[Number(d.ym.slice(5, 7)) - 1];
    const prevName = MONTHS[(Number(d.ym.slice(5, 7)) + 10) % 12];
    const year = Number(d.ym.slice(0, 4));
    $('mon').textContent = `${mName[0].toUpperCase()}${mName.slice(1)} ${year}`;
    $('wk').textContent = `${dm(d.weekStart)} – ${dm(d.ymd)} hafta`;
    $('wRange').textContent = `${dm(d.weekStart)} – ${dm(d.ymd)}`;
    $('mRange').textContent = `1–${new Date(Date.UTC(year, Number(d.ym.slice(5, 7)), 0)).getUTCDate()} ${mName}`;

    const day = rank(d.agents, 'today');
    $('kT').innerHTML = fmt(d.today.total) + "<small>so'm</small>";
    $('kTs').innerHTML = `${pill(d.today.total, d.today.prev)}kecha shu vaqtgacha ${mln(d.today.prev)} mln`;
    $('kTc').textContent = `${day.length} ta agent`;
    $('kW').innerHTML = mln(d.week.total) + '<small>mln</small>';
    $('kWs').innerHTML = `${pill(d.week.total, d.week.prev)}o'tgan haftaga nisbatan`;
    $('kM').innerHTML = mln(d.month.total) + '<small>mln</small>';
    $('kMs').innerHTML = `${pill(d.month.total, d.month.prev)}${prevName}ga nisbatan`;
    $('kD').innerHTML = d.today.count + '<small>ta</small>';
    $('kDs').textContent = d.today.count ? `o'rtacha chek ${mln(d.today.total / d.today.count)} mln` : "hali chek yo'q";
    spark('spT', d.charts.days, '#ffffff');
    spark('spW', d.charts.weeks, '#7cc8ff');
    spark('spM', d.charts.months, '#ffcf5c');
    spark('spD', d.charts.counts, '#ff8f70');

    const chDay = trackDay(day.map((a) => a.id), d.ymd);
    const pc = [['p2', 'var(--silver)', 2], ['p1', 'var(--gold)', 1], ['p3', 'var(--bronze)', 3]] as const;
    $('pod').innerHTML = day.length
      ? pc.map(([cls, rc, place]) => {
          const a = day[place - 1];
          return a
            ? `<div class="pc ${cls}" style="--rc:${rc}"><div class="md">${place}</div>${av(a)}<div class="nm">${esc(a.name)}</div><div class="ag">${esc(a.agency)}</div><div class="am">${fmt(a.today)}</div><div class="ct">${a.todayCount} ta bitim</div></div>`
            : '<div></div>';
        }).join('')
      : '';
    $('pod').hidden = !day.length;
    $('bT').innerHTML = day.length
      ? day.slice(3, 6).map((a, k) => `<div class="r" data-i="${esc(a.id)}"><div class="pl">${k + 4}</div>${av(a)}<div class="nm">${esc(a.name)}<small>${a.todayCount} ta</small></div><div class="am">${fmt(a.today)}</div>${chDay(a.id, k + 3)}<div class="bar" style="width:${((a.today / day[0].today) * 100).toFixed(1)}%"></div></div>`).join('')
      : empty("Bugun hali chek yo'q");

    const week = rank(d.agents, 'week');
    const chWeek = trackWeek(week.map((a) => a.id), d.weekStart);
    $('bW').innerHTML = week.length
      ? week.slice(0, 6).map((a, k) => `<div class="r" data-i="${esc(a.id)}"><div class="pl">${k + 1}</div>${av(a)}<div class="nm">${esc(a.name)}<small>${esc(a.agency)}</small></div><div class="am">${mln(a.week)} mln</div>${chWeek(a.id, k)}<div class="bar" style="width:${((a.week / week[0].week) * 100).toFixed(1)}%"></div></div>`).join('')
      : empty("Bu hafta hali chek yo'q");

    const month = rank(d.agents, 'month');
    $('bM').innerHTML = month.length
      ? month.slice(0, 6).map((a, k) => {
          const ok = a.month >= d.goal, pct = (a.month / d.goal) * 100;
          return `<div class="r ${ok ? 'ok' : ''}"><div class="pl">${k + 1}</div>${av(a)}<div class="nm">${esc(a.name)}${ok ? '<span class="badge">500+</span>' : `<span class="pct">${Math.floor(pct)}%</span>`}</div><div class="am">${mln(a.month)} mln</div><div class="tr"><i style="width:${Math.min(100, pct).toFixed(1)}%"></i></div></div>`;
        }).join('')
      : empty("Bu oy hali chek yo'q");
    $('tCnt').textContent = `${d.today.count} ta bitim`;
    drawHours(d);

    const top = d.feed[0];
    const isNew = !!top && lastFeed !== null && top.at > lastFeed;
    $('fl').innerHTML = d.feed.length
      ? d.feed.slice(0, 4).map((f, k) => `<div class="fi ${isNew && !k ? 'new' : ''}">${av({ id: f.agentId, name: f.name })}<div><b>${esc(f.name)}</b><span>${hm(f.at)} · ${esc(f.store)}</span></div><div class="am">+${mln(f.amount)}</div></div>`).join('')
      : empty("Hali chek yo'q");
    if (isNew) root.querySelectorAll(`[data-i="${CSS.escape(top.agentId)}"]`).forEach((el) => el.classList.add('flash'));
    lastFeed = top ? top.at : '';
    checkGoals(d);
  }

  function drawHours(d: TvData) {
    const now = tashkent(new Date(d.now)).getUTCHours(), a = 8, b = 22;
    const vs = d.hours.slice(a, b + 1);
    // Ish vaqtidan tashqaridagi cheklar chetki soatlarga qo'shiladi — grafik jami bilan mos bo'lsin
    vs[0] += d.hours.slice(0, a).reduce((s, v) => s + v, 0);
    vs[vs.length - 1] += d.hours.slice(b + 1).reduce((s, v) => s + v, 0);
    const max = Math.max(...vs), n = vs.length - 1;
    const pts = vs.map((v, i) => [20 + (i / n) * 700, 96 - (v / (max || 1)) * 80]);
    let path = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2;
      path += ` C${cx} ${y0} ${cx} ${y1} ${x1} ${y1}`;
    }
    $('peak').textContent = max > 0 ? `${vs.indexOf(max) + a}:00 · ${mln(max)} mln` : '—';
    const ni = Math.min(Math.max(now - a, 0), n);
    $<SVGElement>('hc').innerHTML = `<defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f7bff" stop-opacity=".55"/><stop offset="1" stop-color="#2f7bff" stop-opacity="0"/></linearGradient></defs>
  <path d="${path} L720 100 L20 100Z" fill="url(#hg)"/><path d="${path}" fill="none" stroke="#5fb0ff" stroke-width="3" vector-effect="non-scaling-stroke"/>
  ${pts.map((p, i) => `<text x="${p[0]}" y="109" fill="#8e93a3" font-size="12" text-anchor="middle" font-family="Manrope">${i + a}</text>`).join('')}
  <circle cx="${pts[ni][0]}" cy="${pts[ni][1]}" r="5" fill="#fff" stroke="#2f7bff" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
  }

  function clock() {
    const d = tashkent(new Date());
    $('clock').textContent = `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
    $('date').innerHTML = `${WEEKDAYS[d.getUTCDay()]}<br>${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
    // Yangi yil bezagi: 1-dekabrdan 14-yanvargacha
    const m = d.getUTCMonth(), day = d.getUTCDate();
    const season = m === 11 || (m === 0 && day <= 14);
    $('ny').hidden = !season;
    $('lightsBox').hidden = !season;
    $('snow').hidden = !season;
    $('santa').style.display = season ? '' : 'none';
    $('nyd').textContent = m === 11 ? `${d.getUTCFullYear() + 1}-yilgacha ${32 - day} kun` : '';
  }

  // ───────── Ovoz: brauzer birinchi bosishsiz ovoz chiqarmaydi ─────────
  let ac: AudioContext | null = null;
  let snd = false;
  try { snd = localStorage.getItem('tv_sound') === '1'; } catch { /* yopiq bo'lishi mumkin */ }
  const sndLabel = () => {
    const ready = snd && ac?.state === 'running';
    $('snd').querySelector('span')!.textContent = ready ? 'Ovoz yoqilgan' : 'Ovozni yoqish';
    $('snd').setAttribute('aria-pressed', String(ready));
  };
  const unlock = async () => {
    ac = ac || new (window.AudioContext || (window as any).webkitAudioContext)();
    await ac.resume();
    sndLabel();
  };
  $('snd').onclick = async (e) => {
    e.stopPropagation();
    try {
      snd = !(snd && ac?.state === 'running');
      try { localStorage.setItem('tv_sound', snd ? '1' : '0'); } catch { /* */ }
      await unlock();
    } catch { /* ovoz yo'q */ }
  };
  // Ovoz avval yoqilgan bo'lsa — sahifa qayta ochilganda istalgan bosish uni tiklaydi
  const firstTouch = () => { if (snd) unlock().catch(() => undefined); };
  addEventListener('pointerdown', firstTouch, { once: true });
  stops.push(() => { removeEventListener('pointerdown', firstTouch); ac?.close().catch(() => undefined); });
  sndLabel();

  function fanfare() {
    if (!snd || !ac || ac.state !== 'running') return;
    const c = ac, t0 = c.currentTime + 0.05;
    [[392, 0, 0.18], [523.25, 0.18, 0.18], [659.25, 0.36, 0.18], [783.99, 0.54, 0.5], [659.25, 1.04, 0.16], [783.99, 1.2, 1.4]].forEach(([f, t, len]) => {
      [1, 2].forEach((m, k) => {
        const o = c.createOscillator(), g = c.createGain();
        o.type = k ? 'triangle' : 'sawtooth';
        o.frequency.value = f * m;
        g.gain.setValueAtTime(0, t0 + t);
        g.gain.linearRampToValueAtTime(k ? 0.06 : 0.12, t0 + t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + t + len + 0.25);
        o.connect(g).connect(c.destination);
        o.start(t0 + t);
        o.stop(t0 + t + len + 0.3);
      });
    });
    for (let k = 0; k < 7; k++) {
      const L = Math.floor(c.sampleRate * 0.4), b = c.createBuffer(1, L, c.sampleRate), data = b.getChannelData(0);
      for (let j = 0; j < L; j++) data[j] = (Math.random() * 2 - 1) * (1 - j / L) ** 4;
      const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 600 + k * 300;
      s.buffer = b;
      g.gain.value = 0.35;
      s.connect(f).connect(g).connect(c.destination);
      s.start(t0 + 1.6 + k * 0.28);
    }
  }

  let confettiRaf = 0;
  function confetti() {
    const cv = $<HTMLCanvasElement>('cv'), c = cv.getContext('2d')!, W = (cv.width = innerWidth), H = (cv.height = innerHeight);
    const col = ['#2f7bff', '#ffcf5c', '#8fe1ff', '#ffffff', '#5fe0b0', '#b9d4ff'];
    const P: any[] = [];
    for (let k = 0; k < 260; k++) P.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.6, vx: -1 + Math.random() * 2, vy: 2 + Math.random() * 4, r: 6 + Math.random() * 8, a: Math.random() * 6, va: -0.15 + Math.random() * 0.3, c: col[k % 6] });
    for (let b = 0; b < 4; b++) {
      const x = W * (0.18 + b * 0.21), y = H * (0.25 + (b % 2) * 0.12);
      for (let k = 0; k < 60; k++) {
        const an = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 10;
        P.push({ x, y, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, r: 3 + Math.random() * 4, a: 0, va: 0, c: col[k % 6], l: 70 + Math.random() * 50, d: 30 + b * 25, spark: 1 });
      }
    }
    cancelAnimationFrame(confettiRaf);
    let f = 0;
    const step = () => {
      f++;
      c.clearRect(0, 0, W, H);
      for (const p of P) {
        if (p.d > 0) { p.d--; continue; }
        if (p.spark) {
          if (p.l <= 0) continue;
          p.l--; p.vy += 0.12; p.vx *= 0.98; c.globalAlpha = Math.min(1, p.l / 30);
        } else { p.a += p.va; p.vx += Math.sin(f / 30 + p.r) * 0.03; c.globalAlpha = 1; }
        p.x += p.vx; p.y += p.vy;
        c.save(); c.translate(p.x, p.y); c.rotate(p.a); c.fillStyle = p.c; c.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); c.restore();
      }
      if (f < 720) confettiRaf = requestAnimationFrame(step);
      else c.clearRect(0, 0, W, H);
    };
    step();
  }
  stops.push(() => cancelAnimationFrame(confettiRaf));

  // ───────── 500 mln tabrigi: har agentga oyda BIR marta (shu televizorda saqlanadi) ─────────
  const queue: { a: TvAgent; ym: string }[] = [];
  let celTimer = 0;
  function next() {
    clearTimeout(celTimer);
    const q = queue.shift();
    $('cel').classList.toggle('on', !!q);
    if (!q) { celTimer = 0; return; }
    $('cAv').textContent = ini(q.a.name);
    $('cName').textContent = q.a.name;
    $('cSub').textContent = `${q.a.agency ? q.a.agency + ' agentligi · ' : ''}${MONTHS[Number(q.ym.slice(5, 7)) - 1]}da ${fmt(q.a.month)} so'm limit yechdi`;
    confetti();
    fanfare();
    celTimer = window.setTimeout(next, CELEBRATE_MS);
  }
  function celebrate(a: TvAgent, ym: string) {
    queue.push({ a, ym });
    if (!celTimer) next();
  }
  stops.push(() => clearTimeout(celTimer));
  $('cel').onclick = next;

  let seen: { ym: string; ids: string[] } | null = null;
  function checkGoals(d: TvData) {
    const key = 'tv_celebrated';
    if (!seen && !opts.demo) {
      try { seen = JSON.parse(localStorage.getItem(key) || 'null'); } catch { seen = null; }
    }
    const over = d.agents.filter((a) => a.month >= d.goal);
    // Televizor birinchi marta ochilsa — avval oshganlar tabriksiz belgilanadi; oy almashsa ro'yxat bo'shdan boshlanadi
    const fresh = !seen ? [] : over.filter((a) => seen!.ym !== d.ym || !seen!.ids.includes(a.id));
    seen = { ym: d.ym, ids: [...new Set([...(seen?.ym === d.ym ? seen.ids : []), ...over.map((a) => a.id)])] };
    if (!opts.demo) try { localStorage.setItem(key, JSON.stringify(seen)); } catch { /* */ }
    fresh.forEach((a) => celebrate(a, d.ym));
  }

  // ───────── Qor va Qorbobo ─────────
  {
    const C = ['#ffcf5c', '#5fb0ff', '#ffffff', '#5fe0b0', '#8fe1ff'];
    let h = '<path d="M0 6 ' + Array.from({ length: 48 }, (_, i) => `Q${i * 40 + 20} 26 ${i * 40 + 40} 6`).join(' ') + '" stroke="#34405c" stroke-width="2" fill="none"/>';
    for (let i = 0; i < 48; i++) h += `<circle cx="${i * 40 + 20}" cy="19" r="5.5" fill="${C[i % 5]}" style="animation-delay:${-(i % 7) * 0.23}s;filter:drop-shadow(0 0 6px ${C[i % 5]})"/>`;
    $<SVGElement>('lights').innerHTML = h;
  }
  const sx = $<HTMLCanvasElement>('snow').getContext('2d')!;
  const flakes: any[] = Array.from({ length: 170 }, () => ({ x: Math.random() * 1920, y: Math.random() * 1080, r: 0.8 + Math.random() * 3.2, v: 0.4 + Math.random() * 1.3, w: Math.random() * 6.28, a: 0.35 + Math.random() * 0.55 }));
  const sa = $<SVGElement>('santa');
  let st = 0, run = false, snowRaf = 0;
  function frame(t: number) {
    snowRaf = requestAnimationFrame(frame);
    if ($('snow').hidden) return;
    sx.clearRect(0, 0, 1920, 1080);
    sx.fillStyle = '#fff';
    for (let k = flakes.length - 1; k >= 0; k--) {
      const f = flakes[k];
      f.y += f.v; f.w += 0.012; f.x += Math.sin(f.w) * 0.6;
      if (f.life != null && --f.life <= 0) { flakes.splice(k, 1); continue; }
      if (f.y > 1085) { f.y = -6; f.x = Math.random() * 1920; }
      sx.globalAlpha = f.life != null ? Math.min(1, f.life / 40) : f.a;
      sx.beginPath(); sx.arc(f.x, f.y, f.r, 0, 6.283); sx.fill();
    }
    if (!run && t - st > 45000) { run = true; st = t; }
    if (run) {
      const p = (t - st) / 16000;
      if (p >= 1) { run = false; st = t; sa.style.opacity = '0'; }
      else {
        const x = -340 + p * 2300, y = 4 + Math.sin(p * Math.PI * 2) * 16;
        sa.style.opacity = '1';
        sa.style.transform = `translate(${x}px,${y}px) rotate(${(Math.cos(p * Math.PI * 2) * -4).toFixed(2)}deg)`;
        for (let k = 0; k < 2; k++) flakes.push({ x: x + 30 + Math.random() * 10, y: y + 78 + Math.random() * 6, r: 0.8 + Math.random() * 1.6, v: 0.3 + Math.random() * 0.5, w: Math.random() * 6, life: 60 + Math.random() * 40 });
      }
    }
  }
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) snowRaf = requestAnimationFrame((t) => { st = t - 42000; frame(t); });
  stops.push(() => cancelAnimationFrame(snowRaf));

  // ───────── Yuklash ─────────
  let last: TvData | null = null;
  let busy = false;
  async function refresh() {
    if (busy || stopped) return;
    busy = true;
    try {
      const d = await opts.load();
      if (stopped) return;
      last = d;
      draw(d);
      $('live').textContent = opts.demo ? 'Namuna' : 'Jonli · ERP';
      $('dot').classList.remove('off');
    } catch {
      if (stopped) return;
      // Oxirgi raqamlar ekranda qoladi, lekin eskirgani ko'rinib turadi
      $('live').textContent = last ? `Aloqa yo'q · ${hm(last.now)} holati` : "Aloqa yo'q";
      $('dot').classList.add('off');
    } finally {
      busy = false;
    }
  }

  $('sample').hidden = !opts.demo;
  $('test').hidden = !opts.demo;
  $('test').onclick = () => { const a = last && rank(last.agents, 'month')[0]; if (a && last) celebrate({ ...a, month: Math.max(a.month, 501_245_000) }, last.ym); };
  $('lock').onclick = async () => {
    const b = $<HTMLButtonElement>('lock'), label = b.querySelector('span')!;
    b.disabled = true;
    label.textContent = 'Bloklanmoqda…';
    try {
      await opts.onLock();
    } catch {
      if (stopped) return;
      b.disabled = false;
      label.textContent = "Bloklanmadi — aloqa yo'q";
      window.setTimeout(() => { if (!stopped) label.textContent = 'Bloklash'; }, 5000);
    }
  };
  $('exit').textContent = opts.exitLabel;
  $('exit').onclick = opts.onExit;
  fit();
  clock();
  refresh();
  every(clock, 1000);
  every(refresh, opts.demo ? 6000 : REFRESH_MS);
  // Internet qaytganda yoki sahifa yana ko'ringanda navbatdagi 10 soniya kutilmaydi
  const wake = () => { if (!document.hidden) refresh(); };
  addEventListener('online', wake);
  document.addEventListener('visibilitychange', wake);
  stops.push(() => { removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); });
  return () => { stopped = true; stops.forEach((f) => f()); };
}

/** /tv?demo=1 — namuna ma'lumot (serverga so'rov yo'q) */
export function demoLoader(): () => Promise<TvData> {
  const names = [['Iroda', 'Jahongir'], ['Sevinch', 'Jahongir'], ['Gulnur', 'Jahongir'], ['Muyassar', 'Jahongir'], ['Nazokat', 'Jahongir'], ['Shaxzoda', 'Jahongir'], ["Go'zal", 'Davlatbek'], ['Farida', 'Farida'], ['Shaxzod', 'Shaxzod']];
  const M = [487.4, 452.1, 398.6, 371.2, 305.9, 288.4, 162, 120.4, 98.2], W = [96.2, 88.4, 71.9, 80.3, 55, 48.7, 28.4, 19.6, 15.1], T = [18.4, 24.9, 12.7, 15.3, 8.6, 11.2, 7.3, 2.7, 0], TC = [3, 4, 2, 3, 2, 2, 2, 1, 0];
  const agents: TvAgent[] = names.map(([name, agency], i) => ({ id: `demo${i}`, name, agency, today: T[i] * 1e6, todayCount: TC[i], week: W[i] * 1e6, month: M[i] * 1e6 }));
  const hours = Array(24).fill(0);
  [4.2, 11.3, 16.8, 22.4, 19.1, 24.6].forEach((v, i) => (hours[9 + i] = v * 1e6));
  const stores = ['Media park Gorkiy', "Marg'ilon Media park", 'Novza RB', 'Alif RB'];
  const feed: TvData['feed'] = [];
  let n = 0;
  const add = () => {
    const i = Math.floor(Math.random() ** 2 * agents.length), a = agents[i], amount = [2_745_000, 4_900_000, 6_444_000, 9_799_000, 14_666_000][n % 5];
    a.today += amount; a.week += amount; a.month += amount; a.todayCount++;
    hours[tashkent(new Date()).getUTCHours()] += amount;
    feed.unshift({ id: `d${n++}`, name: a.name, agentId: a.id, agency: a.agency, amount, at: new Date().toISOString(), store: stores[n % 4] });
  };
  for (let k = 0; k < 4; k++) add();
  let first = true;
  return async () => {
    if (!first) add();
    first = false;
    const t = tashkent(new Date()), ymd = t.toISOString().slice(0, 10);
    const mon = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    const sum = (k: 'today' | 'week' | 'month' | 'todayCount') => agents.reduce((s, a) => s + a[k], 0);
    return {
      now: new Date().toISOString(), ymd, ym: ymd.slice(0, 7), weekStart: mon, goal: 500_000_000,
      today: { total: sum('today'), count: sum('todayCount'), prev: 142.3e6 },
      week: { total: sum('week'), prev: 465e6 }, month: { total: sum('month'), prev: 2400e6 },
      charts: { days: [118e6, 131e6, 96e6, 142e6, 127e6, 139e6, sum('today')], counts: [21, 26, 19, 28, 24, 27, sum('todayCount')], weeks: [402e6, 455e6, 511e6, 620e6, sum('week')], months: [1910e6, 2240e6, 2680e6, 3240e6, sum('month')] },
      hours: [...hours], agents: agents.map((a) => ({ ...a })), feed: feed.slice(0, 4),
    };
  };
}
