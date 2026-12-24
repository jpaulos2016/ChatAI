import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  PROVIDER_MAP,
  PROVIDERS,
  SERVER_CONFIG,
  isProviderId,
  type ProviderId,
} from './server/config.js';
import {
  addMessage,
  createConversation,
  deleteConversation,
  deleteMessage,
  getConversation,
  getStoredProviderConfig,
  initDatabase,
  listConversations,
  listMessages,
  maskSecret,
  decryptSecret,
  resolveProviderCredentials,
  updateConversation,
  upsertProviderConfig,
} from './server/db.js';
import {
  changeLocalPassword,
  createRateLimiter,
  extractBearerToken,
  getAuthStatus,
  isRequestAuthenticated,
  issueSession,
  requireAuth,
  revokeSession,
  setupInitialPassword,
  verifyAdminPassword,
} from './server/auth.js';
import { runProviderStream } from './server/providers/index.js';
import { validateEndpointUrl } from './server/providers/openaiCompat.js';
import { ProviderStreamError, type ChatTurn } from './server/providers/types.js';

function sanitizeId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(trimmed)) return null;
  return trimmed;
}

function buildProviderStatusPayload() {
  return PROVIDERS.map((meta) => {
    const resolved = resolveProviderCredentials(meta.id);
    const stored = getStoredProviderConfig(meta.id);
    const savedKey = stored ? decryptSecret(stored.api_key_enc) : null;
    return {
      id: meta.id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      envVar: meta.envVar,
      supportsBaseUrl: meta.supportsBaseUrl,
      requiresKey: meta.requiresKey,
      keyPlaceholder: meta.keyPlaceholder,
      models: meta.models,
      defaultModel: resolved.defaultModel,
      baseUrl: resolved.baseUrl,
      configured: meta.requiresKey ? Boolean(resolved.apiKey) : Boolean(resolved.baseUrl),
      keySource: resolved.source,
      maskedKey: resolved.source === 'saved' ? maskSecret(savedKey) : resolved.source === 'env' ? `(${meta.envVar})` : null,
      envLocked: meta.id === 'gemini' && resolved.source === 'env',
    };
  });
}

function autoTitleFromPrompt(prompt: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Nova conversa';
  return clean.length > 52 ? `${clean.slice(0, 52).trim()}…` : clean;
}

function sendSse(res: Response, payload: Record<string, unknown>): void {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function sanitizeCompareTargets(raw: unknown): Array<{ provider: ProviderId; model: string }> {
  if (!Array.isArray(raw)) return [];
  const valid: Array<{ provider: ProviderId; model: string }> = [];
  for (const item of raw.slice(0, 3)) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { provider?: unknown; model?: unknown };
    if (!isProviderId(candidate.provider)) continue;
    const modelStr =
      typeof candidate.model === 'string' && candidate.model.trim()
        ? candidate.model.trim().slice(0, 140)
        : PROVIDER_MAP[candidate.provider].defaultModel;
    valid.push({ provider: candidate.provider, model: modelStr });
  }
  return valid;
}

