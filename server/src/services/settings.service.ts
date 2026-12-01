/**
 * "Sozlamalar" ma'lumotnomasi (TZ 0-bo'lim): raqamli qoidalar bazada (AppSetting "rule.<nom>") turadi,
 * standart qiymatlar va tekshiruv — calculation.service.ts (WORK_RULE_DEFAULTS, cleanWorkRule).
 */
import { prisma } from '../lib/prisma';
import { WORK_RULE_DEFAULTS, WORK_RULE_KEYS, cleanWorkRule, type WorkRuleKey, type WorkRules } from './calculation.service';

const PREFIX = 'rule.';
let cache: { at: number; rules: WorkRules } | null = null;
const TTL_MS = 30_000;

export async function getWorkRules(force = false): Promise<WorkRules> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.rules;
  const rows = await prisma.appSetting.findMany({ where: { key: { startsWith: PREFIX } } });
  const rules = { ...WORK_RULE_DEFAULTS } as WorkRules;
  for (const r of rows) {
    const key = r.key.slice(PREFIX.length) as WorkRuleKey;
    if (WORK_RULE_KEYS.includes(key)) rules[key] = r.value;
  }
  cache = { at: Date.now(), rules };
  return rules;
}

/** O'zgargan qiymatlarni saqlaydi; har o'zgarish jurnalga tushadi (kim, nima edi, nima bo'ldi). */
export async function saveWorkRules(patch: Record<string, unknown>, userId: string): Promise<WorkRules> {
  const current = await getWorkRules(true);
  const changes: { key: WorkRuleKey; from: string; to: string }[] = [];
  for (const key of WORK_RULE_KEYS) {
    if (patch[key] === undefined) continue;
    const r = cleanWorkRule(key, patch[key]);
    if ('error' in r) throw Object.assign(new Error(`${key}: ${r.error}`), { status: 400 });
    if (r.value !== current[key]) changes.push({ key, from: current[key], to: r.value });
  }
  if (changes.length) {
    await prisma.$transaction([
      ...changes.map((c) =>
        prisma.appSetting.upsert({
          where: { key: PREFIX + c.key },
          create: { key: PREFIX + c.key, value: c.to, description: 'Sozlamalar ma\'lumotnomasi' },
          update: { value: c.to },
        })
      ),
      prisma.auditLog.create({
        data: {
          userId,
          entity: 'WorkRules',
          entityId: 'rules',
          action: 'UPDATE',
          oldValues: Object.fromEntries(changes.map((c) => [c.key, c.from])),
          newValues: Object.fromEntries(changes.map((c) => [c.key, c.to])),
        },
      }),
    ]);
  }
  cache = null;
  return getWorkRules(true);
}
