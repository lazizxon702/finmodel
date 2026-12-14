/**
 * TZ Meta Ads (15.12.2026): sof qoidalar + hisobot (faqat lokal baza) — TZ dagi tekshiruv misoli:
 * 1 200 000 so'm, 60 lid, 12 ariza, 8 tasdiq, 6 mijoz, foyda 9 000 000 → CPL 20 000; tasdiq 150 000; mijoz 200 000; 10%; 7 800 000; ROMI 650%.
 */
import 'dotenv/config';
import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  adLeadStatusProblem,
  adMetrics,
  autoLeadStatus,
  emptyAdCounts,
  isAdSuccessDeal,
  lastDaysAbove,
  matchAgentByName,
  metaLeadCount,
  normalizeLeadPhone,
  pickLeadForDeal,
  splitSpend,
} from '../src/services/calculation.service';
import { parseLeadFields, verifyWebhookSignature } from '../src/services/metaApi';

describe('Meta Ads — sof qoidalar', () => {
  it('telefon 998XXXXXXXXX', () => {
    expect(normalizeLeadPhone('+998 90 123-45-67')).toBe('998901234567');
    expect(normalizeLeadPhone('90 123 45 67')).toBe('998901234567');
    expect(normalizeLeadPhone('12345')).toBeNull();
  });

  it("reklama nomidan agent (kirill/lotin, sinonim, ikki agent — aniqlanmaydi)", () => {
    const agents = [
      { id: 'a1', name: 'Iroda' },
      { id: 'a2', name: 'Xosila' },
      { id: 'a3', name: 'Nursuluv' },
    ];
    expect(matchAgentByName(['JAH_Iroda_iPhone17_1412'], agents)).toBe('a1');
    expect(matchAgentByName(['Реклама', 'JAH_Ирода_A'], agents)).toBe('a1');
    expect(matchAgentByName(['JAH_Hosila_x'], agents)).toBe('a2');
    expect(matchAgentByName(['JAH_Nusuluv_x'], agents, { Nusuluv: 'Nursuluv' })).toBe('a3');
    expect(matchAgentByName(['JAH_Iroda_Xosila'], agents)).toBeNull();
    expect(matchAgentByName(['ad 1', null, 'JAH_Xosila camp'], agents)).toBe('a2');
    expect(matchAgentByName(['Umumiy'], agents)).toBeNull();
    // bir odamning ikki yozuvi: ustunligi katta (logini bor, lotincha) tanlanadi; teng bo'lsa — aniqlanmaydi
    const dup = [{ id: 'cyr', name: 'Гулнур', priority: 4 }, { id: 'lat', name: 'Gulnur', priority: 7 }];
    expect(matchAgentByName(['JAH_Gulnur_x'], dup)).toBe('lat');
    expect(matchAgentByName(['JAH_Gulnur_x'], [{ id: 'a', name: 'Гулнур' }, { id: 'b', name: 'Gulnur' }])).toBeNull();
  });

  it("xarajatni bo'lish: yig'indi o'zgarmaydi", () => {
    const sum = (x: { amount: number }[]) => Math.round(x.reduce((s, r) => s + r.amount, 0) * 100) / 100;
    const byLeads = splitSpend(1000, 'LEADS', ['a', 'b', 'c'], { leads: { a: 1, b: 2, c: 0 } });
    expect(byLeads.map((r) => r.amount)).toEqual([333.33, 666.67, 0]);
    expect(sum(byLeads)).toBe(1000);
    expect(splitSpend(1000, 'LEADS', ['a', 'b'], { leads: {} }).map((r) => r.amount)).toEqual([500, 500]);
    const manual = splitSpend(99.99, 'MANUAL', ['a', 'b'], { shares: { a: 70, b: 30 } });
    expect(sum(manual)).toBe(99.99);
    expect(manual[0].amount).toBe(69.99);
  });

  it('Meta actions → lidlar', () => {
    expect(metaLeadCount([{ action_type: 'link_click', value: '5' }, { action_type: 'lead', value: '3' }])).toBe(3);
    expect(metaLeadCount([{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: 4 }])).toBe(4);
    expect(metaLeadCount(undefined)).toBe(0);
  });

  it("lid → chek: telefon, 30 kun oynasi, eng oxirgi lid", () => {
    const leads = [
      { id: 'old', phone: '998901234567', leadAt: '2026-11-01T10:00:00Z' },
      { id: 'new', phone: '998901234567', leadAt: '2026-12-01T10:00:00Z' },
      { id: 'after', phone: '998901234567', leadAt: '2026-12-20T10:00:00Z' },
      { id: 'other', phone: '998907777777', leadAt: '2026-12-02T10:00:00Z' },
    ];
    expect(pickLeadForDeal(leads, { phones: ['+998 90 123 45 67'], date: '2026-12-05T08:00:00Z' })).toBe('new');
    expect(pickLeadForDeal(leads, { phones: [null, '90 777 77 77'], date: '2026-12-05T08:00:00Z' })).toBe('other');
    expect(pickLeadForDeal(leads, { phones: ['998907777777'], date: '2027-02-05T08:00:00Z' })).toBeNull();
    expect(pickLeadForDeal(leads, { phones: [], date: '2026-12-05' })).toBeNull();
  });

  it('muvaffaqiyatli mijoz va lid holati chek bo\'yicha', () => {
    expect(isAdSuccessDeal({ approvalStatus: 'APPROVED', status: 'SOLD' })).toBe(true);
    expect(isAdSuccessDeal({ approvalStatus: 'APPROVED', status: 'PENDING' })).toBe(false);
    expect(isAdSuccessDeal({ approvalStatus: 'APPROVED', status: 'PENDING', storeName: 'Iman rebus' })).toBe(true);
    expect(isAdSuccessDeal({ approvalStatus: 'PENDING_APPROVAL', status: 'SOLD' })).toBe(false);
    expect(autoLeadStatus(null)).toBeNull();
    expect(autoLeadStatus({ approvalStatus: 'REJECTED' })).toBe('PROVIDER_REFUSED');
    expect(autoLeadStatus({ approvalStatus: 'APPROVED', status: 'MONEY_RECEIVED' })).toBe('SUCCESS');
    expect(autoLeadStatus({ approvalStatus: 'PENDING_APPROVAL', status: 'PENDING' })).toBe('DEAL_CREATED');
    expect(adLeadStatusProblem('CLIENT_REFUSED', '', false)).toMatch(/sabab/i);
    expect(adLeadStatusProblem('CLIENT_REFUSED', 'Qimmat', false)).toBeNull();
    expect(adLeadStatusProblem('QUALIFIED', null, true)).toMatch(/chek/);
    expect(adLeadStatusProblem('SUCCESS', null, false)).toMatch(/avtomatik/);
  });

  it('formulalar — TZ misoli', () => {
    const m = adMetrics({ ...emptyAdCounts(), spend: 1_200_000, leads: 60, applications: 12, approved: 8, success: 6, profit: 9_000_000, clicks: 0, impressions: 0 });
    expect(m.cpl).toBe(20_000);
    expect(m.costPerApproved).toBe(150_000);
    expect(m.cac).toBe(200_000);
    expect(m.convLeadClient).toBe(10);
    expect(m.profitAfterAds).toBe(7_800_000);
    expect(m.romi).toBe(650);
    expect(m.ctr).toBeNull();
    expect(m.maxCac).toBe(1_500_000);
    expect(adMetrics(emptyAdCounts()).romi).toBeNull();
  });

  it('CPL ogohlantirishi 3 kun ketma-ket', () => {
    expect(lastDaysAbove([30, 40, 50], 25, 3)).toBe(true);
    expect(lastDaysAbove([30, null, 50], 25, 3)).toBe(false);
    expect(lastDaysAbove([30, 40, 50], 0, 3)).toBe(false);
  });

  it('webhook imzosi va lid maydonlari', () => {
    const body = Buffer.from('{"a":1}');
    const sig = `sha256=${crypto.createHmac('sha256', 's3cr3t').update(body).digest('hex')}`;
    expect(verifyWebhookSignature(body, sig, 's3cr3t')).toBe(true);
    expect(verifyWebhookSignature(body, sig, 'boshqa')).toBe(false);
    expect(verifyWebhookSignature(body, undefined, 's3cr3t')).toBe(false);
    expect(parseLeadFields([{ name: 'full_name', values: ['Ali Valiyev'] }, { name: 'phone_number', values: ['+998901112233'] }])).toEqual({ fullName: 'Ali Valiyev', phone: '+998901112233' });
  });
});

