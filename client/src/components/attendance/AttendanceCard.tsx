import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Camera, LogIn, LogOut, MapPin } from 'lucide-react';
import { useTranslation } from '../../context/LanguageContext';
import { Badge, Button, Card, Modal, type Tone } from '../ui';

/** Daqiqa → "7:30" (manfiy — "−1:15") */
export const fmtHours = (minutes: number) => {
  const m = Math.abs(Math.round(minutes));
  return `${minutes < 0 ? '−' : ''}${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

export const ATT_TONE: Record<string, Tone> = {
  PRESENT: 'success',
  ON_TIME: 'success',
  LATE_50: 'warning',
  LATE_0: 'danger',
  EARLY_LEAVE: 'danger',
  EXCUSED: 'info',
  UNEXCUSED: 'danger',
  DAY_OFF: 'neutral',
  ABSENT: 'danger',
  PENDING: 'neutral',
  NONE: 'neutral',
};

interface Today {
  employee: { id: string; fullName: string; position: string } | null;
  ymd: string;
  isDayOff?: boolean;
  day?: { status: string; share: number | null; checkIn: string | null; checkOut: string | null } | null;
  canCheckIn?: boolean;
  canCheckOut?: boolean;
  times?: { openFrom: string; windowFrom: string; windowTo: string; dailyHours: number; onTimeUntil?: string; late50Until?: string; leaveFrom?: string };
  /** Erkin ish vaqti (faqat registratorlar); false — eski qoida (o'z vaqtida / kech) */
  flex?: boolean;
  /** Bugun ishlagan daqiqa (erkin ish vaqti) */
  workedMinutes?: number;
}

/** Brauzer joylashuvi — 23.12.2026 dan MAJBURIY (server ofis radiusini tekshiradi). Rad etilsa yoki topilmasa — null. */
export function getGeo(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

/**
 * "Keldim / Ketdim" kartasi (bosh sahifa va Davomat sahifasi). Belgi: old kamera selfisi (getUserMedia —
 * galereyadan yuklab bo'lmaydi) + server tomonda ofis IP yoki ofis radiusidagi geolokatsiya tekshiruvi.
 * `hideWhenUnlinked` — login xodimga biriktirilmagan bo'lsa karta umuman ko'rsatilmaydi (dashbord uchun).
 */
export const AttendanceCard: React.FC<{ hideWhenUnlinked?: boolean; onChanged?: () => void }> = ({ hideWhenUnlinked, onChanged }) => {
  const { t } = useTranslation();
  const [today, setToday] = useState<Today | null>(null);
  const [mode, setMode] = useState<'in' | 'out' | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [camError, setCamError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const load = useCallback(() => {
    axios
      .get('/api/attendance/today')
      .then((res) => setToday(res.data))
      .catch(() => setToday({ employee: null, ymd: '' }));
  }, []);
  useEffect(load, [load]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
  };

  // Oyna ochilganda old kamera yoqiladi, yopilganda o'chadi
  useEffect(() => {
    if (!mode) return;
    let cancelled = false;
    setCamError('');
    setError('');
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      })
      .catch(() => setCamError(t('att.camera_error')));
    if (!navigator.mediaDevices?.getUserMedia) setCamError(t('att.camera_error'));
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [mode, t]);

  const submit = async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current || !video.videoWidth) {
      setCamError(t('att.camera_error'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      // Kadr: 480px kenglikda JPEG (hajmi kichik, yuz aniq ko'rinadi)
      const w = 480;
      const h = Math.round((video.videoHeight / video.videoWidth) * w);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')!.drawImage(video, 0, 0, w, h);
      const selfie = canvas.toDataURL('image/jpeg', 0.75);
      setLocating(true);
      const geo = await getGeo();
      setLocating(false);
      if (!geo) {
        setError(t('att.geo_required'));
        return;
      }
      await axios.post(`/api/attendance/check-${mode}`, { selfie, ...geo });
      setMode(null);
      load();
      onChanged?.();
    } catch (e: any) {
      setLocating(false);
      setError(e?.response?.data?.error || t('staff.error'));
    } finally {
      setBusy(false);
    }
  };

  if (!today) return null;
  if (!today.employee) {
    if (hideWhenUnlinked) return null;
    return (
      <Card className="mb-4">
        <p className="text-sm text-fg-secondary">{t('att.not_linked')}</p>
      </Card>
    );
  }

  const day = today.day;
  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-fg-secondary">
              {t('att.today')} · {today.employee.fullName}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {day ? (
                <>
                  <Badge tone={ATT_TONE[day.status] || 'neutral'} dot>
                    {t(`att.status.${day.status}`, day.status)}
                  </Badge>
                  {day.checkIn && <span className="fm-num text-sm font-semibold text-fg">{t('att.in_at', { time: day.checkIn })}</span>}
                  {day.checkOut && <span className="fm-num text-sm font-semibold text-fg">{t('att.out_at', { time: day.checkOut })}</span>}
                  {day.checkIn && today.flex !== false && <span className="fm-num text-sm text-fg-secondary">{t('att.worked_today', { time: fmtHours(today.workedMinutes || 0) })}</span>}
                </>
              ) : today.isDayOff ? (
                <span className="text-sm text-fg-muted">{t('att.day_off')}</span>
              ) : !today.canCheckIn && today.times ? (
                <span className="text-sm text-fg-muted">{t('att.opens_at', { time: today.times.openFrom })}</span>
              ) : null}
            </div>
            {today.times && (
              <p className="mt-1.5 text-xs text-fg-muted">
                {today.flex === false
                  ? t('att.times_hint_strict', { onTime: today.times.onTimeUntil || '', late: today.times.late50Until || '', leave: today.times.leaveFrom || '' })
                  : t('att.times_hint', { from: today.times.windowFrom, to: today.times.windowTo, hours: today.times.dailyHours })}
              </p>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="lg" disabled={!today.canCheckIn} onClick={() => setMode('in')} leftIcon={<LogIn className="h-5 w-5" />}>
              {t('att.check_in')}
            </Button>
            <Button size="lg" variant="secondary" disabled={!today.canCheckOut} onClick={() => setMode('out')} leftIcon={<LogOut className="h-5 w-5" />}>
              {t('att.check_out')}
            </Button>
          </div>
        </div>
      </Card>

      <Modal
        open={mode !== null}
        onClose={() => !busy && setMode(null)}
        title={`${t('att.camera_title')} — ${mode === 'out' ? t('att.check_out') : t('att.check_in')}`}
        description={t('att.camera_hint')}
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMode(null)} disabled={busy}>
              {t('staff.cancel')}
            </Button>
            <Button onClick={submit} loading={busy} disabled={!!camError} leftIcon={<Camera className="h-4 w-4" />}>
              {t('att.take')}
            </Button>
          </div>
        }
      >
        <div className="overflow-hidden rounded-card bg-surface-2">
          {/* Ko'zgu ko'rinishi (old kamera) */}
          <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full -scale-x-100 object-cover" />
        </div>
        {locating && (
          <p className="mt-3 flex items-center gap-2 text-sm text-fg-muted">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            {t('att.locating')}
          </p>
        )}
        {(camError || error) && (
          <p role="alert" className="mt-3 rounded-control bg-danger-soft px-4 py-2.5 text-sm font-medium text-danger">
            {camError || error}
          </p>
        )}
      </Modal>
    </>
  );
};

export default AttendanceCard;