async function startServer(): Promise<void> {
  await initDatabase();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (kept iframe-friendly without X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '512kb' }));

  const authLimiter = createRateLimiter({
    maxRequests: SERVER_CONFIG.rateLimitAuthPer15Min,
    windowMs: 15 * 60 * 1000,
    message: 'Muitas tentativas de autenticação. Aguarde alguns minutos e tente novamente.',
  });

  const chatLimiter = createRateLimiter({
    maxRequests: SERVER_CONFIG.rateLimitChatPerMin,
    windowMs: 60 * 1000,
    message: 'Limite de mensagens por minuto atingido. Aguarde alguns segundos.',
  });

  // ---------- Health ----------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  // ---------- Auth ----------
  app.get('/api/auth/status', (req, res) => {
    const status = getAuthStatus();
    const authenticated = isRequestAuthenticated(req);
    res.json({
      initialized: status.initialized,
      envManaged: status.envManaged,
      authenticated,
    });
  });

  app.post('/api/auth/setup', authLimiter, async (req, res) => {
    try {
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (password.length < 6) {
        res.status(400).json({
          error: 'WEAK_PASSWORD',
          message: 'Use uma senha com pelo menos 6 caracteres.',
        });
        return;
      }
      if (password.length > 200) {
        res.status(400).json({
          error: 'INVALID_PASSWORD',
          message: 'Senha muito longa.',
        });
        return;
      }

      await setupInitialPassword(password);
      const session = issueSession();
      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_INITIALIZED') {
        res.status(409).json({
          error: 'ALREADY_INITIALIZED',
          message: 'A senha de acesso já foi configurada.',
        });
        return;
      }
      res.status(500).json({
        error: 'SETUP_FAILED',
        message: 'Não foi possível salvar a senha inicial.',
      });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    try {
      const status = getAuthStatus();
      if (!status.initialized) {
        res.status(409).json({
          error: 'NOT_INITIALIZED',
          message: 'Configure a senha inicial antes de entrar.',
        });
        return;
      }
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const valid = await verifyAdminPassword(password);
      if (!valid) {
        res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: 'Senha incorreta.',
        });
        return;
      }
      const session = issueSession();
      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
      });
    } catch {
      res.status(500).json({
        error: 'LOGIN_FAILED',
        message: 'Erro ao validar sessão.',
      });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSession(token);
    res.json({ ok: true });
  });

  app.post('/api/auth/password', requireAuth, authLimiter, async (req, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 6 || newPassword.length > 200) {
      res.status(400).json({
        error: 'WEAK_PASSWORD',
        message: 'A nova senha deve ter entre 6 e 200 caracteres.',
      });
      return;
    }

    try {
      const ok = await changeLocalPassword(currentPassword, newPassword);
      if (!ok) {
        res.status(401).json({
          error: 'INVALID_CREDENTIALS',
          message: 'Senha atual incorreta.',
        });
        return;
      }
      const freshSession = issueSession();
      res.json({
        ok: true,
        token: freshSession.token,
        expiresAt: freshSession.expiresAt,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'ENV_MANAGED') {
        res.status(400).json({
          error: 'ENV_MANAGED',
          message: 'A senha é controlada por ADMIN_PASSWORD no arquivo .env.',
        });
        return;
      }
      res.status(500).json({
        error: 'PASSWORD_CHANGE_FAILED',
        message: 'Não foi possível alterar a senha.',
      });
    }
  });

  // ---------- Protected Provider Configs ----------
  app.get('/api/providers', requireAuth, (_req, res) => {
    res.json({
      providers: buildProviderStatusPayload(),
      allowPrivateEndpoints: SERVER_CONFIG.allowPrivateEndpoints,
    });
  });

  app.put('/api/providers/:provider', requireAuth, (req, res) => {
    const providerId = req.params.provider;
    if (!isProviderId(providerId)) {
      res.status(400).json({ error: 'INVALID_PROVIDER', message: 'Provedor inválido.' });
      return;
    }

    const body = req.body as {
      apiKey?: unknown;
      clearKey?: unknown;
      baseUrl?: unknown;
      defaultModel?: unknown;
    };

    let baseUrl: string | null | undefined = undefined;
    if (providerId === 'custom' && typeof body.baseUrl === 'string') {
      const trimmed = body.baseUrl.trim();
      if (trimmed.length > 0) {
        try {
          validateEndpointUrl(trimmed);
          baseUrl = trimmed.replace(/\/+$/, '');
        } catch (err) {
          res.status(400).json({
            error: 'INVALID_ENDPOINT',
            message: err instanceof Error ? err.message : 'URL inválida.',
          });
          return;
        }
      } else {
        baseUrl = null;
      }
    }

    const defaultModel =
      typeof body.defaultModel === 'string'
        ? body.defaultModel.trim().slice(0, 140) || null
        : undefined;

    let keepExistingKey = true;
    let apiKey: string | null = null;

    if (body.clearKey === true) {
      keepExistingKey = false;
      apiKey = null;
    } else if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
      if (providerId === 'gemini') {
        res.status(400).json({
          error: 'GEMINI_ENV_ONLY',
          message:
            'A chave do Google Gemini é gerenciada pela variável de ambiente GEMINI_API_KEY no servidor (.env).',
        });
        return;
      }
      keepExistingKey = false;
      apiKey = body.apiKey.trim().slice(0, 400);
    }

    upsertProviderConfig({
      provider: providerId,
      apiKey,
      keepExistingKey,
      baseUrl,
      defaultModel,
    });

    res.json({
      ok: true,
      providers: buildProviderStatusPayload(),
    });
  });

  // ---------- Conversations ----------
  app.get('/api/conversations', requireAuth, (_req, res) => {
    res.json({ conversations: listConversations() });
  });

  app.post('/api/conversations', requireAuth, (req, res) => {
    const provider = isProviderId(req.body?.provider) ? req.body.provider : 'gemini';
    const resolved = resolveProviderCredentials(provider);
    const model =
      typeof req.body?.model === 'string' && req.body.model.trim()
        ? req.body.model.trim().slice(0, 140)
        : resolved.defaultModel;
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : 'Nova conversa';
    const systemPrompt =
      typeof req.body?.systemPrompt === 'string'
        ? req.body.systemPrompt.slice(0, SERVER_CONFIG.maxSystemPromptChars)
        : '';
    const mode = req.body?.mode === 'compare' ? 'compare' : 'single';
    const targets = sanitizeCompareTargets(req.body?.compareTargets);

    const id = `c_${crypto.randomBytes(10).toString('hex')}`;
    const conv = createConversation({
      id,
      title,
      provider,
      model,
      systemPrompt,
      mode,
      compareTargets: targets.length > 0 ? JSON.stringify(targets) : null,
    });
    res.status(201).json({ conversation: conv, messages: [] });
  });

  app.get('/api/conversations/:id', requireAuth, (req, res) => {
    const id = sanitizeId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
      return;
    }
    const conv = getConversation(id);
    if (!conv) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Conversa não encontrada.' });
      return;
    }
    const messages = listMessages(id);
    res.json({ conversation: conv, messages });
  });

  app.patch('/api/conversations/:id', requireAuth, (req, res) => {
    const id = sanitizeId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
      return;
    }

    const patch: Parameters<typeof updateConversation>[1] = {};
    if (typeof req.body?.title === 'string') {
      patch.title = req.body.title.trim().slice(0, 120) || 'Nova conversa';
    }
    if (isProviderId(req.body?.provider)) {
      patch.provider = req.body.provider;
    }
    if (typeof req.body?.model === 'string' && req.body.model.trim()) {
      patch.model = req.body.model.trim().slice(0, 140);
    }
    if (typeof req.body?.systemPrompt === 'string') {
      patch.systemPrompt = req.body.systemPrompt.slice(0, SERVER_CONFIG.maxSystemPromptChars);
    }
    if (req.body?.mode === 'single' || req.body?.mode === 'compare') {
      patch.mode = req.body.mode;
    }
    if (Array.isArray(req.body?.compareTargets)) {
      const sanitized = sanitizeCompareTargets(req.body.compareTargets);
      patch.compareTargets = JSON.stringify(sanitized);
    }

    const updated = updateConversation(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Conversa não encontrada.' });
      return;
    }
    res.json({ conversation: updated });
  });

  app.delete('/api/conversations/:id', requireAuth, (req, res) => {
    const id = sanitizeId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
      return;
    }
    const ok = deleteConversation(id);
    if (!ok) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Conversa não encontrada.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/conversations/:id/export', requireAuth, (req, res) => {
    const id = sanitizeId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
      return;
    }
    const conv = getConversation(id);
    if (!conv) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Conversa não encontrada.' });
      return;
    }
    const messages = listMessages(id);
    const format = req.query.format === 'md' ? 'md' : 'json';
    const slug = conv.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'conversa';

    if (format === 'md') {
      const lines: string[] = [
        `# ${conv.title}`,
        '',
        `- Provedor padrão: ${conv.provider} (${conv.model})`,
        `- Exportado em: ${new Date().toISOString()}`,
      ];
      if (conv.system_prompt) {
        lines.push(`- Instrução de sistema: ${conv.system_prompt}`);
      }
      lines.push('', '---', '');
      for (const msg of messages) {
        if (msg.role === 'user') {
          lines.push(`## Você`, '', msg.content, '');
        } else {
          const meta = [msg.provider, msg.model, msg.latency_ms ? `${(msg.latency_ms / 1000).toFixed(1)}s` : null]
            .filter(Boolean)
            .join(' · ');
          lines.push(`## Assistente${meta ? ` (${meta})` : ''}`, '', msg.content, '');
        }
      }
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.md"`);
      res.send(lines.join('\n'));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.json"`);
    res.send(JSON.stringify({ conversation: conv, messages, exportedAt: new Date().toISOString() }, null, 2));
  });

  // ---------- Save User Message (supports single & parallel multi-model compare) ----------
  app.post('/api/conversations/:id/user-message', requireAuth, chatLimiter, (req, res) => {
    const id = sanitizeId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Identificador inválido.' });
      return;
    }
    const conv = getConversation(id);
    if (!conv) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Conversa não encontrada.' });
      return;
    }

    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content) {
      res.status(400).json({ error: 'EMPTY_MESSAGE', message: 'Escreva uma mensagem antes de enviar.' });
      return;
    }
    if (content.length > SERVER_CONFIG.maxMessageChars) {
      res.status(400).json({
        error: 'MESSAGE_TOO_LONG',
        message: `Mensagem excede o limite de ${SERVER_CONFIG.maxMessageChars} caracteres.`,
      });
      return;
    }

    const existingMessages = listMessages(id);
    if (existingMessages.length === 0 && (conv.title === 'Nova conversa' || !conv.title.trim())) {
      updateConversation(id, { title: autoTitleFromPrompt(content) });
    }

    const groupId = `g_${crypto.randomBytes(8).toString('hex')}`;
    const userMsg = addMessage({
      id: `m_${crypto.randomBytes(10).toString('hex')}`,
      conversationId: id,
      role: 'user',
      content,
      groupId,
    });

    res.status(201).json({
      message: userMsg,
      groupId,
      conversation: getConversation(id),
    });
  });

  // ---------- Unified SSE Chat Streaming ----------
  app.post('/api/chat/stream', requireAuth, chatLimiter, async (req: Request, res: Response) => {
    const conversationId = sanitizeId(req.body?.conversationId);
    const provider = req.body?.provider;
    const modelRaw = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
    const groupId = sanitizeId(req.body?.groupId) || `g_${crypto.randomBytes(8).toString('hex')}`;
    const replaceMessageId = sanitizeId(req.body?.replaceMessageId);

    if (!conversationId || !isProviderId(provider)) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'Conversa ou provedor inválido.',
      });
      return;
    }

    const conv = getConversation(conversationId);
    if (!conv) {
      res.status(404).json({
        error: 'NOT_FOUND',
        message: 'Conversa não encontrada.',
      });
      return;
    }

    const creds = resolveProviderCredentials(provider);
    const model = (modelRaw || creds.defaultModel || PROVIDER_MAP[provider].defaultModel).slice(0, 140);

    // If retrying an existing failed assistant reply, remove the old error message first
    if (replaceMessageId) {
      deleteMessage(conversationId, replaceMessageId);
    }

    // Build clean chronological context ending with the user prompt for this group
    const allMessages = listMessages(conversationId);
    const history: ChatTurn[] = [];
    const seenGroups = new Set<string>();

    for (const msg of allMessages) {
      if (msg.error_code) continue;
      if (msg.role === 'user') {
        history.push({ role: 'user', content: msg.content });
      } else if (msg.role === 'assistant' && msg.content.trim()) {
        // In compare mode, keep only one assistant reply per group (prefer same provider/model)
        if (msg.group_id && seenGroups.has(msg.group_id)) continue;
        if (msg.group_id) seenGroups.add(msg.group_id);
        history.push({ role: 'assistant', content: msg.content });
      }
    }

    // Trim oldest turns to stay lightweight on memory and context window
    const trimmedHistory = history.slice(-SERVER_CONFIG.maxHistoryMessages);
    if (trimmedHistory.length === 0 || trimmedHistory[trimmedHistory.length - 1].role !== 'user') {
      // Fallback: ensure last turn is the user message belonging to groupId
      const targetUser = allMessages.find((m) => m.role === 'user' && m.group_id === groupId);
      if (targetUser) {
        trimmedHistory.push({ role: 'user', content: targetUser.content });
      }
    }

    // SSE response headers compatible with Nginx/Caddy reverse proxies
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const messageId = `m_${crypto.randomBytes(10).toString('hex')}`;
    const abortController = new AbortController();
    const timeoutHandle = setTimeout(() => {
      abortController.abort(new Error('Request timeout'));
    }, SERVER_CONFIG.requestTimeoutMs);

    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    req.on('close', onClose);

    const startedAt = Date.now();
    sendSse(res, {
      type: 'start',
      messageId,
      groupId,
      provider,
      model,
    });

    let streamedText = '';

    try {
      const result = await runProviderStream({
        provider,
        model,
        apiKey: creds.apiKey,
        baseUrl: creds.baseUrl,
        systemPrompt: conv.system_prompt || '',
        messages: trimmedHistory,
        signal: abortController.signal,
        onDelta: (chunk) => {
          streamedText += chunk;
          sendSse(res, { type: 'delta', text: chunk });
        },
      });

      const latencyMs = Date.now() - startedAt;
      const finalContent = result.fullText || streamedText;

      const saved = addMessage({
        id: messageId,
        conversationId,
        role: 'assistant',
        content: finalContent,
        provider,
        model,
        groupId,
        latencyMs,
        inputTokens: result.usage?.inputTokens ?? null,
        outputTokens: result.usage?.outputTokens ?? null,
      });

      sendSse(res, {
        type: 'done',
        message: saved,
        latencyMs,
        usage: result.usage,
      });
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const classified =
        err instanceof ProviderStreamError
          ? err
          : new ProviderStreamError('UPSTREAM', err instanceof Error ? err.message : 'Erro desconhecido.');

      if (classified.code === 'ABORTED') {
        if (streamedText.trim().length > 0) {
          const partial = addMessage({
            id: messageId,
            conversationId,
            role: 'assistant',
            content: streamedText,
            provider,
            model,
            groupId,
            latencyMs,
          });
          sendSse(res, { type: 'done', message: partial, latencyMs, aborted: true });
        } else {
          sendSse(res, { type: 'error', code: 'ABORTED', message: 'Geração interrompida.' });
        }
      } else {
        const savedErr = addMessage({
          id: messageId,
          conversationId,
          role: 'assistant',
          content: classified.message,
          provider,
          model,
          groupId,
          latencyMs,
          errorCode: classified.code,
        });
        sendSse(res, {
          type: 'error',
          code: classified.code,
          message: classified.message,
          storedMessage: savedErr,
        });
      }
    } finally {
      clearTimeout(timeoutHandle);
      req.off('close', onClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Return JSON 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Rota de API não encontrada.' });
  });

  // ---------- Frontend Serving (Vite in dev, static dist/ in production) ----------
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isProd = process.env.NODE_ENV === 'production' || (fs.existsSync(distIndex) && process.env.USE_VITE_DEV !== 'true');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  const server = app.listen(SERVER_CONFIG.port, SERVER_CONFIG.host, () => {
    console.log(
      `Mosaico Chat rodando em http://${SERVER_CONFIG.host}:${SERVER_CONFIG.port} (modo: ${isProd ? 'produção' : 'desenvolvimento'}, db: ${SERVER_CONFIG.dbPath})`
    );
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Falha ao iniciar Mosaico Chat:', err);
  process.exit(1);
});