// ─────────────────────────── Integratsiya (lokal baza) ───────────────────────────
const LOCAL = [process.env.DATABASE_URL].every((u) => {
  try {
    return !!u && ['localhost', '127.0.0.1', '::1'].includes(new URL(u).hostname);
  } catch {
    return false;
  }
});
vi.setConfig({ testTimeout: 90_000, hookTimeout: 90_000 });

describe.skipIf(!LOCAL)('Meta Ads hisoboti — TZ misoli (faqat lokal baza)', async () => {
  const { prisma } = await import('../src/lib/prisma');
  const meta = await import('../src/services/meta.service');
  const { buildAdReport } = await import('../src/services/metaReport.service');
  const TAG = `zz_meta_${Date.now()}`;
  const DAY = '2001-03-10';
  let prevAgency: string | null = null;
  const ids: { agency?: string; agents: string[]; store?: string; provider?: string; deals: string[]; ads: string[]; camp?: string } = { agents: [], deals: [], ads: [] };

  beforeAll(async () => {
    prevAgency = (await prisma.appSetting.findUnique({ where: { key: 'meta.agency' } }))?.value ?? null;
    const agency = await prisma.agency.create({ data: { name: `${TAG}_ag` } });
    ids.agency = agency.id;
    await prisma.appSetting.upsert({ where: { key: 'meta.agency' }, create: { key: 'meta.agency', value: agency.name }, update: { value: agency.name } });
    const iroda = await prisma.agent.create({ data: { agencyId: agency.id, name: 'Iroda' } });
    const gulnur = await prisma.agent.create({ data: { agencyId: agency.id, name: 'Gulnur' } });
    ids.agents.push(iroda.id, gulnur.id);
    const store = await prisma.store.create({ data: { name: `${TAG}_s` } });
    const provider = await prisma.provider.create({ data: { name: `${TAG}_p` } });
    ids.store = store.id;
    ids.provider = provider.id;
    ids.camp = `${TAG}_c`;
    await prisma.metaCampaign.create({ data: { campaignId: ids.camp, accountId: TAG, name: 'Kampaniya' } });
    const adId = `${TAG}_ad1`;
    ids.ads.push(adId);
    await prisma.metaAd.create({ data: { adId, accountId: TAG, campaignId: ids.camp, name: `JAH_Iroda_iPhone_${TAG}` } });
    await prisma.fxRate.upsert({ where: { ymd_currency: { ymd: DAY, currency: 'USD' } }, create: { ymd: DAY, currency: 'USD', rate: 12_000 }, update: { rate: 12_000 } });
    await prisma.metaInsightDaily.create({ data: { ymd: DAY, adId, accountId: TAG, campaignId: ids.camp, currency: 'USD', spend: 100, impressions: 10_000, reach: 8000, clicks: 400, linkClicks: 300, metaLeads: 60 } });
    await meta.bindAdsByName();
    expect((await prisma.metaAd.findUnique({ where: { adId } }))!.agentId).toBe(iroda.id);

    // 60 lid (Meta formasi), shulardan 12 tasiga chek: 8 tasdiq (6 sotilgan), 2 rad, 2 kutmoqda
    for (let i = 0; i < 60; i++) {
      await meta.ingestMetaLead({ id: `${TAG}_l${i}`, created_time: `${DAY}T05:00:00Z`, ad_id: adId, campaign_id: ids.camp, field_data: [{ name: 'full_name', values: [`Mijoz ${i}`] }, { name: 'phone_number', values: [`+99890${String(1000000 + i)}`] }] });
    }
    const admin = (await prisma.user.findFirst({ where: { role: 'ADMIN' } }))!;
    for (let i = 0; i < 12; i++) {
      const approval = i < 8 ? 'APPROVED' : i < 10 ? 'REJECTED' : 'PENDING_APPROVAL';
      const d = await prisma.deal.create({
        data: {
          dealNumber: 970_000_000 + (Date.now() % 100_000) * 100 + i,
          date: new Date(`2001-03-12T07:00:00Z`),
          createdById: admin.id,
          sellerName: TAG,
          providerId: provider.id,
          storeId: store.id,
          agencyId: agency.id,
          agentId: i === 0 ? gulnur.id : iroda.id,
          customerName: `Mijoz ${i}`,
          customerPhone1: `+998 90 ${String(1000000 + i).slice(0, 3)} ${String(1000000 + i).slice(3, 5)} ${String(1000000 + i).slice(5)}`,
          withdrawnLimit: 10_000_000,
          profit: i < 6 ? 1_500_000 : 0,
          agentAmount: 300_000,
          approvalStatus: approval as any,
          status: i < 6 ? 'SOLD' : 'PENDING',
        },
      });
      ids.deals.push(d.id);
      expect(await meta.linkDealToLead(d.id)).toBeTruthy();
    }
  });

  afterAll(async () => {
    await prisma.deal.deleteMany({ where: { id: { in: ids.deals } } });
    await prisma.adLead.deleteMany({ where: { metaLeadId: { startsWith: TAG } } });
    await prisma.metaInsightDaily.deleteMany({ where: { accountId: TAG } });
    await prisma.metaAd.deleteMany({ where: { accountId: TAG } });
    await prisma.metaCampaign.deleteMany({ where: { accountId: TAG } });
    await prisma.agent.deleteMany({ where: { id: { in: ids.agents } } });
    if (ids.agency) await prisma.agency.delete({ where: { id: ids.agency } }).catch(() => undefined);
    if (ids.store) await prisma.store.delete({ where: { id: ids.store } }).catch(() => undefined);
    if (ids.provider) await prisma.provider.delete({ where: { id: ids.provider } }).catch(() => undefined);
    if (prevAgency == null) await prisma.appSetting.deleteMany({ where: { key: 'meta.agency' } });
    else await prisma.appSetting.update({ where: { key: 'meta.agency' }, data: { value: prevAgency } });
  });

  it("agent qatori TZ misolidagi raqamlarni beradi", async () => {
    const rep = await buildAdReport({ from: DAY, to: DAY, mode: 'lead' }, { all: true, pii: true, manage: true }, { skipSync: true });
    const row = rep.rows.find((r) => r.agentId === ids.agents[0])!;
    expect(row.counts.spend).toBe(1_200_000);
    expect(row.spendCur.USD).toBe(100);
    expect(row.counts.leads).toBe(60);
    expect(row.counts.applications).toBe(12);
    expect(row.counts.approved).toBe(8);
    expect(row.counts.success).toBe(6);
    expect(row.counts.profit).toBe(9_000_000);
    expect(row.metrics.cpl).toBe(20_000);
    expect(row.metrics.costPerApproved).toBe(150_000);
    expect(row.metrics.cac).toBe(200_000);
    expect(row.metrics.convLeadClient).toBe(10);
    expect(row.metrics.profitAfterAds).toBe(7_800_000);
    expect(row.metrics.romi).toBe(650);
    expect(row.crossDeals).toBe(1);
    // Lid holatlari chek bo'yicha
    const st = await prisma.adLead.groupBy({ by: ['status'], where: { metaLeadId: { startsWith: TAG } }, _count: { _all: true } });
    const m = Object.fromEntries(st.map((s) => [s.status, s._count._all]));
    expect(m.SUCCESS).toBe(6);
    expect(m.PROVIDER_REFUSED).toBe(2);
    expect(m.DEAL_CREATED).toBe(4);
    expect(m.NEW).toBe(48);
  });

  it("agent faqat o'zini ko'radi; agentsiz qator yo'q", async () => {
    const rep = await buildAdReport({ from: DAY, to: DAY }, { all: false, pii: true, agentIds: [ids.agents[1]], manage: false }, { skipSync: true });
    expect(rep.rows.map((r) => r.agentId)).toEqual([ids.agents[1]]);
    expect(rep.noAgent).toBeNull();
    expect(rep.rows[0].counts.leads).toBe(0);
    expect(rep.ads.length).toBe(0);
  });

  it("kampaniya bo'linsa — xarajat agentlarga taqsimlanadi, jami o'zgarmaydi", async () => {
    await prisma.metaCampaign.update({ where: { campaignId: ids.camp! }, data: { splitMode: 'EQUAL', splitAgents: ids.agents } });
    const rep = await buildAdReport({ from: DAY, to: DAY }, { all: true, pii: true, manage: true }, { skipSync: true });
    const a = rep.rows.find((r) => r.agentId === ids.agents[0])!.counts.spend;
    const b = rep.rows.find((r) => r.agentId === ids.agents[1])!.counts.spend;
    expect(a).toBe(600_000);
    expect(b).toBe(600_000);
    await prisma.metaCampaign.update({ where: { campaignId: ids.camp! }, data: { splitMode: 'NONE', splitAgents: [] } });
  });

  it("dubl: 30 kun ichida shu telefon — DUPLICATE", async () => {
    const r = await meta.ingestMetaLead({ id: `${TAG}_dup`, created_time: `${DAY}T09:00:00Z`, ad_id: ids.ads[0], field_data: [{ name: 'phone_number', values: ['+998901000003'] }] });
    const l = await prisma.adLead.findUnique({ where: { id: r.id } });
    expect(l!.status).toBe('DUPLICATE');
    expect(l!.duplicateOfId).toBeTruthy();
    // takror webhook — yangi yozuv yo'q
    expect((await meta.ingestMetaLead({ id: `${TAG}_dup` })).created).toBe(false);
  });
});
