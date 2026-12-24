import { ArrowUp, Plus, SlidersHorizontal, Square, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { CompareTarget, ProviderId, ProviderInfo } from '../types';

interface ComposerProps {
  mode: 'single' | 'compare';
  providers: ProviderInfo[];
  provider: ProviderId;
  model: string;
  compareTargets: CompareTarget[];
  systemPrompt: string;
  isStreaming: boolean;
  onChangeProvider: (provider: ProviderId) => void;
  onChangeModel: (model: string) => void;
  onChangeCompareTargets: (targets: CompareTarget[]) => void;
  onChangeSystemPrompt: (value: string) => void;
  onSend: (text: string) => void;
  onStopAll: () => void;
}

export const Composer: React.FC<ComposerProps> = ({
  mode,
  providers,
  provider,
  model,
  compareTargets,
  systemPrompt,
  isStreaming,
  onChangeProvider,
  onChangeModel,
  onChangeCompareTargets,
  onChangeSystemPrompt,
  onSend,
  onStopAll,
}) => {
  const [text, setText] = useState('');
  const [showSystem, setShowSystem] = useState(false);
  const [customModelEdit, setCustomModelEdit] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeProviderMeta = providers.find((p) => p.id === provider) || providers[0];

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
  }, [text]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    setText('');
    onSend(trimmed);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const updateTarget = (index: number, patch: Partial<CompareTarget>) => {
    const next = compareTargets.map((item, idx) => {
      if (idx !== index) return item;
      const mergedProvider = patch.provider ?? item.provider;
      const meta = providers.find((p) => p.id === mergedProvider);
      const mergedModel =
        patch.model !== undefined
          ? patch.model
          : patch.provider && patch.provider !== item.provider
            ? meta?.defaultModel || ''
            : item.model;
      return { provider: mergedProvider, model: mergedModel };
    });
    onChangeCompareTargets(next);
  };

  const addTarget = () => {
    if (compareTargets.length >= 3) return;
    const unused =
      providers.find((p) => !compareTargets.some((t) => t.provider === p.id)) ||
      providers[0];
    onChangeCompareTargets([
      ...compareTargets,
      { provider: unused.id, model: unused.defaultModel },
    ]);
  };

  const removeTarget = (index: number) => {
    if (compareTargets.length <= 2) return;
    onChangeCompareTargets(compareTargets.filter((_, idx) => idx !== index));
  };

  const knownModel = activeProviderMeta?.models.some((m) => m.id === model);

  return (
    <div className="border-t border-[#E5EBF2] dark:border-[#1B2430] bg-[#F6F8FA] dark:bg-[#0B0F14] px-4 pt-3 pb-4">
      <div className="mx-auto max-w-4xl space-y-2.5">
        {/* Optional system prompt editor */}
        {showSystem && (
          <div className="rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#11171F] p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="system-prompt-input"
                className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]"
              >
                Instrução de sistema (aplicada a esta conversa)
              </label>
              <button
                type="button"
                onClick={() => setShowSystem(false)}
                className="text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                aria-label="Fechar instrução de sistema"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <textarea
              id="system-prompt-input"
              rows={2}
              value={systemPrompt}
              onChange={(e) => onChangeSystemPrompt(e.target.value)}
              placeholder="Ex.: Responda de forma objetiva em português, com exemplos de comandos para Debian 13."
              className="w-full resize-y rounded-md border border-[#CBD5E1] dark:border-[#2A3647] bg-[#F8FAFC] dark:bg-[#0D131A] px-3 py-2 text-xs text-[#0F172A] dark:text-[#E2E8F0] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none"
            />
          </div>
        )}

        {/* Model selector strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {mode === 'single' ? (
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <select
                value={provider}
                onChange={(e) => {
                  const nextProv = e.target.value as ProviderId;
                  setCustomModelEdit(false);
                  onChangeProvider(nextProv);
                }}
                aria-label="Provedor"
                className="rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#121923] px-2.5 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#E2E8F0] focus:border-[#2563EB] focus:outline-none cursor-pointer"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.shortLabel}
                    {p.configured ? '' : ' (sem chave)'}
                  </option>
                ))}
              </select>

              {customModelEdit || !knownModel ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => onChangeModel(e.target.value)}
                    placeholder="id-do-modelo"
                    className="w-48 rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#121923] px-2.5 py-1.5 text-xs font-mono text-[#0F172A] dark:text-[#E2E8F0] focus:border-[#2563EB] focus:outline-none"
                  />
                  {activeProviderMeta && activeProviderMeta.models.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomModelEdit(false)}
                      className="text-[11px] text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] px-1.5 cursor-pointer whitespace-nowrap"
                    >
                      lista
                    </button>
                  )}
                </div>
              ) : (
                <select
                  value={model}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setCustomModelEdit(true);
                    } else {
                      onChangeModel(e.target.value);
                    }
                  }}
                  aria-label="Modelo"
                  className="rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#121923] px-2.5 py-1.5 text-xs font-mono text-[#0F172A] dark:text-[#E2E8F0] focus:border-[#2563EB] focus:outline-none cursor-pointer max-w-[260px]"
                >
                  {activeProviderMeta?.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.id})
                    </option>
                  ))}
                  <option value="__custom__">Outro modelo…</option>
                </select>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {compareTargets.map((target, idx) => {
                const pMeta = providers.find((p) => p.id === target.provider);
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-1 rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#121923] px-1.5 py-1"
                  >
                    <select
                      value={target.provider}
                      onChange={(e) =>
                        updateTarget(idx, { provider: e.target.value as ProviderId })
                      }
                      aria-label={`Provedor ${idx + 1}`}
                      className="bg-transparent text-xs font-medium text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none cursor-pointer"
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id} className="bg-white dark:bg-[#121923]">
                          {p.shortLabel}
                        </option>
                      ))}
                    </select>
                    <span className="text-[#94A3B8]" aria-hidden="true">
                      /
                    </span>
                    <input
                      type="text"
                      value={target.model}
                      onChange={(e) => updateTarget(idx, { model: e.target.value })}
                      list={`models-list-${idx}`}
                      className="w-32 sm:w-36 bg-transparent text-[11px] font-mono text-[#334155] dark:text-[#CBD5E1] focus:outline-none"
                      aria-label={`Modelo ${idx + 1}`}
                    />
                    <datalist id={`models-list-${idx}`}>
                      {pMeta?.models.map((m) => (
                        <option key={m.id} value={m.id} />
                      ))}
                    </datalist>
                    {compareTargets.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeTarget(idx)}
                        className="p-0.5 text-[#64748B] hover:text-red-500 cursor-pointer"
                        aria-label="Remover modelo da comparação"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
              {compareTargets.length < 3 && (
                <button
                  type="button"
                  onClick={addTarget}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#CBD5E1] dark:border-[#2B3748] px-2.5 py-1.5 text-xs text-[#475569] dark:text-[#94A3B8] hover:border-[#2563EB] hover:text-[#2563EB] dark:hover:text-[#60A5FA] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  <span>Adicionar</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowSystem((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              showSystem || systemPrompt.trim()
                ? 'text-[#2563EB] dark:text-[#60A5FA] bg-[#EFF6FF] dark:bg-[#172233]'
                : 'text-[#64748B] dark:text-[#8D9BAC] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Sistema</span>
          </button>
        </div>

        {/* Input box */}
        <div className="flex items-end gap-2 rounded-xl border border-[#CBD5E1] dark:border-[#283548] bg-white dark:bg-[#11171F] p-2 focus-within:border-[#2563EB] dark:focus-within:border-[#60A5FA] focus-within:ring-2 focus-within:ring-[#2563EB]/15 transition-shadow">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              mode === 'compare'
                ? 'Envie um prompt para comparar os modelos lado a lado…'
                : 'Escreva sua mensagem… (Enter envia, Shift+Enter quebra linha)'
            }
            className="flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] leading-relaxed text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#64748B] dark:placeholder:text-[#6F7E91] focus:outline-none max-h-48"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStopAll}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] px-3.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              aria-label="Interromper geração"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Parar</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!text.trim()}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#CBD5E1] dark:disabled:bg-[#232F40] disabled:text-[#64748B] text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
              aria-label="Enviar mensagem"
            >
              <ArrowUp className="h-4.5 w-4.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
