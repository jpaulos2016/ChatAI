import {
  Check,
  LogOut,
  MessageSquare,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { Conversation } from '../types';

interface SidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  theme: 'dark' | 'light';
  isOpen: boolean;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => Promise<void>;
  onDeleteChat: (id: string) => Promise<void>;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

function formatRelativeDate(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return 'agora';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return new Date(timestamp).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

export const Sidebar: React.FC<SidebarProps> = ({
  conversations,
  activeId,
  theme,
  isOpen,
  onCloseMobile,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onOpenSettings,
  onToggleTheme,
  onLogout,
}) => {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.provider.toLowerCase().includes(q) ||
        c.model.toLowerCase().includes(q)
    );
  }, [conversations, search]);

  const startRename = (conv: Conversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setDraftTitle(conv.title);
  };

  const commitRename = async (id: string) => {
    const trimmed = draftTitle.trim();
    setEditingId(null);
    if (trimmed) {
      await onRenameChat(id, trimmed);
    }
  };

  const sidebarContent = (
    <aside className="flex h-full w-[268px] shrink-0 flex-col border-r border-[#DCE3EC] dark:border-[#1E2937] bg-[#FFFFFF] dark:bg-[#0F141B]">
      {/* Brand header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-[#E5EBF2] dark:border-[#1B2430]">
        <span className="font-display text-[15px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap">
          Mosaico Chat
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden rounded-md p-1.5 text-[#64748B] hover:bg-[#F1F5F9] dark:hover:bg-[#1B2430] cursor-pointer"
          aria-label="Fechar barra lateral"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* New chat + search */}
      <div className="p-3 space-y-2.5">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] px-3.5 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Nova conversa</span>
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#64748B] dark:text-[#7D8C9F]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar conversas…"
            className="w-full rounded-lg border border-[#DCE3EC] dark:border-[#222E3D] bg-[#F6F8FA] dark:bg-[#141B24] py-2 pl-8 pr-3 text-xs text-[#0F172A] dark:text-[#E2E8F0] placeholder:text-[#64748B] dark:placeholder:text-[#6F7E91] focus:border-[#2563EB] dark:focus:border-[#60A5FA] focus:outline-none"
          />
        </div>
      </div>

      {/* Conversations list */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-[#64748B] dark:text-[#7D8C9F]">
            {search.trim() ? 'Nenhuma conversa encontrada.' : 'Suas conversas aparecerão aqui.'}
          </div>
        ) : (
          filtered.map((conv) => {
            const isActive = conv.id === activeId;
            const isEditing = editingId === conv.id;
            const isConfirmingDelete = confirmDeleteId === conv.id;

            return (
              <div
                key={conv.id}
                onClick={() => {
                  if (!isEditing && !isConfirmingDelete) {
                    onSelectChat(conv.id);
                    onCloseMobile();
                  }
                }}
                className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#EFF6FF] dark:bg-[#172130] text-[#0F172A] dark:text-[#F8FAFC]'
                    : 'text-[#334155] dark:text-[#B4C0CF] hover:bg-[#F1F5F9] dark:hover:bg-[#151D27]'
                }`}
              >
                <MessageSquare
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-[#2563EB] dark:text-[#60A5FA]' : 'text-[#64748B] dark:text-[#6F7E91]'
                  }`}
                />

                {isEditing ? (
                  <form
                    className="flex flex-1 items-center gap-1 min-w-0"
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void commitRename(conv.id);
                    }}
                  >
                    <input
                      autoFocus
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      onBlur={() => void commitRename(conv.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="w-full min-w-0 rounded border border-[#2563EB] bg-white dark:bg-[#0B0F14] px-1.5 py-0.5 text-xs text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none"
                    />
                    <button
                      type="submit"
                      onMouseDown={(e) => e.preventDefault()}
                      className="p-1 text-emerald-600 dark:text-emerald-400 cursor-pointer"
                      aria-label="Salvar título"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="flex-1 min-w-0">
                    <div className="truncate text-[13px] font-medium leading-tight">
                      {conv.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#7A889B] tabular-nums truncate">
                      <span>{conv.mode === 'compare' ? 'Comparar' : conv.provider}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeDate(conv.updated_at)}</span>
                    </div>
                  </div>
                )}

                {!isEditing && (
                  <div
                    className={`flex items-center gap-0.5 shrink-0 ${
                      isConfirmingDelete ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                    } transition-opacity`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isConfirmingDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteChat(conv.id);
                          }}
                          className="rounded px-1.5 py-0.5 text-[11px] font-medium bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                        >
                          Apagar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="p-1 text-[#64748B] hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                          aria-label="Cancelar exclusão"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => startRename(conv, e)}
                          className="rounded p-1 text-[#64748B] hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                          aria-label="Renomear conversa"
                          title="Renomear"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(conv.id)}
                          className="rounded p-1 text-[#64748B] hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          aria-label="Apagar conversa"
                          title="Apagar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer actions */}
      <div className="border-t border-[#E5EBF2] dark:border-[#1B2430] p-2 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#17202B] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Settings className="h-4 w-4 text-[#64748B] dark:text-[#8D9BAC]" />
          <span>Provedores e chaves</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#17202B] transition-colors cursor-pointer whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-[#64748B] dark:text-[#8D9BAC]" />
            ) : (
              <Moon className="h-4 w-4 text-[#64748B] dark:text-[#8D9BAC]" />
            )}
            <span>{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center justify-center rounded-lg p-2 text-[#64748B] dark:text-[#8D9BAC] hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
            aria-label="Sair"
            title="Sair"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <div className={`hidden lg:flex h-full ${isOpen ? '' : 'lg:hidden'}`}>{sidebarContent}</div>

      {/* Mobile drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
