import { Check, KeyRound, Lock, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import type { ProviderId, ProviderInfo } from '../types';

interface SettingsModalProps {
  open: boolean;
  token: string;
  envManagedAuth: boolean;
  providers: ProviderInfo[];
  allowPrivateEndpoints: boolean;
  onClose: () => void;
  onProvidersUpdated: (providers: ProviderInfo[]) => void;
  onTokenReplaced: (newToken: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  token,
  envManagedAuth,
  providers,
  allowPrivateEndpoints,
  onClose,
  onProvidersUpdated,
  onTokenReplaced,
}) => {
  const [tab, setTab] = useState<'providers' | 'security'>('providers');
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [draftModels, setDraftModels] = useState<Record<string, string>>({});
  const [draftBaseUrls, setDraftBaseUrls] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<ProviderId | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (!open) return;
    const models: Record<string, string> = {};
    const urls: Record<string, string> = {};
    for (const p of providers) {
      models[p.id] = p.defaultModel;
      urls[p.id] = p.baseUrl;
    }
    setDraftModels(models);
    setDraftBaseUrls(urls);
    setDraftKeys({});
    setFeedback(null);
  }, [open, providers]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveProvider = async (provider: ProviderInfo, clearKey = false) => {
    setSavingId(provider.id);
    setFeedback(null);
    try {
      const res = await api.updateProvider(token, provider.id, {
        apiKey: clearKey ? undefined : draftKeys[provider.id]?.trim() || undefined,
        clearKey: clearKey || undefined,
        baseUrl: provider.supportsBaseUrl ? draftBaseUrls[provider.id]?.trim() : undefined,
        defaultModel: draftModels[provider.id]?.trim() || undefined,
      });
      onProvidersUpdated(res.providers);
      setDraftKeys((prev) => ({ ...prev, [provider.id]: '' }));
      setFeedback({
        kind: 'ok',
        text: clearKey
          ? `Chave removida para ${provider.label}.`
          : `Configurações de ${provider.label} salvas no servidor.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Erro ao salvar configuração.',
      });
    } finally {
      setSavingId(null);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 6) {
      setFeedback({ kind: 'err', text: 'A nova senha deve ter pelo menos 6 caracteres.' });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await api.changePassword(token, currentPassword, newPassword);
      onTokenReplaced(res.token);
      setCurrentPassword('');
      setNewPassword('');
      setFeedback({ kind: 'ok', text: 'Senha alterada. Outras sessões foram encerradas.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Falha ao atualizar senha.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Provedores e chaves"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#11171F]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5EBF2] dark:border-[#1E2937] px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Provedores e segurança
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#8D9BAC]">
              As chaves são criptografadas em repouso no SQLite local e nunca enviadas ao navegador.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1B2430] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-[#E5EBF2] dark:border-[#1E2937] px-6 py-2.5 bg-[#F8FAFC] dark:bg-[#0D131A]">
          <button
            type="button"
            onClick={() => {
              setTab('providers');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'providers'
                ? 'bg-white dark:bg-[#192330] text-[#0F172A] dark:text-[#F8FAFC] border border-[#DCE3EC] dark:border-[#2A3749]'
                : 'text-[#64748B] dark:text-[#8D9BAC] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Provedores (BYOK)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('security');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'security'
                ? 'bg-white dark:bg-[#192330] text-[#0F172A] dark:text-[#F8FAFC] border border-[#DCE3EC] dark:border-[#2A3749]'
                : 'text-[#64748B] dark:text-[#8D9BAC] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Senha local</span>
          </button>
        </div>

        {/* Feedback */}
        {feedback && (
          <div className="px-6 pt-4">
            <div
              role="status"
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              }`}
            >
              {feedback.text}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {tab === 'providers' ? (
            <div className="divide-y divide-[#E5EBF2] dark:divide-[#1E2937]">
              {providers.map((p) => {
                const isGemini = p.id === 'gemini';
                const statusLabel = p.configured
                  ? p.keySource === 'env'
                    ? `Ativo via ${p.envVar}`
                    : p.keySource === 'saved'
                      ? `Salvo (${p.maskedKey || 'chave'})`
                      : 'Endpoint configurado'
                  : 'Não configurado';

                return (
                  <div key={p.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                          {p.label}
                        </h3>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-[#64748B] dark:text-[#8D9BAC]">
                          <span
                            className={
                              p.configured
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-[#64748B] dark:text-[#8D9BAC]'
                            }
                          >
                            {statusLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">{p.envVar}</span>
                        </div>
                      </div>

                      {!isGemini && p.keySource === 'saved' && (
                        <button
                          type="button"
                          onClick={() => void handleSaveProvider(p, true)}
                          disabled={savingId === p.id}
                          className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remover chave</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {!isGemini ? (
                        <div>
                          <label className="block text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] mb-1">
                            Chave de API {p.requiresKey ? '' : '(opcional)'}
                          </label>
                          <input
                            type="password"
                            value={draftKeys[p.id] || ''}
                            onChange={(e) =>
                              setDraftKeys((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder={
                              p.keySource === 'saved'
                                ? 'Deixe vazio para manter a chave salva'
                                : p.keyPlaceholder
                            }
                            className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:border-[#2563EB] dark:focus:border-[#60A5FA] focus:outline-none"
                          />
                        </div>
                      ) : (
                        <div className="flex items-end">
                          <div className="w-full rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-xs text-[#475569] dark:text-[#94A3B8]">
                            Gerenciado automaticamente pela variável de ambiente{' '}
                            <code className="font-mono text-[#0F172A] dark:text-[#E2E8F0]">
                              GEMINI_API_KEY
                            </code>{' '}
                            no servidor.
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="block text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] mb-1">
                          Modelo padrão
                        </label>
                        <input
                          type="text"
                          value={draftModels[p.id] || ''}
                          onChange={(e) =>
                            setDraftModels((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder={p.defaultModel}
                          className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9] focus:border-[#2563EB] dark:focus:border-[#60A5FA] focus:outline-none"
                        />
                      </div>
                    </div>

                    {p.supportsBaseUrl && (
                      <div>
                        <label className="block text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] mb-1">
                          Base URL (OpenRouter, Groq, Ollama externo, vLLM…)
                        </label>
                        <input
                          type="url"
                          value={draftBaseUrls[p.id] || ''}
                          onChange={(e) =>
                            setDraftBaseUrls((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          placeholder="https://openrouter.ai/api/v1"
                          className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-xs font-mono text-[#0F172A] dark:text-[#F1F5F9] focus:border-[#2563EB] dark:focus:border-[#60A5FA] focus:outline-none"
                        />
                        {!allowPrivateEndpoints && (
                          <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#7A889B]">
                            Para apontar para Ollama na rede local (ex.: 192.168.x.x ou localhost),
                            defina <code className="font-mono">ALLOW_PRIVATE_ENDPOINTS=true</code> no{' '}
                            <code className="font-mono">.env</code>.
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleSaveProvider(p)}
                        disabled={savingId === p.id}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] dark:bg-[#2563EB] hover:opacity-90 disabled:opacity-60 px-3.5 py-1.5 text-xs font-medium text-white transition-opacity cursor-pointer whitespace-nowrap"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>{savingId === p.id ? 'Salvando…' : 'Salvar'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="max-w-md space-y-4">
              {envManagedAuth ? (
                <div className="rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-[#F8FAFC] dark:bg-[#0D131A] p-4 text-sm text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                  A senha deste servidor está definida pela variável de ambiente{' '}
                  <code className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
                    ADMIN_PASSWORD
                  </code>
                  . Para alterá-la, edite o arquivo <code className="font-mono">.env</code> e
                  reinicie o serviço.
                </div>
              ) : (
                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                  <p className="text-sm text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                    Ao trocar a senha local, todas as demais sessões abertas são encerradas
                    automaticamente.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1.5">
                      Senha atual
                    </label>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-sm text-[#0F172A] dark:text-[#F1F5F9] focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1.5">
                      Nova senha (mín. 6 caracteres)
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-sm text-[#0F172A] dark:text-[#F1F5F9] focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 px-4 py-2 text-sm font-medium text-white cursor-pointer"
                  >
                    {savingPassword ? 'Atualizando…' : 'Atualizar senha'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
