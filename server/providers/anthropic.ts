import {
  ProviderStreamError,
  classifyHttpError,
  classifyRuntimeError,
  type StreamRequest,
  type StreamResult,
} from './types.js';

export async function streamAnthropic(req: StreamRequest): Promise<StreamResult> {
  if (!req.apiKey) {
    throw new ProviderStreamError(
      'MISSING_KEY',
      'Chave de API não configurada para Anthropic (Claude). Adicione em Provedores e chaves ou no arquivo .env.'
    );
  }

  const endpoint = `${req.baseUrl.replace(/\/+$/, '')}/v1/messages`;

  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: 4096,
    stream: true,
    messages: req.messages.map((turn) => ({
      role: turn.role,
      content: turn.content,
    })),
  };

  if (req.systemPrompt.trim()) {
    body.system = req.systemPrompt.trim();
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': req.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw classifyHttpError('Anthropic (Claude)', response.status, errorText);
    }
    if (!response.body) {
      throw new ProviderStreamError('UPSTREAM', 'Anthropic não retornou stream de resposta.');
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
        if (!payload) continue;

        try {
          const parsed = JSON.parse(payload) as {
            type?: string;
            delta?: { type?: string; text?: string };
            message?: { usage?: { input_tokens?: number } };
            usage?: { output_tokens?: number };
            error?: { message?: string };
          };

          if (parsed.type === 'error' && parsed.error?.message) {
            throw new ProviderStreamError('UPSTREAM', `Anthropic: ${parsed.error.message}`);
          }
          if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta' && parsed.delta.text) {
            fullText += parsed.delta.text;
            req.onDelta(parsed.delta.text);
          }
          if (parsed.type === 'message_start' && typeof parsed.message?.usage?.input_tokens === 'number') {
            inputTokens = parsed.message.usage.input_tokens;
          }
          if (parsed.type === 'message_delta' && typeof parsed.usage?.output_tokens === 'number') {
            outputTokens = parsed.usage.output_tokens;
          }
        } catch (parseErr) {
          if (parseErr instanceof ProviderStreamError) throw parseErr;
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
    throw classifyRuntimeError('Anthropic (Claude)', err);
  }
}
