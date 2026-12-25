import React, { useEffect, useRef } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { lockDevice } from '../lib/deviceLock';
import { TvData, demoLoader, mountTvBoard } from '../components/tv/tvBoard';

/** TV dashboard — menyusiz to'liq ekran agentlar reytingi (1920×1080 ga moslashadi). ?demo=1 — namuna ma'lumot. */
export const TvPage: React.FC = () => {
  const host = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const tvOnly = user?.role === 'TV';
  const exit = useRef(() => {});
  exit.current = () => (tvOnly ? logout() : navigate('/'));

  useEffect(() => {
    if (!host.current) return;
    const demo = new URLSearchParams(window.location.search).get('demo') === '1';
    return mountTvBoard(host.current, {
      demo,
      load: demo ? demoLoader() : () => axios.get<TvData>('/api/tv/leaderboard', { timeout: 25_000 }).then((r) => r.data),
      onLock: lockDevice,
      exitLabel: tvOnly ? 'Chiqish' : 'ERP ga qaytish',
      onExit: () => exit.current(),
    });
  }, [tvOnly]);

  return <div ref={host} />;
};
