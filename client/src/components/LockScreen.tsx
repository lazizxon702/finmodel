import React, { useState } from 'react';
import { AlertCircle, Lock } from 'lucide-react';
import { useTranslation } from '../context/LanguageContext';
import { unlockDevice } from '../lib/deviceLock';
import { Button, Field, Input } from './ui';

/** Bloklangan qurilma: saytning hech bir sahifasi chizilmaydi, faqat admin login/parol oynasi */
export const LockScreen: React.FC = () => {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await unlockDevice(username, password);
    } catch (err: any) {
      setPassword('');
      setError(err?.response?.data?.error || t('auth.lock_offline'));
      setLoading(false);
    }
  };

  return (
    <div className="fm-nav flex min-h-screen items-center justify-center px-4 py-8">
      <form onSubmit={submit} autoComplete="off" className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-fg shadow-raised sm:p-8">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand text-white">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-center font-display text-2xl font-bold">{t('auth.lock_title')}</h1>
        <p className="mt-1 text-center text-sm text-fg-muted">{t('auth.lock_hint')}</p>
        <div className="mt-6 space-y-4">
          <Field label={t('auth.username')}>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" autoCapitalize="none" required />
          </Field>
          <Field label={t('auth.password')}>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
          </Field>
          {error && (
            <p role="alert" className="flex items-start gap-2 text-sm text-danger">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {error}
            </p>
          )}
          <Button type="submit" loading={loading} className="w-full">
            {t('auth.lock_open')}
          </Button>
        </div>
      </form>
    </div>
  );
};
