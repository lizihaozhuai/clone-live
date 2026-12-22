import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api.ts';
import type { BootstrapState, KeyInfo, LiveSession, Region, Settings } from '../lib/contract.ts';
import { DEFAULT_SETTINGS } from '../lib/contract.ts';

export type ToastTone = 'ok' | 'warn' | 'danger' | 'info';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  text: string;
  detail?: string;
}

interface AppValue {
  ready: boolean;
  error: string | null;
  version: string;
  dataDir: string;
  keys: KeyInfo[];
  activeKey: KeyInfo | null;
  settings: Settings;
  sessions: LiveSession[];
  toasts: ToastItem[];

  refreshBootstrap: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  upsertSession: (s: LiveSession) => void;
  addKey: (input: { key: string; region: Region; label?: string }) => Promise<KeyInfo>;
  verifyKey: (id: string) => Promise<KeyInfo>;
  activateKey: (id: string) => Promise<void>;
  deleteKey: (id: string) => Promise<void>;
  setDemoMode: (v: boolean) => Promise<void>;
  syncSession: (id: string) => Promise<LiveSession | null>;
  toast: (tone: ToastTone, text: string, detail?: string) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<AppValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState('0.1.0');
  const [dataDir, setDataDir] = useState('');
  const [keys, setKeys] = useState<KeyInfo[]>([]);
  const [activeKey, setActiveKey] = useState<KeyInfo | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(1);

  const toast = useCallback((tone: ToastTone, text: string, detail?: string) => {
    const id = toastId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, tone, text, detail }]);
    window.setTimeout(
      () => setToasts((prev) => prev.filter((t) => t.id !== id)),
      tone === 'danger' ? 6500 : 3800,
    );
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyBootstrap = useCallback((b: BootstrapState) => {
    setVersion(b.version);
    setDataDir(b.dataDir);
    setKeys(b.keys);
    setActiveKey(b.activeKey);
    setSettings(b.settings);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    const b = await api.bootstrap();
    applyBootstrap(b);
  }, [applyBootstrap]);

  const refreshSessions = useCallback(async () => {
    const r = await api.listSessions(200);
    setSessions(r.sessions);
  }, []);

  const upsertSession = useCallback((s: LiveSession) => {
    setSessions((prev) => {
      const idx = prev.findIndex((x) => x.id === s.id);
      if (idx === -1) return [s, ...prev];
      const next = prev.slice();
      next[idx] = s;
      return next;
    });
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [b, s] = await Promise.all([api.bootstrap(), api.listSessions(200)]);
        if (!alive) return;
        applyBootstrap(b);
        setSessions(s.sessions);
        setReady(true);
      } catch (err) {
        if (alive) setError((err as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [applyBootstrap]);

  const addKey = useCallback(
    async (input: { key: string; region: Region; label?: string }) => {
      const r = await api.addKey(input);
      await refreshBootstrap();
      return r.key;
    },
    [refreshBootstrap],
  );

  const verifyKey = useCallback(
    async (id: string) => {
      const r = await api.verifyKey(id);
      await refreshBootstrap();
      return r.key;
    },
    [refreshBootstrap],
  );

  const activateKey = useCallback(
    async (id: string) => {
      await api.activateKey(id);
      await refreshBootstrap();
    },
    [refreshBootstrap],
  );

  const deleteKey = useCallback(
    async (id: string) => {
      await api.deleteKey(id);
      await refreshBootstrap();
    },
    [refreshBootstrap],
  );

  const setDemoMode = useCallback(
    async (v: boolean) => {
      await api.saveSettings({ demoMode: v });
      await refreshBootstrap();
    },
    [refreshBootstrap],
  );

  const syncSession = useCallback(async (id: string) => {
    try {
      const r = await api.syncSession(id);
      setSessions((prev) => prev.map((s) => (s.id === r.session.id ? r.session : s)));
      return r.session;
    } catch (err) {
      const e = err as ApiError;
      toast('danger', '同步账单失败', e.message);
      return null;
    }
  }, [toast]);

  const value = useMemo<AppValue>(
    () => ({
      ready,
      error,
      version,
      dataDir,
      keys,
      activeKey,
      settings,
      sessions,
      toasts,
      refreshBootstrap,
      refreshSessions,
      upsertSession,
      addKey,
      verifyKey,
      activateKey,
      deleteKey,
      setDemoMode,
      syncSession,
      toast,
      dismissToast,
    }),
    [
      ready,
      error,
      version,
      dataDir,
      keys,
      activeKey,
      settings,
      sessions,
      toasts,
      refreshBootstrap,
      refreshSessions,
      upsertSession,
      addKey,
      verifyKey,
      activateKey,
      deleteKey,
      setDemoMode,
      syncSession,
      toast,
      dismissToast,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}
