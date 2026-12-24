import type {
  AuthStatus,
  ChatMessage,
  CompareTarget,
  Conversation,
  ProviderId,
  ProviderInfo,
  SseEventPayload,
} from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const message =
      typeof data.message === 'string'
        ? data.message
        : `Erro HTTP ${res.status} ao comunicar com o servidor.`;
    const code = typeof data.error === 'string' ? data.error : undefined;
    throw new ApiError(res.status, message, code);
  }
  return data as T;
}

export const api = {
  authStatus: (token?: string | null) => requestJson<AuthStatus>('/api/auth/status', {}, token),

  authSetup: (password: string) =>
    requestJson<{ token: string; expiresAt: number }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  authLogin: (password: string) =>
    requestJson<{ token: string; expiresAt: number }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  authLogout: (token: string | null) =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  changePassword: (token: string, currentPassword: string, newPassword: string) =>
    requestJson<{ ok: boolean; token: string; expiresAt: number }>(
      '/api/auth/password',
      {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      token
    ),

  listProviders: (token: string) =>
    requestJson<{ providers: ProviderInfo[]; allowPrivateEndpoints: boolean }>(
      '/api/providers',
      {},
      token
    ),

  updateProvider: (
    token: string,
    provider: ProviderId,
    payload: { apiKey?: string; clearKey?: boolean; baseUrl?: string; defaultModel?: string }
  ) =>
    requestJson<{ ok: boolean; providers: ProviderInfo[] }>(
      `/api/providers/${provider}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token
    ),

  listConversations: (token: string) =>
    requestJson<{ conversations: Conversation[] }>('/api/conversations', {}, token),

  createConversation: (
    token: string,
    payload: {
      provider?: ProviderId;
      model?: string;
      title?: string;
      systemPrompt?: string;
      mode?: 'single' | 'compare';
      compareTargets?: CompareTarget[];
    }
  ) =>
    requestJson<{ conversation: Conversation; messages: ChatMessage[] }>(
      '/api/conversations',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    ),

  getConversation: (token: string, id: string) =>
    requestJson<{ conversation: Conversation; messages: ChatMessage[] }>(
      `/api/conversations/${encodeURIComponent(id)}`,
      {},
      token
    ),

  updateConversation: (
    token: string,
    id: string,
    payload: Partial<{
      title: string;
      provider: ProviderId;
      model: string;
      systemPrompt: string;
      mode: 'single' | 'compare';
      compareTargets: CompareTarget[];
    }>
  ) =>
    requestJson<{ conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      token
    ),

  deleteConversation: (token: string, id: string) =>
    requestJson<{ ok: boolean }>(
      `/api/conversations/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    ),

  exportConversation: async (token: string, id: string, format: 'json' | 'md') => {
    const res = await fetch(
      `/api/conversations/${encodeURIComponent(id)}/export?format=${format}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!res.ok) {
      throw new ApiError(res.status, 'Não foi possível exportar a conversa.');
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match ? match[1] : `conversa.${format}`;

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  saveUserMessage: (token: string, conversationId: string, content: string) =>
    requestJson<{ message: ChatMessage; groupId: string; conversation: Conversation }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/user-message`,
      {
        method: 'POST',
        body: JSON.stringify({ content }),
      },
      token
    ),

  streamChat: async (
    token: string,
    payload: {
      conversationId: string;
      provider: ProviderId;
      model: string;
      groupId: string;
      replaceMessageId?: string;
    },
    signal: AbortSignal,
    onEvent: (evt: SseEventPayload) => void
  ): Promise<void> => {
    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let msg = `Erro HTTP ${res.status} ao iniciar stream.`;
      let code: string | undefined;
      try {
        const parsed = JSON.parse(errText) as { message?: string; error?: string };
        if (parsed.message) msg = parsed.message;
        if (parsed.error) code = parsed.error;
      } catch {
        // fallback message
      }
      throw new ApiError(res.status, msg, code);
    }

    if (!res.body) {
      throw new Error('Navegador não suportou leitura de stream.');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop() ?? '';

      for (const chunk of chunks) {
        const lines = chunk.split(/\r?\n/);
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const parsed = JSON.parse(jsonStr) as SseEventPayload;
            onEvent(parsed);
          } catch {
            // ignore malformed event chunk
          }
        }
      }
    }
  },
};
