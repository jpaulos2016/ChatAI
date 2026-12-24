import { PROVIDER_MAP } from '../config.js';
import { streamAnthropic } from './anthropic.js';
import { streamGemini } from './gemini.js';
import { streamOpenAiCompatible } from './openaiCompat.js';
import type { StreamRequest, StreamResult } from './types.js';

export async function runProviderStream(req: StreamRequest): Promise<StreamResult> {
  const meta = PROVIDER_MAP[req.provider];
  switch (req.provider) {
    case 'gemini':
      return streamGemini(req);
    case 'anthropic':
      return streamAnthropic(req);
    case 'openai':
      return streamOpenAiCompatible(req, meta.label, true);
    case 'xai':
      return streamOpenAiCompatible(req, meta.label, true);
    case 'custom':
      return streamOpenAiCompatible(req, meta.label, false);
  }
}
