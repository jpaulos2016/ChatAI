import { Download, Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { Composer } from './components/Composer';
import { MessageItem } from './components/MessageItem';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { api, ApiError } from './lib/api';
import type {
  AuthStatus,
  ChatMessage,
  CompareTarget,
  Conversation,
  ProviderId,
  ProviderInfo,
} from './types';

const DEFAULT_COMPARE_TARGETS: CompareTarget[] = [
  { provider: 'gemini', model: 'gemini-helium' },
  { provider: 'openai', model: 'gpt-4.1-mini' },
];

const STARTER_PROMPTS = [
  'Explique em 5 tópicos como configurar um proxy reverso Caddy para a porta 3080 no Debian 13.',
  'Escreva uma função TypeScript enxuta para validar CPF com testes unitários básicos.',
  'Compare SQLite vs PostgreSQL para um serviço local com 4 GB de RAM.',
  'Crie um checklist rápido de segurança para expor uma app interna via Tailscale.',
];

function parseCompareTargets(raw: string | null | undefined, providers: ProviderInfo[]): CompareTarget[] {
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.length >= 2) {
        const clean = parsed
          .slice(0, 3)
          .filter(
            (t): t is CompareTarget =>
              Boolean(t) &&
              typeof t === 'object' &&
              typeof (t as CompareTarget).provider === 'string' &&
              typeof (t as CompareTarget).model === 'string'
          );
        if (clean.length >= 2) return clean;
      }
    } catch {
      // fall through to default
    }
  }
  const configured = providers.filter((p) => p.configured);
  if (configured.length >= 2) {
    return configured.slice(0, 2).map((p) => ({ provider: p.id, model: p.defaultModel }));
  }
  return DEFAULT_COMPARE_TARGETS;
}

interface TurnGroup {
  key: string;
  user: ChatMessage | null;
  assistants: ChatMessage[];
}

