import type { ProviderId } from '../config.js';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface StreamRequest {
  provider: ProviderId;
  model: string;
  apiKey: string | null;
  baseUrl: string;
  systemPrompt: string;
  messages: ChatTurn[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

export interface StreamResult {
  fullText: string;
  usage?: StreamUsage;
}

export type AdapterErrorCode =
  | 'MISSING_KEY'
  | 'INVALID_KEY'
  | 'QUOTA'
  | 'MODEL_NOT_FOUND'
  | 'INVALID_ENDPOINT'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK'
  | 'UPSTREAM';

export class ProviderStreamError extends Error {
  code: AdapterErrorCode;
  status?: number;

  constructor(code: AdapterErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ProviderStreamError';
    this.code = code;
    this.status = status;
  }
}

export function classifyHttpError(
  providerLabel: string,
  status: number,
  rawBody: string
): ProviderStreamError {
  let detail = '';
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
    else if (parsed.message) detail = parsed.message;
  } catch {
    detail = rawBody.slice(0, 240);
  }
  const cleanDetail = detail ? ` Detalhe: ${detail.slice(0, 200)}` : '';

  if (status === 401 || status === 403) {
    return new ProviderStreamError(
      'INVALID_KEY',
      `Chave de API inválida ou sem permissão em ${providerLabel} (HTTP ${status}). Verifique em Provedores e chaves ou no .env.${cleanDetail}`,
      status
    );
  }
  if (status === 429) {
    return new ProviderStreamError(
      'QUOTA',
      `Limite de requisições ou quota atingido em ${providerLabel} (HTTP 429). Aguarde ou verifique seu plano/faturamento.${cleanDetail}`,
      status
    );
  }
  if (status === 404) {
    return new ProviderStreamError(
      'MODEL_NOT_FOUND',
      `Modelo ou endpoint não encontrado em ${providerLabel} (HTTP 404). Confirme o nome do modelo selecionado.${cleanDetail}`,
      status
    );
  }
  return new ProviderStreamError(
    'UPSTREAM',
    `Erro na API de ${providerLabel} (HTTP ${status}).${cleanDetail}`,
    status
  );
}

export function classifyRuntimeError(providerLabel: string, err: unknown): ProviderStreamError {
  if (err instanceof ProviderStreamError) return err;
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return new ProviderStreamError('ABORTED', 'Geração interrompida.');
    }
    if (err.name === 'TimeoutError' || /timeout|ETIMEDOUT/i.test(err.message)) {
      return new ProviderStreamError(
        'TIMEOUT',
        `Tempo limite excedido aguardando resposta de ${providerLabel}.`
      );
    }
    const maybeStatus = (err as { status?: number }).status;
    if (typeof maybeStatus === 'number' && maybeStatus >= 400) {
      return classifyHttpError(providerLabel, maybeStatus, err.message);
    }
    if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(err.message)) {
      return new ProviderStreamError(
        'INVALID_KEY',
        `Chave de API inválida ou sem permissão em ${providerLabel}. Verifique a configuração no servidor (.env).`
      );
    }
    if (/RESOURCE_EXHAUSTED|quota|rate limit/i.test(err.message)) {
      return new ProviderStreamError(
        'QUOTA',
        `Quota ou limite de uso atingido em ${providerLabel}. Tente outro modelo ou aguarde.`
      );
    }
    if (/NOT_FOUND/i.test(err.message)) {
      return new ProviderStreamError(
        'MODEL_NOT_FOUND',
        `Modelo não encontrado em ${providerLabel}. Verifique o identificador do modelo.`
      );
    }
    return new ProviderStreamError(
      'NETWORK',
      `Falha de conexão com ${providerLabel}: ${err.message.slice(0, 200)}`
    );
  }
  return new ProviderStreamError('UPSTREAM', `Erro inesperado ao chamar ${providerLabel}.`);
}
