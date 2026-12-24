import path from 'node:path';

export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'xai' | 'custom';

export interface ProviderMeta {
  id: ProviderId;
  label: string;
  shortLabel: string;
  envVar: string;
  defaultBaseUrl: string;
  defaultModel: string;
  models: Array<{ id: string; label: string; note?: string }>;
  supportsBaseUrl: boolean;
  requiresKey: boolean;
  keyPlaceholder: string;
}

export const PROVIDERS: ProviderMeta[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    envVar: 'GEMINI_API_KEY',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-helium',
    models: [
      { id: 'gemini-helium', label: 'Gemini Helium', note: 'Rápido e equilibrado' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', note: 'Baixa latência' },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', note: 'Raciocínio avançado' },
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', note: 'Código e análise' },
    ],
    supportsBaseUrl: false,
    requiresKey: true,
    keyPlaceholder: 'AIza...',
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT)',
    shortLabel: 'OpenAI',
    envVar: 'OPENAI_API_KEY',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    models: [
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', note: 'Custo-benefício' },
      { id: 'gpt-4.1', label: 'GPT-4.1', note: 'Mais capaz' },
      { id: 'gpt-4o-mini', label: 'GPT-4o Mini', note: 'Rápido' },
      { id: 'gpt-4o', label: 'GPT-4o', note: 'Geral' },
      { id: 'o3-mini', label: 'o3-mini', note: 'Raciocínio' },
    ],
    supportsBaseUrl: false,
    requiresKey: true,
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    shortLabel: 'Claude',
    envVar: 'ANTHROPIC_API_KEY',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-20250514',
    models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', note: 'Equilibrado e código' },
      { id: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet', note: 'Versátil' },
      { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', note: 'Muito rápido' },
    ],
    supportsBaseUrl: false,
    requiresKey: true,
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'xai',
    label: 'xAI (Grok)',
    shortLabel: 'Grok',
    envVar: 'XAI_API_KEY',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    models: [
      { id: 'grok-3-mini', label: 'Grok 3 Mini', note: 'Rápido e econômico' },
      { id: 'grok-3', label: 'Grok 3', note: 'Mais capaz' },
      { id: 'grok-2-1212', label: 'Grok 2', note: 'Legado' },
    ],
    supportsBaseUrl: false,
    requiresKey: true,
    keyPlaceholder: 'xai-...',
  },
  {
    id: 'custom',
    label: 'OpenAI-Compatível',
    shortLabel: 'Custom',
    envVar: 'CUSTOM_OPENAI_API_KEY',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: [
      { id: 'openai/gpt-4o-mini', label: 'OpenRouter · GPT-4o Mini' },
      { id: 'meta-llama/llama-3.3-70b-instruct', label: 'OpenRouter · Llama 3.3 70B' },
      { id: 'deepseek/deepseek-chat', label: 'OpenRouter · DeepSeek V3' },
      { id: 'qwen2.5:7b', label: 'Ollama · qwen2.5:7b' },
    ],
    supportsBaseUrl: true,
    requiresKey: false,
    keyPlaceholder: 'sk-or-... (opcional para Ollama)',
  },
];

export const PROVIDER_MAP: Record<ProviderId, ProviderMeta> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p])
) as Record<ProviderId, ProviderMeta>;

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && value in PROVIDER_MAP;
}

export const SERVER_CONFIG = {
  port: Number.parseInt(process.env.PORT || '3000', 10) || 3000,
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.resolve(process.cwd(), 'data', 'mosaico.sqlite'),
  requestTimeoutMs: Math.min(
    Math.max(Number.parseInt(process.env.REQUEST_TIMEOUT_MS || '90000', 10) || 90000, 10000),
    300000
  ),
  rateLimitChatPerMin: Math.min(
    Math.max(Number.parseInt(process.env.RATE_LIMIT_CHAT_PER_MIN || '60', 10) || 60, 5),
    600
  ),
  rateLimitAuthPer15Min: Math.min(
    Math.max(Number.parseInt(process.env.RATE_LIMIT_AUTH_PER_15M || '15', 10) || 15, 3),
    100
  ),
  allowPrivateEndpoints: process.env.ALLOW_PRIVATE_ENDPOINTS === 'true',
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxMessageChars: 64000,
  maxSystemPromptChars: 12000,
  maxHistoryMessages: 40,
};
