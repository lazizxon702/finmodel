/**
 * Bitta qatorda "soni: N" bo'lgan tovarlarni N ta alohida qatorga bo'lish (egasi, 19.12.2026:
 * bitta qator = bitta tovar). Narx (dona narxi) va nom nusxalanadi, IMEI faqat birinchisida qoladi.
 * Chek summasi, foyda, DDS O'ZGARMAYDI — faqat DealItem va Deal.deviceItems/productName.
 *   --from=YYYY-MM-DD (standart 2026-12-01)   --apply — yozadi (busiz faqat ko'rsatadi)
 */
import fs from 'fs';
import { prisma } from '../src/lib/prisma';
import { normalizeDealItems } from '../src/services/calculation.service';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const APPLY = process.argv.includes('--apply');
const FROM = arg('from') || '2026-12-01';

(async () => {
  const items = await prisma.dealItem.findMany({
    where: { quantity: { gt: 1 }, deal: { date: { gte: new Date(`${FROM}T00:00:00+05:00`) } } },
    select: { dealId: true },
  });
  const dealIds = [...new Set(items.map((i) => i.dealId))];
  const deals = await prisma.deal.findMany({
    where: { id: { in: dealIds } },
    select: { id: true, dealNumber: true, productName: true, quantity: true, deviceItems: true, items: { orderBy: { position: 'asc' } } },
    orderBy: { dealNumber: 'asc' },
  });
  console.log(`${FROM} dan: ${deals.length} chek, ${items.length} qator (soni > 1)`);
  if (APPLY) {
    const file = `../backups/split-item-quantity-before-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    fs.writeFileSync(file, JSON.stringify(deals, null, 1));
    console.log('nusxa', file);
  }
  for (const d of deals) {
    const norm = normalizeDealItems(
      d.items.map((it) => ({ productName: it.productName, color: it.color, storageGb: it.storageGb, imei1: it.imei1, imei2: it.imei2, quantity: it.quantity, price: Number(it.price) }))
    );
    console.log(`#${d.dealNumber}: ${d.items.map((i) => `${i.productName} ×${i.quantity}`).join(' + ')}  →  ${norm.items.length} qator; nom "${norm.productName}"`);
    if (!APPLY) continue;
    await prisma.$transaction(async (tx) => {
      await tx.dealItem.deleteMany({ where: { dealId: d.id } });
      await tx.dealItem.createMany({ data: norm.items.map((it) => ({ ...it, dealId: d.id })) });
      await tx.deal.update({
        where: { id: d.id },
        data: {
          productName: norm.productName,
          quantity: norm.quantity,
          // deals.routes.ts toDeviceItemsJson bilan bir xil ko'rinish
          deviceItems: norm.items.map((it) => ({
            id: String(it.position + 1), productName: it.productName, color: it.color || '', storageGb: it.storageGb || '', quantity: it.quantity,
            imeiBarcode: it.imei1 || '', imei1: it.imei1 || '', imei2: it.imei2 || '', price: it.price,
          })) as any,
        },
      });
      await tx.auditLog.create({ data: { userId: null, entity: 'Deal', entityId: d.id, action: 'UPDATE', oldValues: { items: d.items } as any, newValues: { reason: "soni > 1 qator alohida tovarlarga bo'lindi (19.12)", items: norm.items } as any } });
    });
  }
  console.log(APPLY ? 'YOZILDI' : "DRY-RUN (yozish uchun --apply)");
})().finally(() => prisma.$disconnect());
