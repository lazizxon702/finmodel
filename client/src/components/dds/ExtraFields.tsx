import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useTranslation } from '../../context/LanguageContext';
import { Field, Input, Select } from '../ui';

/** Qo'shimcha mezon (server: GET /api/dds/criteria) */
export interface DdsCriterion {
  id: string;
  name: string;
  kind: 'TEXT' | 'NUMBER' | 'SELECT' | 'DATE';
  options: string[];
  appliesTo: 'INCOME' | 'EXPENSE' | 'BOTH';
  required: boolean;
  isActive: boolean;
}
export type ExtraValues = Record<string, string>;

/** Faol mezonlar ro'yxati (forma ochilganda bir marta yuklanadi) */
export function useDdsCriteria(open: boolean) {
  const [list, setList] = useState<DdsCriterion[]>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    axios
      .get('/api/dds/criteria')
      .then((r) => alive && setList(Array.isArray(r.data) ? r.data : []))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [open]);
  return list;
}

export const appliesToType = (c: DdsCriterion, type: string) => c.isActive && (c.appliesTo === 'BOTH' || c.appliesTo === type);

/** Kirim/chiqim formasidagi qo'shimcha mezon maydonlari (egasi, 15.12.2026) */
export const ExtraFields: React.FC<{
  criteria: DdsCriterion[];
  type: string;
  values: ExtraValues;
  onChange: (next: ExtraValues) => void;
  disabled?: boolean;
}> = ({ criteria, type, values, onChange, disabled }) => {
  const { t } = useTranslation();
  const shown = criteria.filter((c) => appliesToType(c, type));
  if (!shown.length) return null;
  return (
    <div className="space-y-3 rounded-control border border-line bg-surface-2/50 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-fg-muted">{t('ddsEdit.extra_title')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {shown.map((c) => {
          const label = c.required ? `${c.name} *` : c.name;
          const v = values[c.id] || '';
          const set = (val: string) => onChange({ ...values, [c.id]: val });
          return (
            <Field key={c.id} label={label}>
              {c.kind === 'SELECT' ? (
                <Select value={v} onChange={(e) => set(e.target.value)} disabled={disabled}>
                  <option value="">{t('ddsEdit.select_ph')}</option>
                  {c.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  type={c.kind === 'DATE' ? 'date' : 'text'}
                  inputMode={c.kind === 'NUMBER' ? 'decimal' : undefined}
                  value={v}
                  onChange={(e) => set(e.target.value)}
                  disabled={disabled}
                />
              )}
            </Field>
          );
        })}
      </div>
    </div>
  );
};

/** Majburiy mezonlardan to'ldirilmaganining nomi (yo'q bo'lsa null) */
export function missingRequired(criteria: DdsCriterion[], type: string, values: ExtraValues): string | null {
  const miss = criteria.find((c) => appliesToType(c, type) && c.required && !String(values[c.id] || '').trim());
  return miss ? miss.name : null;
}
