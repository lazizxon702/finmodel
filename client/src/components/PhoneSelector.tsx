import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Check, Plus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PHONE_CATALOG, PRODUCT_CATEGORIES, STANDARD_STORAGES, PhoneModelItem } from '../constants/phoneModels';
import { useTranslation } from '../context/LanguageContext';
import { cn } from '../lib/cn';
import { controlClass } from './ui';

// category — "Boshqa tovar" (egasi, 19.12.2026): nom qo'lda YOZILMAYDI — tur tugmasi + model tugmasi;
// ro'yxatda yo'q tovar "Yangi tovar" bilan tugma qilib qo'shiladi (serverda AppSetting product_models).
type Brand = 'apple' | 'samsung' | 'category';

// Serverdagi productCatalog.looksLikePhone bilan bir xil: qo'lda yozilgan telefonda rang va xotira majburiy
const PHONE_WORDS = ['iphone', 'айфон', 'ayfon', 'хонор', 'самсунг', 'редми', 'samsung', 'galaxy', 'redmi', 'xiaomi', 'honor', 'tecno', 'infinix', 'pro max', 'titanium', 'telefon', 'телефон', 'смартфон', 'smartfon'];
const NON_PHONE_WORDS = [
  'televizor', 'телевизор', ' tv', 'muzlatgich', 'холодильник', 'xolodilnik', 'kir mashina', 'kir yuvish', 'kirmoshina', 'стиральн',
  'konditsioner', 'кондиционер', 'pilesos', 'pilisos', 'plisos', 'пылесос', 'changyutgich', 'dazmol', 'дазмол', 'утюг', 'gladil', 'гладил',
  'mikrovolnov', 'микроволнов', 'pech', 'генератор', 'generator', 'doska', 'доска', 'kofe', 'кофе', 'noutbuk', 'ноутбук', 'macbook', 'mocbook',
  'макбук', 'макбул', 'planshet', 'планшет', 'ipad', 'watch', 'warch', 'ватч', 'смарт-час', 'soat', 'fitbit', 'фитбит', 'braslet', 'браслет',
  'quloqchin', 'наушник', 'airpods', 'air pro', 'atir', 'атир', 'parfum', 'духи', 'pristavka', 'playstation',
];
const looksLikePhone = (name: string) => {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  // "Samsung muzlatgich" — brend telefonniki, lekin tovar turi boshqa: telefon emas
  if (PRODUCT_CATEGORIES.some((c) => !c.phone && n.includes(c.label.toLowerCase()))) return false;
  if (NON_PHONE_WORDS.some((w) => (' ' + n).includes(w))) return false;
  return PHONE_WORDS.some((w) => n.includes(w)) || /(^|[\s,(])[asас]\d{2}[a-z]?(\s|$|,)/.test(n);
};

interface PhoneSelectorProps {
  /** To'liq mahsulot nomi ("iPhone 16 Pro 256GB Black") yoki faqat model nomi */
  initialValue?: string;
  initialColor?: string;
  initialStorage?: string;
  onChange: (result: {
    productName: string;
    brand: string;
    modelName: string;
    color: string;
    storageGb: string;
    isValid: boolean;
    missing: string[];
  }) => void;
}

interface SelectorState {
  brand: Brand;
  series: string;
  model: PhoneModelItem | null;
  customModel: string;
  category: string;
  color: string;
  customColor: boolean;
  storage: string;
  customStorage: boolean;
}

const DEFAULT_COLORS = ['Black', 'White', 'Silver', 'Gold', 'Blue'];

export interface ProductModelItem {
  id: string;
  category: string;
  name: string;
}
export interface ProductTypeItem {
  label: string;
  phone?: boolean;
  custom?: boolean;
}
interface ProductLists {
  models: ProductModelItem[];
  categories: ProductTypeItem[];
}
// Bir sahifada bir nechta tovar qatori — ro'yxat bir marta yuklanadi
let modelsCache: Promise<ProductLists> | null = null;
const loadModels = (force = false) => {
  if (!modelsCache || force) {
    modelsCache = axios
      .get('/api/product-models')
      .then((r) => ({
        models: (r.data?.models || []) as ProductModelItem[],
        // Qo'shilgan turlar (egasi, 19.12.2026: "Yangi tur" tugmasi) serverdan; javob eski bo'lsa — ichki ro'yxat
        categories: (r.data?.categories?.length ? r.data.categories : PRODUCT_CATEGORIES) as ProductTypeItem[],
      }))
      .catch((e) => {
        modelsCache = null;
        throw e;
      });
  }
  return modelsCache;
};
const APPLE_SERIES = Array.from(new Set(PHONE_CATALOG.filter((p) => p.brand === 'apple').map((p) => p.series)));

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Matn oxiridagi bo'lakni (rang yoki xotira) olib tashlaydi — registrga qaramasdan */
function stripSuffix(text: string, suffix: string): string {
  const base = text.trimEnd();
  const tail = suffix.trim();
  if (!tail || !base.toLowerCase().endsWith(tail.toLowerCase())) return text;
  return base.slice(0, base.length - tail.length).trimEnd();
}

const sameIn = (list: string[], value: string) => list.find((x) => norm(x) === norm(value));

/** Nom boshidagi tovar turi (serverdagi productCategoryOf bilan bir xil) */
function categoryOf(name: string): { label: string; rest: string } | null {
  const raw = name.trim().replace(/\s+/g, ' ');
  const n = raw.toLowerCase();
  const sorted = [...PRODUCT_CATEGORIES].sort((a, b) => b.label.length - a.label.length);
  for (const c of sorted) {
    const l = c.label.toLowerCase();
    if (n === l || n.startsWith(l + ' ')) return { label: c.label, rest: raw.slice(c.label.length).trim() };
  }
  return null;
}

/**
 * Saqlangan qiymatdan tanlov holatini tiklaydi. Maqsad: tahrir oynasi ochilganda eski bitimning
 * mahsulot nomi o'zgarib ketmasligi (katalogda yo'q nom "Boshqa" bo'limiga aynan o'zi bilan tushadi).
 */
function resolveInitial(value: string, initialColor: string, initialStorage: string): SelectorState {
  const raw = (value || '').trim();
  let color = (initialColor || '').trim();
  let storage = String(initialStorage || '').trim();

  if (!raw) {
    // Yangi qator: hech narsa oldindan tanlanmaydi (tasodifiy model saqlanib ketmasin)
    return {
      brand: 'apple',
      series: APPLE_SERIES[0] || '',
      model: null,
      customModel: '',
      category: '',
      color,
      customColor: false,
      storage,
      customStorage: false,
    };
  }

  // Nom "Model Xotira Rang" tartibida yig'iladi — oxiridan rang, keyin xotirani ajratamiz
  let rest = raw;
  if (color) rest = stripSuffix(rest, color);
  if (storage) rest = stripSuffix(rest, storage);

  let model = PHONE_CATALOG.find((m) => norm(m.name) === norm(rest)) || null;

  if (!model && !color && !storage) {
    // Rang/xotira alohida saqlanmagan yozuv: nom boshidan eng uzun mos modelni qidiramiz
    const candidate = [...PHONE_CATALOG]
      .sort((a, b) => b.name.length - a.name.length)
      .find((m) => norm(raw).startsWith(norm(m.name) + ' '));
    if (candidate) {
      const tail = raw.slice(candidate.name.length).trim();
      const match = tail.match(/^(\d+\s?(?:GB|TB))(?:\s+(.*))?$/i);
      if (match) {
        model = candidate;
        storage = match[1].replace(/\s/g, '').toUpperCase();
        color = (match[2] || '').trim();
      }
    }
  }

  if (model) {
    const knownColor = color ? sameIn(model.colors, color) : undefined;
    const knownStorage = storage ? sameIn(model.storages, storage) : undefined;
    return {
      brand: model.brand === 'samsung' ? 'samsung' : 'apple',
      series: model.series,
      model,
      customModel: '',
      category: '',
      color: knownColor || color,
      customColor: Boolean(color) && !knownColor,
      storage: knownStorage || storage,
      customStorage: Boolean(storage) && !knownStorage,
    };
  }

  const knownStorage = storage ? sameIn(STANDARD_STORAGES, storage) : undefined;
  const knownColor = color ? sameIn(DEFAULT_COLORS, color) : undefined;
  const cat = categoryOf(rest);
  return {
    brand: 'category',
    series: APPLE_SERIES[0] || '',
    model: null,
    customModel: cat ? cat.rest : rest,
    category: cat ? cat.label : '',
    color: knownColor || color,
    customColor: Boolean(color) && !knownColor,
    storage: knownStorage || storage,
    customStorage: Boolean(storage) && !knownStorage,
  };
}

const chip = (selected: boolean) =>
  cn(
    'inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-control border px-3 text-xs font-medium transition-colors sm:min-h-[2rem]',
    selected
      ? 'border-accent bg-brand-soft text-accent'
      : 'border-line-strong bg-surface text-fg-secondary hover:bg-surface-2 hover:text-fg'
  );

const stepLabel = 'mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-fg-secondary';

export const PhoneSelector: React.FC<PhoneSelectorProps> = ({
  initialValue = '',
  initialColor = '',
  initialStorage = '',
  onChange,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [state, setState] = useState<SelectorState>(() => resolveInitial(initialValue, initialColor, initialStorage));
  // Tahrirda eski (ro'yxatda yo'q) nom o'zgarmasa saqlanadi — server o'zgarmagan qatorni tekshirmaydi
  const [legacy, setLegacy] = useState(() => {
    const s = resolveInitial(initialValue, initialColor, initialStorage);
    return s.brand === 'category' ? { category: s.category, name: s.customModel.trim() } : null;
  });
  const [models, setModels] = useState<ProductModelItem[] | null>(null);
  const [types, setTypes] = useState<ProductTypeItem[]>(PRODUCT_CATEGORIES);
  const [addingType, setAddingType] = useState(false);
  const [newType, setNewType] = useState('');
  const [typeError, setTypeError] = useState('');
  const applyLists = (l: ProductLists) => {
    setModels(l.models);
    setTypes(l.categories);
  };
  const [modelsError, setModelsError] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    loadModels()
      .then((l) => {
        if (!alive) return;
        applyLists(l);
        // Qo'shilgan turdagi eski nom ("Mikroto'lqinli pech Samsung") — turi ichki ro'yxatda yo'q edi: endi aniqlanadi
        setState((prev) => {
          if (prev.brand !== 'category' || prev.category) return prev;
          const raw = prev.customModel.trim();
          const hit = [...l.categories]
            .sort((a, b) => b.label.length - a.label.length)
            .find((c) => norm(raw) === norm(c.label) || norm(raw).startsWith(norm(c.label) + ' '));
          if (!hit) return prev;
          const rest = raw.slice(hit.label.length).trim();
          setLegacy((lg) => (lg && !lg.category && norm(lg.name) === norm(raw) ? { category: hit.label, name: rest } : lg));
          return { ...prev, category: hit.label, customModel: rest };
        });
      })
      .catch(() => alive && setModelsError(t('phone.models_load_error')));
    return () => {
      alive = false;
    };
  }, [t]);
  const patch = (updates: Partial<SelectorState>) => setState((prev) => ({ ...prev, ...updates }));

  const { brand, series, model, customModel, category, color, customColor, storage, customStorage } = state;
  const categoryPhone = Boolean(types.find((c) => c.label === category)?.phone);

  const optionalSpecs = brand === 'category' && !(categoryPhone || (!category && looksLikePhone(customModel)));

  const result = useMemo(() => {
    const modelName = brand === 'category' ? [category, customModel.trim()].filter(Boolean).join(' ') : model?.name || '';
    const finalColor = color.trim();
    const finalStorage = storage.trim();
    const manualPhone = brand === 'category' && (categoryPhone || (!category && looksLikePhone(customModel)));
    const specsRequired = brand === 'apple' || brand === 'samsung' || manualPhone;
    const modelText = customModel.replace(/[^\p{L}\p{N}]/gu, '');
    const missing: string[] = [];
    // Tur tanlanmagan — nomning o'zi to'liq yoziladi (kamida 3 belgi); tur bilan — model/brend (kamida 2)
    const inList = Boolean(category && models?.some((m) => m.category === category && norm(m.name) === norm(customModel)));
    const isLegacy = Boolean(legacy && legacy.name && legacy.category === category && norm(legacy.name) === norm(customModel));
    if (brand === 'category' && !category && !isLegacy) missing.push(t('phone.need_type'));
    else if (brand === 'category' && (!modelText || (!inList && !isLegacy))) missing.push(t('phone.need_model'));
    else if ((brand === 'apple' || brand === 'samsung') && !model) missing.push(t('phone.need_model'));
    if (specsRequired && !finalStorage) missing.push(t('phone.need_storage'));
    if (specsRequired && !finalColor) missing.push(t('phone.need_color'));
    return {
      productName: modelName ? [modelName, finalStorage, finalColor].filter(Boolean).join(' ') : '',
      brand,
      modelName,
      color: finalColor,
      storageGb: finalStorage,
      isValid: missing.length === 0,
      missing,
    };
  }, [brand, model, customModel, category, categoryPhone, color, storage, t, models, legacy]);

  // Ota komponentga faqat qiymat HAQIQATAN o'zgarganda xabar beramiz — ochilishning o'zi
  // saqlangan mahsulot nomini qayta yozib yubormasligi uchun.
  const lastSent = useRef({
    productName: (initialValue || '').trim(),
    color: (initialColor || '').trim(),
    storageGb: String(initialStorage || '').trim(),
  });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const prev = lastSent.current;
    if (prev.productName === result.productName && prev.color === result.color && prev.storageGb === result.storageGb) {
      return;
    }
    lastSent.current = { productName: result.productName, color: result.color, storageGb: result.storageGb };
    onChangeRef.current(result);
  }, [result]);

  const selectModel = (item: PhoneModelItem) => {
    setState((prev) => ({
      ...prev,
      model: item,
      // Yangi modelda bunday rang/xotira bo'lmasa — birinchisiga o'tamiz (qo'lda yozilgan qiymat saqlanadi)
      color: prev.customColor || item.colors.includes(prev.color) ? prev.color : item.colors[0] || '',
      storage: prev.customStorage || item.storages.includes(prev.storage) ? prev.storage : item.storages[0] || '',
    }));
  };

  const changeBrand = (next: Brand) => {
    if (next === brand) return;
    if (next === 'category') {
      patch({ brand: next, model: null });
      return;
    }
    // Brend almashganda model qayta tanlanadi — eski brend modeli qolib ketmasin
    patch({ brand: next, model: null, series: next === 'apple' ? APPLE_SERIES[0] || '' : series });
  };

  const brandModels =
    brand === 'apple'
      ? PHONE_CATALOG.filter((p) => p.brand === 'apple' && p.series === series)
      : PHONE_CATALOG.filter((p) => p.brand === 'samsung');

  const storageOptions = model?.storages || STANDARD_STORAGES;
  const colorOptions = model?.colors || DEFAULT_COLORS;

  const brands: { value: Brand; label: string }[] = [
    { value: 'apple', label: 'Apple iPhone' },
    { value: 'samsung', label: 'Samsung Galaxy' },
    { value: 'category', label: t('phone.category_brand') },
  ];

  return (
    <div className="space-y-3 rounded-control border border-line bg-surface-2/50 p-3">
      {/* 1. Brend va model */}
      <div>
        <div className={stepLabel}>
          <span>
            {t('phone.brand_select')} <span className="text-danger" aria-hidden="true">*</span>
          </span>
        </div>
        <div className={cn('grid gap-1.5', brands.length > 3 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3')}>
          {brands.map((b) => (
            <button
              key={b.value}
              type="button"
              aria-pressed={brand === b.value}
              onClick={() => changeBrand(b.value)}
              className={cn(chip(brand === b.value), 'justify-center px-2 text-center')}
            >
              {b.label}
            </button>
          ))}
        </div>

        {brand === 'apple' && APPLE_SERIES.length > 1 && (
          <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto">
            {APPLE_SERIES.map((ser) => (
              <button
                key={ser}
                type="button"
                aria-pressed={series === ser}
                onClick={() => patch({ series: ser })}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-control px-2.5 py-1.5 text-xs font-medium transition-colors',
                  series === ser ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg'
                )}
              >
                {ser}
              </button>
            ))}
          </div>
        )}

        {brand === 'category' && (
          <div className="mt-2 space-y-2">
            {/* 19.12.2026: avval tur, keyin model — faqat tugmalar; yangi model "Yangi tovar" bilan qo'shiladi */}
            <p className="text-xs text-fg-muted">{t('phone.type_select')}</p>
            <div className="flex flex-wrap gap-1.5">
              {types.map((c) => {
                const selected = category === c.label;
                return (
                  <span key={c.label} className="inline-flex items-center">
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      if (selected) return;
                      patch({ category: c.label, customModel: legacy && legacy.category === c.label ? legacy.name : '' });
                      setAdding(false);
                      setAddError('');
                    }}
                    className={chip(selected)}
                  >
                    {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    {c.label}
                  </button>
                  {isAdmin && c.custom && (
                    <button
                      type="button"
                      title={t('phone.type_hide')}
                      aria-label={t('phone.type_hide')}
                      onClick={async () => {
                        if (!window.confirm(t('phone.type_hide_confirm', { name: c.label }))) return;
                        try {
                          await axios.delete(`/api/product-models/categories/${encodeURIComponent(c.label)}`);
                          applyLists(await loadModels(true));
                          if (selected) patch({ category: '', customModel: '' });
                        } catch (e: any) {
                          window.alert(e?.response?.data?.error || t('phone.models_load_error'));
                        }
                      }}
                      className="ml-0.5 rounded-full p-1 text-fg-muted hover:bg-danger-soft hover:text-danger"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                  </span>
                );
              })}
              <button
                type="button"
                aria-pressed={addingType}
                onClick={() => {
                  setAddingType(!addingType);
                  setTypeError('');
                  setNewType('');
                }}
                className={chip(addingType)}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {t('phone.new_type')}
              </button>
            </div>
            {addingType && (
              <div className="space-y-1.5 rounded-control border border-line bg-surface p-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newType}
                    maxLength={30}
                    onChange={(e) => setNewType(e.target.value)}
                    placeholder={t('phone.new_type_placeholder')}
                    aria-label={t('phone.new_type_placeholder')}
                    className={controlClass}
                  />
                  <button
                    type="button"
                    disabled={busy || !newType.trim()}
                    onClick={async () => {
                      setBusy(true);
                      setTypeError('');
                      try {
                        const r = await axios.post('/api/product-models/categories', { label: newType });
                        applyLists(await loadModels(true));
                        patch({ category: r.data.label, customModel: '' });
                        setAddingType(false);
                        setNewType('');
                        // Yangi turda modellar yo'q — darhol model qo'shish oynasi ochiladi
                        setAdding(true);
                        setNewName('');
                        setAddError('');
                      } catch (e: any) {
                        setTypeError(e?.response?.data?.error || t('phone.models_load_error'));
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="shrink-0 rounded-control bg-accent px-3 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {t('phone.new_product_add')}
                  </button>
                </div>
                <p className="text-xs text-fg-muted">{t('phone.new_type_hint')}</p>
                {typeError && <p className="text-xs font-medium text-danger">{typeError}</p>}
              </div>
            )}
            {legacy && legacy.name && !legacy.category && (
              <p className="text-xs text-warning">{t('phone.legacy_name', { name: legacy.name })}</p>
            )}
            {category && (
              <>
                <p className="pt-1 text-xs text-fg-muted">{t('phone.model_select', { type: category })}</p>
                {modelsError && <p className="text-xs text-danger">{modelsError}</p>}
                <div className="flex flex-wrap gap-1.5">
                  {(models || [])
                    .filter((m) => m.category === category)
                    .map((m) => {
                      const selected = norm(customModel) === norm(m.name);
                      return (
                        <span key={m.id} className="inline-flex items-center">
                          <button type="button" aria-pressed={selected} onClick={() => patch({ customModel: m.name })} className={chip(selected)}>
                            {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                            {m.name}
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              title={t('phone.model_hide')}
                              aria-label={t('phone.model_hide')}
                              onClick={async () => {
                                if (!window.confirm(t('phone.model_hide_confirm', { name: `${m.category} ${m.name}` }))) return;
                                try {
                                  await axios.delete(`/api/product-models/${m.id}`);
                                  applyLists(await loadModels(true));
                                  if (selected) patch({ customModel: '' });
                                } catch (e: any) {
                                  window.alert(e?.response?.data?.error || t('phone.models_load_error'));
                                }
                              }}
                              className="ml-0.5 rounded-full p-1 text-fg-muted hover:bg-danger-soft hover:text-danger"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  {legacy && legacy.category === category && legacy.name && !(models || []).some((m) => m.category === category && norm(m.name) === norm(legacy.name)) && (
                    <button type="button" aria-pressed={norm(customModel) === norm(legacy.name)} onClick={() => patch({ customModel: legacy.name })} className={chip(norm(customModel) === norm(legacy.name))}>
                      {norm(customModel) === norm(legacy.name) && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      {legacy.name} <span className="text-fg-muted">({t('phone.legacy_tag')})</span>
                    </button>
                  )}
                  <button type="button" aria-pressed={adding} onClick={() => { setAdding(!adding); setAddError(''); setNewName(''); }} className={chip(adding)}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('phone.new_product')}
                  </button>
                </div>
                {adding && (
                  <div className="space-y-1.5 rounded-control border border-line bg-surface p-2">
                    <div className="flex gap-2">
                      <span className="flex shrink-0 items-center text-xs font-medium text-fg-secondary">{category}</span>
                      <input
                        type="text"
                        value={newName}
                        maxLength={60}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder={t('phone.new_product_placeholder')}
                        aria-label={t('phone.new_product_placeholder')}
                        className={controlClass}
                      />
                      <button
                        type="button"
                        disabled={busy || !newName.trim()}
                        onClick={async () => {
                          setBusy(true);
                          setAddError('');
                          try {
                            const r = await axios.post('/api/product-models', { category, name: newName });
                            applyLists(await loadModels(true));
                            patch({ customModel: r.data.name });
                            setAdding(false);
                            setNewName('');
                          } catch (e: any) {
                            setAddError(e?.response?.data?.error || t('phone.models_load_error'));
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="shrink-0 rounded-control bg-accent px-3 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {t('phone.new_product_add')}
                      </button>
                    </div>
                    <p className="text-xs text-fg-muted">{t('phone.new_product_hint')}</p>
                    {addError && <p className="text-xs font-medium text-danger">{addError}</p>}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {(brand === 'apple' || brand === 'samsung') && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {brandModels.map((m) => {
              const selected = model?.id === m.id;
              return (
                <button key={m.id} type="button" aria-pressed={selected} onClick={() => selectModel(m)} className={chip(selected)}>
                  {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                  {m.name}
                </button>
              );
            })}
          </div>
        )}

      </div>

      {/* 2. Xotira */}
      <div>
        <div className={stepLabel}>
          <span>{t('phone.storage_select')}{optionalSpecs ? ` (${t('common.optional')})` : ''}</span>
          <span className="truncate text-fg-muted">{storage}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {storageOptions.map((st) => {
            const selected = !customStorage && storage === st;
            return (
              <button
                key={st}
                type="button"
                aria-pressed={selected}
                onClick={() => patch({ storage: selected ? '' : st, customStorage: false })}
                className={chip(selected)}
              >
                {st}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={customStorage}
            onClick={() => patch({ customStorage: true, storage: customStorage ? storage : '' })}
            className={chip(customStorage)}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('phone.other_storage')}
          </button>
        </div>
        {customStorage && (
          <input
            type="text"
            value={storage}
            onChange={(e) => patch({ storage: e.target.value })}
            placeholder={t('dealsPage.phone_storage_placeholder')}
            aria-label={t('phone.other_storage')}
            className={cn(controlClass, 'mt-2')}
          />
        )}
      </div>

      {/* 3. Rang */}
      <div>
        <div className={stepLabel}>
          <span>{t('phone.color_select')}{optionalSpecs ? ` (${t('common.optional')})` : ''}</span>
          <span className="truncate text-fg-muted">{color}</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {colorOptions.map((col) => {
            const selected = !customColor && color === col;
            return (
              <button
                key={col}
                type="button"
                aria-pressed={selected}
                onClick={() => patch({ color: selected ? '' : col, customColor: false })}
                className={chip(selected)}
              >
                {selected && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                {col}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={customColor}
            onClick={() => patch({ customColor: true, color: customColor ? color : '' })}
            className={chip(customColor)}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {t('phone.other_color')}
          </button>
        </div>
        {customColor && (
          <input
            type="text"
            value={color}
            onChange={(e) => patch({ color: e.target.value })}
            placeholder={t('dealsPage.phone_color_placeholder')}
            aria-label={t('phone.other_color')}
            className={cn(controlClass, 'mt-2')}
          />
        )}
      </div>

      {/* Yig'ilgan nom */}
      <div className="flex items-center justify-between gap-3 border-t border-line pt-2.5 text-xs">
        <span className="shrink-0 text-fg-muted">{t('dealsPage.phone_summary')}</span>
        <span className={cn('min-w-0 truncate text-right font-semibold', result.productName ? 'text-fg' : 'text-fg-muted')}>
          {result.productName || t('dealsPage.phone_not_selected')}
        </span>
      </div>
      {result.missing.length > 0 && (
        <p role="status" className="text-xs font-medium text-danger">
          {t('phone.missing', { list: result.missing.join(', ') })}
        </p>
      )}
    </div>
  );
};
export default PhoneSelector;
