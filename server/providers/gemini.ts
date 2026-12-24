import { GoogleGenAI } from '@google/genai';
import {
  ProviderStreamError,
  classifyRuntimeError,
  type StreamRequest,
  type StreamResult,
} from './types.js';

export async function streamGemini(req: StreamRequest): Promise<StreamResult> {
  if (!req.apiKey) {
    throw new ProviderStreamError(
      'MISSING_KEY',
      'GEMINI_API_KEY não configurada no servidor. Defina GEMINI_API_KEY no arquivo .env (ou em Settings > Secrets).'
    );
  }

  const ai = new GoogleGenAI({
    apiKey: req.apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  // Build stateless multi-turn input following Interactions API format
  const lastTurn = req.messages[req.messages.length - 1];
  if (!lastTurn) {
    throw new ProviderStreamError('UPSTREAM', 'Nenhuma mensagem enviada para o Gemini.');
  }

  const input =
    req.messages.length === 1
      ? lastTurn.content
      : req.messages.map((turn) => ({
          type: turn.role === 'user' ? ('user_input' as const) : ('model_output' as const),
          content: [{ type: 'text' as const, text: turn.content }],
        }));

  try {
    const stream = await ai.interactions.create({
      model: req.model,
      input,
      system_instruction: req.systemPrompt.trim() || undefined,
      stream: true,
      store: false,
    });

    let fullText = '';
    let inputTokens: number | undefined;
    let outputTokens: number | undefined;

    for await (const event of stream) {
      if (req.signal.aborted) {
        throw new ProviderStreamError('ABORTED', 'Geração interrompida.');
      }

      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        req.onDelta(event.delta.text);
      } else if (event.event_type === 'interaction.completed') {
        const usage = (event.interaction as { usage?: { total_input_tokens?: number; total_output_tokens?: number } })?.usage;
        if (usage) {
          inputTokens = usage.total_input_tokens;
          outputTokens = usage.total_output_tokens;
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
    throw classifyRuntimeError('Google Gemini', err);
  }
}
