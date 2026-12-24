export type ProviderId = 'gemini' | 'openai' | 'anthropic' | 'xai' | 'custom';

export interface ProviderModelOption {
  id: string;
  label: string;
  note?: string;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  shortLabel: string;
  envVar: string;
  supportsBaseUrl: boolean;
  requiresKey: boolean;
  keyPlaceholder: string;
  models: ProviderModelOption[];
  defaultModel: string;
  baseUrl: string;
  configured: boolean;
  keySource: 'env' | 'saved' | 'none';
  maskedKey: string | null;
  envLocked: boolean;
}

export interface CompareTarget {
  provider: ProviderId;
  model: string;
}

export interface Conversation {
  id: string;
  title: string;
  provider: ProviderId;
  model: string;
  system_prompt: string;
  mode: 'single' | 'compare';
  compare_targets: string | null;
  created_at: number;
  updated_at: number;
  message_count?: number;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  provider: string | null;
  model: string | null;
  group_id: string | null;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  error_code: string | null;
  created_at: number;
  streaming?: boolean;
}

export interface AuthStatus {
  initialized: boolean;
  envManaged: boolean;
  authenticated: boolean;
}

export interface SseEventPayload {
  type: 'start' | 'delta' | 'done' | 'error';
  messageId?: string;
  groupId?: string;
  provider?: ProviderId;
  model?: string;
  text?: string;
  code?: string;
  message?: string | ChatMessage;
  storedMessage?: ChatMessage;
  latencyMs?: number;
  aborted?: boolean;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
  };
}
