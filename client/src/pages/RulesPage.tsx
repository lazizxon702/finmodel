import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { SlidersHorizontal, Save } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { getGeo } from '../components/attendance/AttendanceCard';
import { Button, Card, CardHeader, Field, Input, LoadingBlock, PageHeader } from '../components/ui';

type Rules = Record<string, string>;

const GROUPS: { title: string; keys: { key: string; type: 'time' | 'number' | 'text' }[] }[] = [
  {
    title: 'rules.group_att',
    keys: [
      // Erkin ish vaqti (19.12.2026): kech qolish/erta ketish yo'q — oyna va kunlik norma
      { key: 'attWindowFrom', type: 'time' },
      { key: 'attWindowTo', type: 'time' },
      { key: 'attDailyHours', type: 'number' },
      { key: 'attOpenFrom', type: 'time' },
    ],
  },
  {
    title: 'rules.group_office',
    keys: [
      { key: 'officeLat', type: 'text' },
      { key: 'officeLng', type: 'text' },
      { key: 'officeRadiusM', type: 'number' },
      { key: 'selfieKeepDays', type: 'number' },
    ],
  },
  {
    title: 'rules.group_tasks',
    keys: [
      { key: 'taskAcceptHours', type: 'number' },
      { key: 'taskCheckHours', type: 'number' },
      { key: 'taskRemindMinutes', type: 'number' },
      { key: 'dealGoodsDays', type: 'number' },
      { key: 'dealStageMinutes', type: 'number' },
      { key: 'partnerPayDays', type: 'number' },
    ],
  },
];

/** "Sozlamalar" ma'lumotnomasi: vaqtlar, muddatlar, ofis IP/koordinatalari. Faqat admin o'zgartiradi. */
export const RulesPage: React.FC = () => {
  const { t } = useTranslation();
  const [rules, setRules] = useState<Rules | null>(null);
  const [defaults, setDefaults] = useState<Rules>({});
  const [canEdit, setCanEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await axios.get('/api/staff/rules');
      setRules(res.data.rules);
      setDefaults(res.data.defaults || {});
      setCanEdit(!!res.data.canEdit);
    } catch (e: any) {
      setError(e?.response?.data?.error || t('staff.error'));
    }
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!rules) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await axios.put('/api/staff/rules', rules);
      setRules(res.data.rules);
      setNotice(t('staff.saved'));
    } catch (e: any) {
      setError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setSaving(false);
    }
  };

  // Ofisda turib bosiladi: telefon/kompyuter joylashuvi ofis nuqtasi bo'ladi ("Saqlash" bosilgach kuchga kiradi)
  const [locating, setLocating] = useState(false);
  const useMyPlace = async () => {
    if (!rules) return;
    setLocating(true);
    setError('');
    const geo = await getGeo();
    setLocating(false);
    if (!geo) return setError(t('att.geo_required'));
    setRules({ ...rules, officeLat: geo.lat.toFixed(6), officeLng: geo.lng.toFixed(6) });
    setNotice(t('rules.place_set'));
  };

  return (
    <div>
      <PageHeader
        icon={<SlidersHorizontal />}
        title={t('title.rules')}
        description={canEdit ? t('rules.subtitle') : t('rules.readonly')}
        actions={
          canEdit && (
            <Button onClick={save} loading={saving} leftIcon={<Save className="h-4 w-4" />}>
              {t('staff.save')}
            </Button>
          )
        }
      />
      {notice && <p className="mb-3 rounded-control bg-success-soft px-4 py-2.5 text-sm font-medium text-success">{notice}</p>}
      {error && (
        <p role="alert" className="mb-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {!rules ? (
        !error && <LoadingBlock />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {GROUPS.map((g) => (
            <Card key={g.title}>
              <CardHeader title={t(g.title)} />
              <div className="space-y-4">
                {g.keys.map(({ key, type }) => (
                  <Field key={key} label={t(`rules.${key}`)} hint={defaults[key] ? t('rules.default', { value: defaults[key] }) : undefined}>
                    <Input
                      type={type === 'time' ? 'time' : 'text'}
                      inputMode={type === 'number' ? 'numeric' : undefined}
                      value={rules[key] ?? ''}
                      disabled={!canEdit}
                      onChange={(e) => setRules({ ...rules, [key]: e.target.value })}
                    />
                  </Field>
                ))}
                {g.title === 'rules.group_office' && (
                  <div className="rounded-control bg-surface-2 px-3 py-2.5 text-sm text-fg-secondary">
                    <p>{t('rules.place_hint')}</p>
                    {rules.officeLat && rules.officeLng && (
                      <a className="mt-1 inline-block text-brand underline" target="_blank" rel="noreferrer" href={`https://maps.google.com/?q=${rules.officeLat},${rules.officeLng}`}>
                        {t('rules.place_map')}
                      </a>
                    )}
                    {canEdit && (
                      <Button variant="secondary" size="sm" className="mt-2 block" onClick={useMyPlace} loading={locating}>
                        {t('rules.use_my_place')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default RulesPage;
