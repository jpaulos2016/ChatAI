import { AlertCircle, Check, Copy, RotateCcw, Square } from 'lucide-react';
import React, { useState } from 'react';
import type { ChatMessage, ProviderInfo } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface MessageItemProps {
  message: ChatMessage;
  providers: ProviderInfo[];
  compact?: boolean;
  onStop?: () => void;
  onRetry?: (message: ChatMessage) => void;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  message,
  providers,
  compact = false,
  onStop,
  onRetry,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] md:max-w-[75%] rounded-2xl rounded-br-sm border border-[#DCE3EC] dark:border-[#243245] bg-[#EFF6FF] dark:bg-[#162233] px-4 py-3 text-[15px] leading-relaxed text-[#0F172A] dark:text-[#F1F5F9] whitespace-pre-wrap break-words">
          {message.content}
        </div>
      </div>
    );
  }

  const providerMeta = providers.find((p) => p.id === message.provider);
  const providerLabel = providerMeta?.shortLabel || message.provider || 'IA';
  const latencySec =
    typeof message.latency_ms === 'number' && message.latency_ms > 0
      ? `${(message.latency_ms / 1000).toFixed(1)}s`
      : null;
  const totalTokens =
    typeof message.input_tokens === 'number' || typeof message.output_tokens === 'number'
      ? (message.input_tokens || 0) + (message.output_tokens || 0)
      : null;

  const isError = Boolean(message.error_code);

  return (
    <div
      className={`${
        compact
          ? 'flex flex-col h-full rounded-xl border border-[#DCE3EC] dark:border-[#222D3C] bg-white dark:bg-[#11171F] p-4'
          : 'w-full'
      }`}
    >
      {/* Unboxed quiet metadata header */}
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] dark:text-[#8D9BAC] min-w-0">
          <span className="font-medium text-[#0F172A] dark:text-[#E2E8F0]">{providerLabel}</span>
          {message.model && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] truncate max-w-[200px]">{message.model}</span>
            </>
          )}
          {latencySec && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{latencySec}</span>
            </>
          )}
          {totalTokens !== null && totalTokens > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{totalTokens} tokens</span>
            </>
          )}
          {message.streaming && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#2563EB] dark:text-[#60A5FA]">gerando</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {message.streaming && onStop && (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1 rounded-md border border-[#DCE3EC] dark:border-[#2B3748] px-2 py-1 text-[11px] font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1D2735] cursor-pointer whitespace-nowrap"
            >
              <Square className="h-3 w-3 fill-current" />
              <span>Parar</span>
            </button>
          )}
          {!message.streaming && !isError && message.content && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#64748B] dark:text-[#8D9BAC] hover:bg-[#F1F5F9] dark:hover:bg-[#1A2431] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer whitespace-nowrap"
              title="Copiar resposta"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Content or error */}
      {isError ? (
        <div className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 text-sm text-red-800 dark:text-red-300">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0 space-y-2.5">
              <p className="leading-relaxed break-words">{message.content}</p>
              {onRetry && (
                <button
                  type="button"
                  onClick={() => onRetry(message)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-red-300 dark:border-red-800 bg-white dark:bg-[#1A1113] px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/60 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Tentar novamente</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className={compact ? 'flex-1 overflow-x-auto' : ''}>
          <MarkdownRenderer content={message.content} streaming={message.streaming} />
        </div>
      )}
    </div>
  );
};