function groupMessages(messages: ChatMessage[]): TurnGroup[] {
  const groups: TurnGroup[] = [];
  const byGroupId = new Map<string, TurnGroup>();

  for (const msg of messages) {
    if (msg.role === 'user') {
      const key = msg.group_id || msg.id;
      const group: TurnGroup = { key, user: msg, assistants: [] };
      groups.push(group);
      if (msg.group_id) byGroupId.set(msg.group_id, group);
    } else {
      const targetGroup = msg.group_id ? byGroupId.get(msg.group_id) : undefined;
      if (targetGroup) {
        targetGroup.assistants.push(msg);
      } else {
        groups.push({ key: msg.id, user: null, assistants: [msg] });
      }
    }
  }
  return groups;
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('mosaico_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  // Session Bearer token kept strictly in JS memory
  const [token, setToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [allowPrivateEndpoints, setAllowPrivateEndpoints] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [mode, setMode] = useState<'single' | 'compare'>('single');
  const [selectedProvider, setSelectedProvider] = useState<ProviderId>('gemini');
  const [selectedModel, setSelectedModel] = useState('gemini-helium');
  const [compareTargets, setCompareTargets] = useState<CompareTarget[]>(DEFAULT_COMPARE_TARGETS);
  const [systemPrompt, setSystemPrompt] = useState('');

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [streamingIds, setStreamingIds] = useState<string[]>([]);

  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const exportRef = useRef<HTMLDivElement | null>(null);
  const systemSaveTimer = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('mosaico_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  useEffect(() => {
    const closeExport = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', closeExport);
    return () => document.removeEventListener('mousedown', closeExport);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const status = await api.authStatus(null);
      setAuthStatus(status);
      setBootError(null);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Servidor indisponível.');
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const loadWorkspace = useCallback(async (authToken: string) => {
    try {
      const [provRes, convRes] = await Promise.all([
        api.listProviders(authToken),
        api.listConversations(authToken),
      ]);
      setProviders(provRes.providers);
      setAllowPrivateEndpoints(provRes.allowPrivateEndpoints);
      setConversations(convRes.conversations);

      const defaultProv =
        provRes.providers.find((p) => p.configured) || provRes.providers[0];
      if (defaultProv) {
        setSelectedProvider(defaultProv.id);
        setSelectedModel(defaultProv.defaultModel);
      }
      setCompareTargets(parseCompareTargets(null, provRes.providers));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setToken(null);
        void checkAuth();
      } else {
        setGlobalError(err instanceof Error ? err.message : 'Erro ao carregar dados.');
      }
    }
  }, [checkAuth]);

  useEffect(() => {
    if (token) {
      void loadWorkspace(token);
    }
  }, [token, loadWorkspace]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) || null,
    [conversations, activeId]
  );

  const groupedTurns = useMemo(() => groupMessages(messages), [messages]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamingIds.length]);

  const stopAllStreams = useCallback(() => {
    for (const ctrl of abortMapRef.current.values()) {
      ctrl.abort();
    }
    abortMapRef.current.clear();
    setStreamingIds([]);
  }, []);

  const stopSingleStream = useCallback((tempId: string) => {
    const ctrl = abortMapRef.current.get(tempId);
    if (ctrl) {
      ctrl.abort();
      abortMapRef.current.delete(tempId);
    }
    setStreamingIds((prev) => prev.filter((id) => id !== tempId));
  }, []);

  const selectConversation = useCallback(
    async (id: string) => {
      if (!token) return;
      stopAllStreams();
      setGlobalError(null);
      try {
        const res = await api.getConversation(token, id);
        setActiveId(res.conversation.id);
        setMessages(res.messages);
        setSelectedProvider(res.conversation.provider);
        setSelectedModel(res.conversation.model);
        setSystemPrompt(res.conversation.system_prompt || '');
        setMode(res.conversation.mode);
        setCompareTargets(parseCompareTargets(res.conversation.compare_targets, providers));
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Erro ao abrir conversa.');
      }
    },
    [token, providers, stopAllStreams]
  );

  const handleNewChat = useCallback(() => {
    stopAllStreams();
    setActiveId(null);
    setMessages([]);
    setSystemPrompt('');
    setGlobalError(null);
  }, [stopAllStreams]);

  const handleRenameChat = async (id: string, title: string) => {
    if (!token) return;
    try {
      const res = await api.updateConversation(token, id, { title });
      setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, ...res.conversation } : c)));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Erro ao renomear conversa.');
    }
  };

  const handleDeleteChat = async (id: string) => {
    if (!token) return;
    try {
      await api.deleteConversation(token, id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) {
        handleNewChat();
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Erro ao apagar conversa.');
    }
  };

  const persistConvMeta = useCallback(
    async (patch: Parameters<typeof api.updateConversation>[2]) => {
      if (!token || !activeId) return;
      try {
        const res = await api.updateConversation(token, activeId, patch);
        setConversations((prev) =>
          prev.map((c) => (c.id === activeId ? { ...c, ...res.conversation } : c))
        );
      } catch {
        // non-blocking metadata sync
      }
    },
    [token, activeId]
  );

  const handleChangeProvider = (nextProvider: ProviderId) => {
    setSelectedProvider(nextProvider);
    const meta = providers.find((p) => p.id === nextProvider);
    const nextModel = meta?.defaultModel || '';
    setSelectedModel(nextModel);
    void persistConvMeta({ provider: nextProvider, model: nextModel });
  };

  const handleChangeModel = (nextModel: string) => {
    setSelectedModel(nextModel);
    void persistConvMeta({ model: nextModel });
  };

  const handleChangeMode = (nextMode: 'single' | 'compare') => {
    setMode(nextMode);
    void persistConvMeta({ mode: nextMode, compareTargets });
  };

  const handleChangeCompareTargets = (next: CompareTarget[]) => {
    setCompareTargets(next);
    void persistConvMeta({ compareTargets: next });
  };

  const handleChangeSystemPrompt = (val: string) => {
    setSystemPrompt(val);
    if (systemSaveTimer.current) window.clearTimeout(systemSaveTimer.current);
    if (activeId) {
      systemSaveTimer.current = window.setTimeout(() => {
        void persistConvMeta({ systemPrompt: val });
      }, 450);
    }
  };

  const runTargetStream = useCallback(
    async (params: {
      authToken: string;
      conversationId: string;
      provider: ProviderId;
      model: string;
      groupId: string;
      replaceMessageId?: string;
    }) => {
      const tempId = `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const controller = new AbortController();
      abortMapRef.current.set(tempId, controller);
      setStreamingIds((prev) => [...prev, tempId]);

      const placeholder: ChatMessage = {
        id: tempId,
        conversation_id: params.conversationId,
        role: 'assistant',
        content: '',
        provider: params.provider,
        model: params.model,
        group_id: params.groupId,
        latency_ms: null,
        input_tokens: null,
        output_tokens: null,
        error_code: null,
        created_at: Date.now(),
        streaming: true,
      };

      setMessages((prev) => {
        if (params.replaceMessageId) {
          return prev.map((m) => (m.id === params.replaceMessageId ? placeholder : m));
        }
        return [...prev, placeholder];
      });

      try {
        await api.streamChat(
          params.authToken,
          {
            conversationId: params.conversationId,
            provider: params.provider,
            model: params.model,
            groupId: params.groupId,
            replaceMessageId: params.replaceMessageId,
          },
          controller.signal,
          (evt) => {
            if (evt.type === 'delta' && evt.text) {
              setMessages((prev) =>
                prev.map((m) => (m.id === tempId ? { ...m, content: m.content + evt.text } : m))
              );
            } else if (evt.type === 'done' && evt.message && typeof evt.message === 'object') {
              const finalMsg = evt.message as ChatMessage;
              setMessages((prev) =>
                prev.map((m) => (m.id === tempId ? { ...finalMsg, streaming: false } : m))
              );
            } else if (evt.type === 'error') {
              if (evt.storedMessage) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempId ? { ...evt.storedMessage!, streaming: false } : m
                  )
                );
              } else {
                const errText =
                  typeof evt.message === 'string' ? evt.message : 'Erro ao gerar resposta.';
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempId
                      ? { ...m, content: errText, error_code: evt.code || 'UPSTREAM', streaming: false }
                      : m
                  )
                );
              }
            }
          }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setMessages((prev) =>
            prev.map((m) => (m.id === tempId ? { ...m, streaming: false } : m))
          );
        } else {
          const messageText = err instanceof Error ? err.message : 'Falha de conexão com o servidor.';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempId
                ? { ...m, content: messageText, error_code: 'NETWORK', streaming: false }
                : m
            )
          );
        }
      } finally {
        abortMapRef.current.delete(tempId);
        setStreamingIds((prev) => prev.filter((id) => id !== tempId));
      }
    },
    []
  );

  const handleSend = async (promptText: string) => {
    if (!token) return;
    setGlobalError(null);

    let convId = activeId;
    try {
      if (!convId) {
        const created = await api.createConversation(token, {
          provider: selectedProvider,
          model: selectedModel,
          systemPrompt,
          mode,
          compareTargets,
        });
        convId = created.conversation.id;
        setActiveId(convId);
        setConversations((prev) => [created.conversation, ...prev]);
      }

      const savedUser = await api.saveUserMessage(token, convId, promptText);
      setMessages((prev) => [...prev, savedUser.message]);
      setConversations((prev) => {
        const rest = prev.filter((c) => c.id !== savedUser.conversation.id);
        return [savedUser.conversation, ...rest];
      });

      const targets: CompareTarget[] =
        mode === 'compare'
          ? compareTargets.slice(0, 3)
          : [{ provider: selectedProvider, model: selectedModel }];

      await Promise.all(
        targets.map((target) =>
          runTargetStream({
            authToken: token,
            conversationId: convId!,
            provider: target.provider,
            model: target.model,
            groupId: savedUser.groupId,
          })
        )
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setToken(null);
        void checkAuth();
      } else {
        setGlobalError(err instanceof Error ? err.message : 'Erro ao enviar mensagem.');
      }
    }
  };

  const handleRetry = (failedMsg: ChatMessage) => {
    if (!token || !activeId || !failedMsg.group_id || !failedMsg.provider || !failedMsg.model) {
      return;
    }
    void runTargetStream({
      authToken: token,
      conversationId: activeId,
      provider: failedMsg.provider as ProviderId,
      model: failedMsg.model,
      groupId: failedMsg.group_id,
      replaceMessageId: failedMsg.id,
    });
  };

  const handleExport = async (format: 'md' | 'json') => {
    setExportMenuOpen(false);
    if (!token || !activeId) return;
    try {
      await api.exportConversation(token, activeId, format);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Erro ao exportar conversa.');
    }
  };

  const handleLogout = async () => {
    stopAllStreams();
    await api.authLogout(token).catch(() => undefined);
    setToken(null);
    setActiveId(null);
    setMessages([]);
    setConversations([]);
    void checkAuth();
  };

  // Boot loading / error
  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] dark:bg-[#0B0F14] p-6 text-center">
        <div className="max-w-sm space-y-3">
          <h1 className="font-display text-lg font-semibold">Não foi possível conectar</h1>
          <p className="text-sm text-[#64748B] dark:text-[#8D9BAC]">{bootError}</p>
          <button
            type="button"
            onClick={() => void checkAuth()}
            className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] dark:bg-[#0B0F14] text-sm text-[#64748B] dark:text-[#8D9BAC]">
        Carregando Mosaico Chat…
      </div>
    );
  }

  if (!token) {
    return (
      <AuthScreen
        initialized={authStatus.initialized}
        envManaged={authStatus.envManaged}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onAuthenticated={(newToken) => {
          setToken(newToken);
          setAuthStatus((prev) => (prev ? { ...prev, initialized: true, authenticated: true } : prev));
        }}
      />
    );
  }

  const configuredProvidersCount = providers.filter((p) => p.configured).length;

  return (
    <div className="h-screen w-full flex overflow-hidden bg-[#F6F8FA] dark:bg-[#0B0F14] text-[#0F172A] dark:text-[#E6EDF3]">
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        theme={theme}
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        onNewChat={handleNewChat}
        onSelectChat={(id) => void selectConversation(id)}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onLogout={() => void handleLogout()}
      />

      {/* Main Workspace */}
      <main className="flex flex-1 flex-col min-w-0 h-full">
        {/* Clean single-row workspace bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#DCE3EC] dark:border-[#1E2937] bg-[#FFFFFF] dark:bg-[#0F141B] px-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1B2430] cursor-pointer"
              aria-label="Alternar barra lateral"
            >
              <span className="lg:hidden">
                <Menu className="h-4.5 w-4.5" />
              </span>
              <span className="hidden lg:inline">
                {sidebarOpen ? (
                  <PanelLeftClose className="h-4.5 w-4.5" />
                ) : (
                  <PanelLeftOpen className="h-4.5 w-4.5" />
                )}
              </span>
            </button>

            <h1 className="truncate font-display text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              {activeConversation?.title || 'Nova conversa'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mode segmented toggle */}
            <div className="flex items-center rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-[#F1F5F9] dark:bg-[#141B24] p-0.5">
              <button
                type="button"
                onClick={() => handleChangeMode('single')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'single'
                    ? 'bg-white dark:bg-[#202C3C] text-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#64748B] dark:text-[#8D9BAC] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Único
              </button>
              <button
                type="button"
                onClick={() => handleChangeMode('compare')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'compare'
                    ? 'bg-white dark:bg-[#202C3C] text-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#64748B] dark:text-[#8D9BAC] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                Comparar
              </button>
            </div>

            {/* Export dropdown */}
            {activeId && messages.length > 0 && (
              <div className="relative" ref={exportRef}>
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#141B24] px-2.5 py-1.5 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1D2735] cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Exportar</span>
                </button>
                {exportMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-40 overflow-hidden rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#141B24] py-1 z-30 shadow-lg">
                    <button
                      type="button"
                      onClick={() => void handleExport('md')}
                      className="w-full px-3.5 py-2 text-left text-xs text-[#334155] dark:text-[#E2E8F0] hover:bg-[#F1F5F9] dark:hover:bg-[#1D2735] cursor-pointer"
                    >
                      Markdown (.md)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('json')}
                      className="w-full px-3.5 py-2 text-left text-xs text-[#334155] dark:text-[#E2E8F0] hover:bg-[#F1F5F9] dark:hover:bg-[#1D2735] cursor-pointer"
                    >
                      JSON (.json)
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Global error banner */}
        {globalError && (
          <div className="border-b border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="underline cursor-pointer whitespace-nowrap"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Messages viewport */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          {groupedTurns.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col justify-center py-8">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] [text-wrap:balance]">
                Chat multi-IA leve e local
              </h2>
              <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-[#475569] dark:text-[#8D9BAC]">
                Converse com Gemini, OpenAI, Claude, Grok ou endpoints OpenAI-compatíveis via streaming direto do seu servidor.{' '}
                {configuredProvidersCount > 0 ? (
                  <span className="tabular-nums">
                    {configuredProvidersCount} {configuredProvidersCount === 1 ? 'provedor ativo' : 'provedores ativos'}.
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="underline text-[#2563EB] dark:text-[#60A5FA] cursor-pointer"
                  >
                    Configure sua primeira chave
                  </button>
                )}
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="text-left rounded-xl border border-[#DCE3EC] dark:border-[#222D3C] bg-white dark:bg-[#11171F] p-4 text-[13.5px] leading-relaxed text-[#334155] dark:text-[#CBD5E1] hover:border-[#2563EB]/60 dark:hover:border-[#60A5FA]/60 hover:bg-[#F8FAFC] dark:hover:bg-[#161F2B] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-8 pb-4">
              {groupedTurns.map((group) => (
                <div key={group.key} className="space-y-5">
                  {group.user && (
                    <MessageItem message={group.user} providers={providers} />
                  )}

                  {group.assistants.length === 1 && (
                    <MessageItem
                      message={group.assistants[0]}
                      providers={providers}
                      onStop={
                        group.assistants[0].streaming
                          ? () => stopSingleStream(group.assistants[0].id)
                          : undefined
                      }
                      onRetry={handleRetry}
                    />
                  )}

                  {group.assistants.length > 1 && (
                    <div
                      className={`grid gap-3 items-stretch ${
                        group.assistants.length === 2
                          ? 'grid-cols-1 md:grid-cols-2'
                          : 'grid-cols-1 lg:grid-cols-3'
                      }`}
                    >
                      {group.assistants.map((assistantMsg) => (
                        <MessageItem
                          key={assistantMsg.id}
                          message={assistantMsg}
                          providers={providers}
                          compact
                          onStop={
                            assistantMsg.streaming
                              ? () => stopSingleStream(assistantMsg.id)
                              : undefined
                          }
                          onRetry={handleRetry}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Composer */}
        <Composer
          mode={mode}
          providers={providers}
          provider={selectedProvider}
          model={selectedModel}
          compareTargets={compareTargets}
          systemPrompt={systemPrompt}
          isStreaming={streamingIds.length > 0}
          onChangeProvider={handleChangeProvider}
          onChangeModel={handleChangeModel}
          onChangeCompareTargets={handleChangeCompareTargets}
          onChangeSystemPrompt={handleChangeSystemPrompt}
          onSend={(val) => void handleSend(val)}
          onStopAll={stopAllStreams}
        />
      </main>

      <SettingsModal
        open={settingsOpen}
        token={token}
        envManagedAuth={authStatus.envManaged}
        providers={providers}
        allowPrivateEndpoints={allowPrivateEndpoints}
        onClose={() => setSettingsOpen(false)}
        onProvidersUpdated={setProviders}
        onTokenReplaced={(fresh) => setToken(fresh)}
      />
    </div>
  );
}
