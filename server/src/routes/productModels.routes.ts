import { Router, Response } from 'express';
import { authenticateToken, AuthRequest } from '../middleware/auth.middleware';
import { addProductCategory, addProductModel, hideProductCategory, hideProductModel, listCategoriesForForm, listProductModels, ProductModelError } from '../services/productModels.service';

/**
 * "Boshqa tovar" tugmalari (egasi, 19.12.2026):
 *   GET    /api/product-models      — turlar va faol modellar (hamma)
 *   POST   /api/product-models      — yangi tovar tugmasi {category, name} (chek kiritadigan hamma, kuzatuvchidan tashqari)
 *   DELETE /api/product-models/:id  — yashirish (ADMIN)
 *   POST   /api/product-models/categories, DELETE /categories/:label — tovar turlari
 */
const router = Router();
router.use(authenticateToken);

const fail = (res: Response, e: any, msg: string) => {
  if (e instanceof ProductModelError) return res.status(e.status).json({ error: e.message });
  console.error(msg, e);
  return res.status(500).json({ error: msg });
};

router.get('/', async (_req: AuthRequest, res: Response) => {
  try {
    const categories = await listCategoriesForForm();
    return res.json({ categories, models: await listProductModels() });
  } catch (e) {
    return fail(res, e, "Tovarlar ro'yxatini olishda xatolik");
  }
});

router.post('/', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role === 'VIEWER') return res.status(403).json({ error: "Ruxsat yo'q" });
    const { category, name } = req.body || {};
    return res.status(201).json(await addProductModel(String(category ?? ''), String(name ?? ''), req.user!.id));
  } catch (e) {
    return fail(res, e, "Tovarni qo'shishda xatolik");
  }
});

// Yangi tovar turi tugmasi {label} (chek kiritadigan hamma, kuzatuvchidan tashqari)
router.post('/categories', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role === 'VIEWER') return res.status(403).json({ error: "Ruxsat yo'q" });
    return res.status(201).json({ label: await addProductCategory(String(req.body?.label ?? ''), req.user!.id) });
  } catch (e) {
    return fail(res, e, "Turni qo'shishda xatolik");
  }
});

router.delete('/categories/:label', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return res.status(403).json({ error: 'Faqat admin' });
    await hideProductCategory(decodeURIComponent(req.params.label), req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, "Turni o'chirishda xatolik");
  }
});

router.delete('/:id', async (req: AuthRequest, res: Response) => {
  try {
    if (req.user!.role !== 'ADMIN') return res.status(403).json({ error: 'Faqat admin' });
    await hideProductModel(req.params.id, req.user!.id);
    return res.json({ ok: true });
  } catch (e) {
    return fail(res, e, "Tovarni o'chirishda xatolik");
  }
});

export default router;
