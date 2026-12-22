import type {
  BootstrapState,
  CreateLiveResponse,
  KeyInfo,
  LiveConfig,
  LiveSession,
  LiveState,
  Region,
  Settings,
} from './contract.ts';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly hint?: string,
    readonly traceId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError('无法连接本地服务，请确认 CloneLive 后端正在运行');
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text.slice(0, 200) };
    }
  }
  if (!res.ok) {
    const o = (data ?? {}) as Record<string, unknown>;
    throw new ApiError(
      typeof o.error === 'string' ? o.error : `请求失败（HTTP ${res.status}）`,
      res.status,
      typeof o.hint === 'string' ? o.hint : undefined,
      typeof o.traceId === 'string' ? o.traceId : undefined,
    );
  }
  return data as T;
}

export const api = {
  bootstrap: () => req<BootstrapState>('/bootstrap'),

  addKey: (body: { key: string; region: Region; label?: string }) =>
    req<{ key: KeyInfo }>('/keys', { method: 'POST', body: JSON.stringify(body) }),
  verifyKey: (id: string) => req<{ key: KeyInfo }>(`/keys/${id}/verify`, { method: 'POST' }),
  activateKey: (id: string) => req<{ settings: Settings; activeKey: KeyInfo }>(`/keys/${id}/activate`, { method: 'POST' }),
  deleteKey: (id: string) => req<{ ok: true }>(`/keys/${id}`, { method: 'DELETE' }),

  saveSettings: (patch: Partial<Settings>) =>
    req<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(patch) }),

  createLive: (config: LiveConfig) =>
    req<CreateLiveResponse>('/live/sessions', { method: 'POST', body: JSON.stringify(config) }),

  listSessions: (limit = 100) => req<{ sessions: LiveSession[] }>(`/live/sessions?limit=${limit}`),
  getSession: (id: string) => req<{ session: LiveSession }>(`/live/sessions/${encodeURIComponent(id)}`),
  syncSession: (id: string) =>
    req<{ session: LiveSession }>(`/live/sessions/${encodeURIComponent(id)}/sync`, { method: 'POST' }),
  recordDemo: (body: {
    scene: string;
    prompt: string;
    resolution: string;
    startedAt: string;
    endedAt: string;
    durationSec: number;
  }) => req<{ session: LiveSession }>('/live/sessions/demo', { method: 'POST', body: JSON.stringify(body) }),
};

export type { LiveState };
