import net from 'node:net';
import { SERVER_CONFIG } from '../config.js';
import {
  ProviderStreamError,
  classifyHttpError,
  classifyRuntimeError,
  type StreamRequest,
  type StreamResult,
} from './types.js';

function isPrivateOrMetadataIp(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'metadata.google.internal' || lower === 'metadata.goog') return true;
  if (lower === '169.254.169.254') return true;

  if (lower === 'localhost' || lower === '::1') return true;

  const ipv = net.isIP(lower);
  if (ipv === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127) return true;
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 0) return true;
  }
  if (ipv === 6) {
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  }
  return false;
}

export function validateEndpointUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ProviderStreamError('INVALID_ENDPOINT', 'URL do endpoint customizado é inválida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ProviderStreamError(
      'INVALID_ENDPOINT',
      'O endpoint customizado deve usar http:// ou https://.'
    );
  }
  if (parsed.hostname === '169.254.169.254' || parsed.hostname.toLowerCase().includes('metadata.google')) {
    throw new ProviderStreamError('INVALID_ENDPOINT', 'Endpoint de metadados bloqueado.');
  }
  if (!SERVER_CONFIG.allowPrivateEndpoints && isPrivateOrMetadataIp(parsed.hostname)) {
    throw new ProviderStreamError(
      'INVALID_ENDPOINT',
      'Endereços locais/privados (como Ollama na LAN) estão bloqueados por padrão. Defina ALLOW_PRIVATE_ENDPOINTS=true no .env para permitir.'
    );
  }
  return parsed;
}

export async function streamOpenAiCompatible(
  req: StreamRequest,
  label: string,
  requireApiKey: boolean
): Promise<StreamResult> {
  if (requireApiKey && !req.apiKey) {
    throw new ProviderStreamError(
      'MISSING_KEY',
      `Chave de API não configurada para ${label}. Adicione em Provedores e chaves ou no arquivo .env.`
    );
  }

  const base = req.provider === 'custom' ? validateEndpointUrl(req.baseUrl).toString() : req.baseUrl;
  const endpoint = `${base.replace(/\/+$/, '')}/chat/completions`;

  const messages: Array<{ role: string; content: string }> = [];
  if (req.systemPrompt.trim()) {
    messages.push({ role: 'system', content: req.systemPrompt.trim() });
  }
  for (const turn of req.messages) {
    messages.push({ role: turn.role, content: turn.content });
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (req.apiKey) {
    headers.Authorization = `Bearer ${req.apiKey}`;
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: req.model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
      }),
      signal: req.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw classifyHttpError(label, response.status, errorText);
    }
    if (!response.body) {
      throw new ProviderStreamError('UPSTREAM', `${label} não retornou stream de resposta.`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;

        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
            error?: { message?: string };
          };
          if (parsed.error?.message) {
            throw new ProviderStreamError('UPSTREAM', `${label}: ${parsed.error.message}`);
          }
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            fullText += delta;
            req.onDelta(delta);
          }
          if (parsed.usage) {
            if (typeof parsed.usage.prompt_tokens === 'number') {
              inputTokens = parsed.usage.prompt_tokens;
            }
            if (typeof parsed.usage.completion_tokens === 'number') {
              outputTokens = parsed.usage.completion_tokens;
            }
          }
        } catch (parseErr) {
          if (parseErr instanceof ProviderStreamError) throw parseErr;
          // Ignore non-JSON SSE keepalives
        }
      }
    }

    return {
      fullText,
      usage:
        inputTokens !== undefined || outputTokens !== undefined
          ? { inputTokens, outputTokens }
          : undefined,
    };
  } catch (err) {
    if (req.signal.aborted) {
      throw new ProviderStreamError('ABORTED', 'Geração interrompida.');
    }
    throw classifyRuntimeError(label, err);
  }
}
