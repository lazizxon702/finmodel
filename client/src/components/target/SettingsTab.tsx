import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Badge, Button, Card, CardHeader, Field, Input, LoadingBlock, Select, Table, TableContainer, TableEmpty, Tbody, Td, Th, Thead, Tr, cn } from '../ui';
import { formatDate, formatDateTime, todayYmd } from '../../utils/format';
import { ErrorLine, Notice, T, apiErr, fmtNum, useMeta } from './shared';

interface MetaSettings {
  agencyName: string;
  linkWindowDays: number;
  duplicateDays: number;
  cplThresholdUzs: number;
  graphVersion: string;
  pixelId: string | null;
  synonyms: Record<string, string>;
}
interface Account {
  id: string;
  adAccountId: string;
  pageId: string | null;
  name: string;
  currency: string;
  isActive: boolean;
  lastSyncOkAt: string | null;
  lastSyncError: string | null;
}
type Agent = { id: string; name: string; isActive: boolean };
interface SettingsData {
  settings: MetaSettings;
  accounts: Account[];
  agents: Agent[];
  token: { configured: boolean; masked: string | null; expiresAt: string | null; valid: boolean | null };
  webhook: { appSecret: boolean; verifyToken: boolean; cronSecret: boolean; path: string };
  secrets?: Record<SecretKind, { source: 'ENV' | 'SITE' | null; masked: string | null }>;
  lastSyncAt: string | null;
}
type SecretKind = 'access_token' | 'app_secret' | 'verify_token';
interface BindAd {
  adId: string;
  name: string;
  campaignId: string;
  campaignName: string | null;
  adsetName: string | null;
  status: string | null;
  agentId: string | null;
  bindMode: string;
  spend30: number;
}
interface Campaign {
  campaignId: string;
  name: string;
  status: string | null;
  splitMode: string;
  splitAgents: string[] | null;
  splitShares: Record<string, number> | null;
}
interface BindingsData {
  ads: BindAd[];
  campaigns: Campaign[];
  agents: Agent[];
}

const Flag: React.FC<{ ok: boolean | null; t: T }> = ({ ok, t }) =>
  ok == null ? <Badge tone="neutral">{t('target.unknown')}</Badge> : <Badge tone={ok ? 'success' : 'danger'}>{t(ok ? 'target.yes' : 'target.no')}</Badge>;

/** Target sozlamalari (faqat ADMIN): token holati, kabinetlar, umumiy sozlamalar, reklama → agent, kampaniya bo'linishi, valyuta kursi */
export const SettingsTab: React.FC<{ t: T; onChanged: () => void }> = ({ t, onChanged }) => {
  const { data, loading, error, reload } = useMeta<SettingsData>('settings', {}, t);
  return (
    <>
      <ErrorLine text={error} />
      {loading && !data ? (
        <LoadingBlock />
      ) : data ? (
        <div className="space-y-4">
          <SecretsCard data={data} t={t} onSaved={() => { reload(); onChanged(); }} />
          <StatusCard data={data} t={t} onSynced={() => { reload(); onChanged(); }} />
          <AccountsCard accounts={data.accounts} t={t} onChanged={reload} />
          <GeneralCard settings={data.settings} agents={data.agents} t={t} onSaved={() => { reload(); onChanged(); }} />
          <BindingsCard t={t} onChanged={onChanged} />
          <FxCard t={t} />
        </div>
      ) : null}
    </>
  );
};

// ── 0. Meta kalitlarini saytdan kiritish (bazada shifrlangan; faqat oxirgi 4 belgi ko'rinadi) ──
const SECRET_KINDS: SecretKind[] = ['access_token', 'app_secret', 'verify_token'];
const SecretsCard: React.FC<{ data: SettingsData; t: T; onSaved: () => void }> = ({ data, t, onSaved }) => {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const save = async (kind: SecretKind, value: string) => {
    setBusy(kind);
    setMsg(null);
    try {
      const r = await axios.put('/api/meta/secrets', { kind, value });
      setVals((v) => ({ ...v, [kind]: '' }));
      const c = r.data?.check;
      if (c) setMsg(c.isValid ? { tone: 'info', text: t('target.secret_ok') } : { tone: 'danger', text: t('target.secret_bad') + (c.error ? ` (${c.error})` : '') });
      else setMsg({ tone: 'info', text: value ? t('target.secret_saved') : t('target.secret_removed') });
      onSaved();
    } catch (e) {
      setMsg({ tone: 'danger', text: apiErr(e, t('target.save_error')) });
    } finally {
      setBusy('');
    }
  };
  return (
    <Card>
      <CardHeader title={t('target.secrets_title')} description={t('target.secrets_hint')} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="space-y-3">
        {SECRET_KINDS.map((k) => {
          const info = data.secrets?.[k];
          const fromEnv = info?.source === 'ENV';
          return (
            <div key={k} className="grid items-end gap-2 sm:grid-cols-[14rem_1fr_auto]">
              <div className="text-sm">
                <div className="font-medium">{t(`target.secret_${k}`)}</div>
                <div className="text-xs text-fg-muted">
                  {info?.source ? (
                    <>
                      <span className="font-mono">{info.masked || '••••'}</span> · {fromEnv ? t('target.secret_src_env') : t('target.secret_src_site')}
                    </>
                  ) : (
                    <Badge tone="danger">{t('target.not_set')}</Badge>
                  )}
                </div>
              </div>
              <Input
                type="password"
                autoComplete="new-password"
                value={vals[k] || ''}
                disabled={fromEnv || !!busy}
                placeholder={fromEnv ? t('target.secret_env_locked') : t('target.secret_placeholder')}
                onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))}
                className="font-mono"
              />
              <div className="flex gap-2">
                <Button size="sm" loading={busy === k} disabled={fromEnv || !!busy || !(vals[k] || '').trim()} onClick={() => save(k, (vals[k] || '').trim())}>
                  {t('target.secret_save')}
                </Button>
                {info?.source === 'SITE' && (
                  <Button size="sm" variant="secondary" leftIcon={<Trash2 className="h-4 w-4" />} disabled={!!busy} onClick={() => window.confirm(t('target.secret_remove_confirm')) && save(k, '')}>
                    {t('target.secret_remove')}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
};

// ── 1. Token, webhook va yangilash ──
const StatusCard: React.FC<{ data: SettingsData; t: T; onSynced: () => void }> = ({ data, t, onSynced }) => {
  const [busy, setBusy] = useState<'' | 'quick' | 'full'>('');
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const sync = async (full: boolean) => {
    setBusy(full ? 'full' : 'quick');
    setMsg(null);
    try {
      const r = await axios.post('/api/meta/sync', { full });
      const accs: { ok: boolean; adAccountId: string; error?: string }[] = r.data?.accounts || [];
      const bad = accs.filter((a) => !a.ok);
      setMsg({
        tone: bad.length ? 'danger' : 'info',
        text: t('target.sync_done', { ok: accs.length - bad.length, bad: bad.length }) + (bad.length ? ` — ${bad.map((a) => `${a.adAccountId}: ${a.error}`).join('; ')}` : ''),
      });
      onSynced();
    } catch (e) {
      setMsg({ tone: 'danger', text: apiErr(e, t('target.save_error')) });
    } finally {
      setBusy('');
    }
  };
  const tk = data.token;
  return (
    <Card>
      <CardHeader
        title={t('target.set_token')}
        actions={
          <>
            <Button size="sm" variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} loading={busy === 'quick'} disabled={!!busy} onClick={() => sync(false)}>
              {t('target.sync')}
            </Button>
            <Button size="sm" variant="secondary" loading={busy === 'full'} disabled={!!busy} onClick={() => sync(true)}>
              {t('target.sync_full')}
            </Button>
          </>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm lg:grid-cols-4">
        <div>
          <dt className="text-xs text-fg-muted">{t('target.token')}</dt>
          <dd className="font-medium">{tk.configured ? <span className="font-mono">{tk.masked || '••••'}</span> : <Badge tone="danger">{t('target.not_set')}</Badge>}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">{t('target.token_valid')}</dt>
          <dd><Flag ok={tk.valid} t={t} /></dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">{t('target.token_expires')}</dt>
          <dd className="font-medium">{tk.expiresAt ? formatDate(tk.expiresAt) : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">{t('target.last_sync')}</dt>
          <dd className="font-medium">{data.lastSyncAt ? formatDateTime(data.lastSyncAt) : '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">META_APP_SECRET</dt>
          <dd><Flag ok={data.webhook.appSecret} t={t} /></dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">META_VERIFY_TOKEN</dt>
          <dd><Flag ok={data.webhook.verifyToken} t={t} /></dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">CRON_SECRET</dt>
          <dd><Flag ok={data.webhook.cronSecret} t={t} /></dd>
        </div>
        <div>
          <dt className="text-xs text-fg-muted">Webhook</dt>
          <dd className="font-mono text-xs">{data.webhook.path}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-fg-muted">{t('target.token_note')}</p>
    </Card>
  );
};

// ── 2. Reklama kabinetlari ──
const AccountsCard: React.FC<{ accounts: Account[]; t: T; onChanged: () => void }> = ({ accounts, t, onChanged }) => {
  const empty = { adAccountId: '', pageId: '', name: '', currency: 'USD' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<Record<string, Partial<Account>>>({});

  const add = async () => {
    setBusy('add');
    setErr('');
    try {
      await axios.post('/api/meta/accounts', form);
      setForm(empty);
      onChanged();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy('');
    }
  };
  const update = async (id: string, body: Partial<Account>) => {
    setBusy(id);
    setErr('');
    try {
      await axios.put(`/api/meta/accounts/${id}`, body);
      setEdit((e) => {
        const n = { ...e };
        delete n[id];
        return n;
      });
      onChanged();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy('');
    }
  };
  const disable = async (id: string) => {
    setBusy(id);
    setErr('');
    try {
      await axios.delete(`/api/meta/accounts/${id}`);
      onChanged();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy('');
    }
  };
  const val = (a: Account, k: 'name' | 'pageId' | 'currency') => (edit[a.id]?.[k] ?? a[k] ?? '') as string;
  const setVal = (id: string, k: 'name' | 'pageId' | 'currency', v: string) => setEdit((e) => ({ ...e, [id]: { ...e[id], [k]: v } }));

  return (
    <Card padding="none">
      <CardHeader bordered title={t('target.accounts')} description={t('target.accounts_note')} />
      <div className="p-4 pb-0">
        <ErrorLine text={err} />
      </div>
      <TableContainer bare>
        <Table>
          <Thead>
            <Tr>
              <Th>{t('target.acc_id')}</Th>
              <Th>{t('target.acc_name')}</Th>
              <Th>{t('target.acc_page')}</Th>
              <Th>{t('target.acc_currency')}</Th>
              <Th>{t('target.last_sync')}</Th>
              <Th />
            </Tr>
          </Thead>
          <Tbody>
            {accounts.length === 0 && <TableEmpty colSpan={6} title={t('target.no_accounts')} />}
            {accounts.map((a) => (
              <Tr key={a.id} className={cn(!a.isActive && 'opacity-60')}>
                <Td className="font-mono text-xs">act_{a.adAccountId}</Td>
                <Td>
                  <Input value={val(a, 'name')} onChange={(e) => setVal(a.id, 'name', e.target.value)} className="min-w-[10rem]" />
                </Td>
                <Td>
                  <Input value={val(a, 'pageId')} onChange={(e) => setVal(a.id, 'pageId', e.target.value)} className="min-w-[9rem] font-mono" />
                </Td>
                <Td>
                  <Input value={val(a, 'currency')} onChange={(e) => setVal(a.id, 'currency', e.target.value)} className="w-20 uppercase" />
                </Td>
                <Td className="text-xs">
                  {a.lastSyncOkAt ? formatDateTime(a.lastSyncOkAt) : '—'}
                  {a.lastSyncError && <div className="text-danger">{a.lastSyncError}</div>}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  {edit[a.id] && (
                    <Button size="sm" onClick={() => update(a.id, edit[a.id])} loading={busy === a.id}>
                      {t('common.save')}
                    </Button>
                  )}
                  {a.isActive ? (
                    <Button size="sm" variant="ghost" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => disable(a.id)} disabled={busy === a.id}>
                      {t('target.disable')}
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => update(a.id, { isActive: true })} disabled={busy === a.id}>
                      {t('target.enable')}
                    </Button>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      </TableContainer>
      <div className="grid gap-3 border-t border-line p-4 sm:grid-cols-5 sm:items-end">
        <Field label={t('target.acc_id')} required>
          <Input value={form.adAccountId} onChange={(e) => setForm({ ...form, adAccountId: e.target.value })} placeholder="act_1234567890" />
        </Field>
        <Field label={t('target.acc_name')}>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t('target.acc_page')}>
          <Input value={form.pageId} onChange={(e) => setForm({ ...form, pageId: e.target.value })} />
        </Field>
        <Field label={t('target.acc_currency')}>
          <Input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className="uppercase" />
        </Field>
        <Button leftIcon={<Plus className="h-4 w-4" />} onClick={add} loading={busy === 'add'} disabled={!form.adAccountId.trim()}>
          {t('target.add_account')}
        </Button>
      </div>
    </Card>
  );
};

// ── 3. Umumiy sozlamalar va sinonimlar ──
const GeneralCard: React.FC<{ settings: MetaSettings; agents: Agent[]; t: T; onSaved: () => void }> = ({ settings, agents, t, onSaved }) => {
  const [s, setS] = useState(settings);
  const [syn, setSyn] = useState<{ alias: string; agent: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(false);
  useEffect(() => {
    setS(settings);
    setSyn(Object.entries(settings.synonyms || {}).map(([alias, agent]) => ({ alias, agent })));
  }, [settings]);

  const save = async () => {
    setBusy(true);
    setErr('');
    setOk(false);
    try {
      const synonyms: Record<string, string> = {};
      for (const r of syn) if (r.alias.trim() && r.agent.trim()) synonyms[r.alias.trim()] = r.agent.trim();
      await axios.put('/api/meta/settings', {
        agencyName: s.agencyName,
        linkWindowDays: Number(s.linkWindowDays),
        duplicateDays: Number(s.duplicateDays),
        cplThresholdUzs: Number(s.cplThresholdUzs),
        graphVersion: s.graphVersion,
        pixelId: s.pixelId || '',
        synonyms,
      });
      setOk(true);
      onSaved();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title={t('target.general')} actions={<Button size="sm" onClick={save} loading={busy}>{t('common.save')}</Button>} />
      <ErrorLine text={err} />
      {ok && <Notice tone="info">{t('target.saved')}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('target.set_agency')} hint={t('target.set_agency_hint')}>
          <Input value={s.agencyName} onChange={(e) => setS({ ...s, agencyName: e.target.value })} />
        </Field>
        <Field label={t('target.set_link_days')} hint={t('target.set_link_days_hint')}>
          <Input type="number" value={s.linkWindowDays} onChange={(e) => setS({ ...s, linkWindowDays: e.target.value as any })} />
        </Field>
        <Field label={t('target.set_dup_days')}>
          <Input type="number" value={s.duplicateDays} onChange={(e) => setS({ ...s, duplicateDays: e.target.value as any })} />
        </Field>
        <Field label={t('target.set_cpl')} hint={t('target.set_cpl_hint')}>
          <Input type="number" value={s.cplThresholdUzs} onChange={(e) => setS({ ...s, cplThresholdUzs: e.target.value as any })} />
        </Field>
        <Field label="Graph API">
          <Input value={s.graphVersion} onChange={(e) => setS({ ...s, graphVersion: e.target.value })} placeholder="v24.0" />
        </Field>
        <Field label="Pixel / Dataset ID">
          <Input value={s.pixelId || ''} onChange={(e) => setS({ ...s, pixelId: e.target.value })} />
        </Field>
      </div>
      <div className="mt-5">
        <h4 className="mb-1 text-sm font-semibold">{t('target.synonyms')}</h4>
        <p className="mb-2 text-xs text-fg-muted">{t('target.synonyms_hint')}</p>
        <div className="space-y-2">
          {syn.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Input
                value={r.alias}
                onChange={(e) => setSyn(syn.map((x, j) => (j === i ? { ...x, alias: e.target.value } : x)))}
                placeholder={t('target.syn_alias')}
                className="w-48"
              />
              <span className="text-fg-muted">→</span>
              <Select value={r.agent} onChange={(e) => setSyn(syn.map((x, j) => (j === i ? { ...x, agent: e.target.value } : x)))} className="w-56">
                <option value="">—</option>
                {/* Ro'yxatda yo'q eski nom ham saqlansin */}
                {r.agent && !agents.some((a) => a.name === r.agent) && <option value={r.agent}>{r.agent}</option>}
                {agents.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name}
                  </option>
                ))}
              </Select>
              <Button size="icon" variant="ghost" aria-label={t('target.remove')} onClick={() => setSyn(syn.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button size="sm" variant="soft" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setSyn([...syn, { alias: '', agent: '' }])}>
            {t('target.add_row')}
          </Button>
        </div>
      </div>
    </Card>
  );
};

// ── 4. Reklama → agent va kampaniya bo'linishi ──
const SPLIT_MODES = ['NONE', 'LEADS', 'EQUAL', 'MANUAL'];

const BindingsCard: React.FC<{ t: T; onChanged: () => void }> = ({ t, onChanged }) => {
  const { data, loading, error, reload } = useMeta<BindingsData>('bindings', {}, t);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('');

  const bind = async (adId: string, body: { agentId?: string | null; auto?: boolean }) => {
    setBusy(adId);
    setErr('');
    try {
      await axios.put(`/api/meta/ads/${adId}/agent`, body);
      reload();
      onChanged();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy('');
    }
  };

  if (loading && !data) return <LoadingBlock />;
  if (!data) return <ErrorLine text={error} />;
  const agentName = new Map(data.agents.map((a) => [a.id, a.name]));
  const ads = data.ads.filter((a) => !filter || a.agentId === filter || (filter === 'none' && !a.agentId));

  return (
    <>
      <Card padding="none">
        <CardHeader
          bordered
          title={t('target.bindings')}
          description={t('target.bindings_note')}
          actions={
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-auto">
              <option value="">{t('target.all_agents')}</option>
              <option value="none">{t('target.no_agent')}</option>
              {data.agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          }
        />
        <div className="px-4 pt-3">
          <ErrorLine text={err || error} />
        </div>
        <TableContainer bare maxHeightClass="max-h-[55vh]">
          <Table>
            <Thead>
              <Tr>
                <Th>{t('target.col_campaign')}</Th>
                <Th>{t('target.col_ad')}</Th>
                <Th>{t('target.col_ad_status')}</Th>
                <Th align="right">{t('target.spend30')}</Th>
                <Th>{t('target.bind_mode')}</Th>
                <Th>{t('target.col_agent')}</Th>
                <Th />
              </Tr>
            </Thead>
            <Tbody>
              {ads.length === 0 && <TableEmpty colSpan={7} title={t('target.empty')} />}
              {ads.map((a) => (
                <Tr key={a.adId} className={cn(!a.agentId && 'bg-warning-soft/40')}>
                  <Td className="max-w-[14rem]">
                    <div className="truncate">{a.campaignName || '—'}</div>
                    {a.adsetName && <div className="truncate text-xs text-fg-muted">{a.adsetName}</div>}
                  </Td>
                  <Td className="max-w-[16rem] truncate font-medium">{a.name}</Td>
                  <Td className="text-xs text-fg-secondary">{a.status || '—'}</Td>
                  <Td align="right" numeric>{fmtNum(a.spend30)}</Td>
                  <Td>
                    <Badge size="sm" tone={a.bindMode === 'MANUAL' ? 'violet' : a.bindMode === 'NAME' ? 'info' : 'neutral'}>{t(`target.bind_${a.bindMode}`)}</Badge>
                  </Td>
                  <Td>
                    <Select
                      value={a.agentId || ''}
                      disabled={busy === a.adId}
                      onChange={(e) => bind(a.adId, { agentId: e.target.value || null })}
                      className="min-w-[10rem]"
                      aria-label={t('target.col_agent')}
                    >
                      <option value="">{t('target.no_agent')}</option>
                      {a.agentId && !agentName.has(a.agentId) && <option value={a.agentId}>?</option>}
                      {data.agents.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                          {g.isActive ? '' : ` (${t('target.inactive')})`}
                        </option>
                      ))}
                    </Select>
                  </Td>
                  <Td>
                    {a.bindMode === 'MANUAL' && (
                      <Button size="sm" variant="ghost" onClick={() => bind(a.adId, { auto: true })} disabled={busy === a.adId}>
                        {t('target.auto')}
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </TableContainer>
      </Card>

      <Card padding="none">
        <CardHeader bordered title={t('target.campaigns')} description={t('target.split_note')} />
        <div className="divide-y divide-line">
          {data.campaigns.length === 0 && <p className="p-4 text-sm text-fg-muted">{t('target.empty')}</p>}
          {data.campaigns.map((c) => (
            <CampaignSplitRow key={c.campaignId} c={c} agents={data.agents} t={t} onSaved={() => { reload(); onChanged(); }} />
          ))}
        </div>
      </Card>
    </>
  );
};

const CampaignSplitRow: React.FC<{ c: Campaign; agents: Agent[]; t: T; onSaved: () => void }> = ({ c, agents, t, onSaved }) => {
  const [mode, setMode] = useState(c.splitMode || 'NONE');
  const [ids, setIds] = useState<string[]>(Array.isArray(c.splitAgents) ? c.splitAgents : []);
  const [shares, setShares] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(c.splitShares || {}).map(([k, v]) => [k, String(v)]))
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dirty =
    mode !== (c.splitMode || 'NONE') ||
    JSON.stringify([...ids].sort()) !== JSON.stringify([...(c.splitAgents || [])].sort()) ||
    (mode === 'MANUAL' && ids.some((id) => Number(shares[id] || 0) !== Number(c.splitShares?.[id] || 0)));
  const sum = ids.reduce((s, id) => s + (Number(shares[id]) || 0), 0);

  const toggle = (id: string) => setIds((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await axios.put(`/api/meta/campaigns/${c.campaignId}/split`, {
        mode,
        agentIds: mode === 'NONE' ? [] : ids,
        shares: Object.fromEntries(ids.map((id) => [id, Number(shares[id]) || 0])),
      });
      onSaved();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-[12rem] flex-1 font-medium">
          {c.name}
          {c.status && <span className="ml-2 text-xs font-normal text-fg-muted">{c.status}</span>}
        </span>
        <Select value={mode} onChange={(e) => setMode(e.target.value)} className="w-auto" aria-label={t('target.split_mode')}>
          {SPLIT_MODES.map((m) => (
            <option key={m} value={m}>
              {t(`target.split_${m}`)}
            </option>
          ))}
        </Select>
        <Button size="sm" onClick={save} loading={busy} disabled={!dirty}>
          {t('common.save')}
        </Button>
      </div>
      {mode !== 'NONE' && (
        <div className="flex flex-wrap gap-2">
          {agents
            .filter((a) => a.isActive || ids.includes(a.id))
            .map((a) => {
              const on = ids.includes(a.id);
              return (
                <div
                  key={a.id}
                  className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs', on ? 'border-accent bg-brand-soft text-accent' : 'border-line text-fg-secondary')}
                >
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input type="checkbox" checked={on} onChange={() => toggle(a.id)} />
                    {a.name}
                  </label>
                  {on && mode === 'MANUAL' && (
                    <span className="inline-flex items-center gap-0.5">
                      <input
                        type="number"
                        value={shares[a.id] ?? ''}
                        onChange={(e) => setShares({ ...shares, [a.id]: e.target.value })}
                        className="w-14 rounded border border-line-strong bg-surface px-1 py-0.5 text-right text-xs text-fg"
                      />
                      %
                    </span>
                  )}
                </div>
              );
            })}
        </div>
      )}
      {mode === 'MANUAL' && ids.length > 0 && (
        <p className={cn('text-xs', Math.abs(sum - 100) > 0.01 ? 'text-danger' : 'text-fg-muted')}>{t('target.split_sum', { sum })}</p>
      )}
      <ErrorLine text={err} />
    </div>
  );
};

// ── 5. Valyuta kursi ──
const FxCard: React.FC<{ t: T }> = ({ t }) => {
  const { data, loading, error, reload } = useMeta<{ ymd: string; currency: string; rate: string | number; source: string }[]>('fx', {}, t);
  const [form, setForm] = useState({ ymd: todayYmd(), currency: 'USD', rate: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const save = async () => {
    setBusy(true);
    setErr('');
    try {
      await axios.put('/api/meta/fx', { ...form, rate: Number(form.rate) });
      setForm({ ...form, rate: '' });
      reload();
    } catch (e) {
      setErr(apiErr(e, t('target.save_error')));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card padding="none">
      <CardHeader bordered title={t('target.fx')} description={t('target.fx_note')} />
      <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-4 sm:items-end">
        <Field label={t('target.col_date')}>
          <Input type="date" value={form.ymd} onChange={(e) => setForm({ ...form, ymd: e.target.value })} />
        </Field>
        <Field label={t('target.acc_currency')}>
          <Input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
        </Field>
        <Field label={t('target.fx_rate')}>
          <Input type="number" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} placeholder="12 050" />
        </Field>
        <Button onClick={save} loading={busy} disabled={!(Number(form.rate) > 0)}>
          {t('common.save')}
        </Button>
      </div>
      <div className="px-4 pt-3">
        <ErrorLine text={err || error} />
      </div>
      {loading && !data ? (
        <LoadingBlock />
      ) : (
        <TableContainer bare maxHeightClass="max-h-[40vh]">
          <Table>
            <Thead>
              <Tr>
                <Th>{t('target.col_date')}</Th>
                <Th>{t('target.acc_currency')}</Th>
                <Th align="right">{t('target.fx_rate')}</Th>
                <Th>{t('target.fx_source')}</Th>
              </Tr>
            </Thead>
            <Tbody>
              {(data || []).length === 0 && <TableEmpty colSpan={4} title={t('target.empty')} />}
              {(data || []).map((r) => (
                <Tr key={`${r.ymd}-${r.currency}`}>
                  <Td numeric>{formatDate(r.ymd)}</Td>
                  <Td>{r.currency}</Td>
                  <Td align="right" numeric>
                    {Number(r.rate).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}
                  </Td>
                  <Td>
                    <Badge size="sm" tone={r.source === 'CBU' ? 'neutral' : 'violet'}>{r.source}</Badge>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
};
