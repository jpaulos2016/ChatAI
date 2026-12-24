import { Eye, EyeOff, Lock, Moon, Sun } from 'lucide-react';
import React, { useState } from 'react';
import { api, ApiError } from '../lib/api';

interface AuthScreenProps {
  initialized: boolean;
  envManaged: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (token: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialized,
  envManaged,
  theme,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password.trim()) {
      setError('Informe uma senha.');
      return;
    }

    if (!initialized) {
      if (password.length < 6) {
        setError('A senha inicial deve ter pelo menos 6 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As senhas não coincidem.');
        return;
      }
    }

    setLoading(true);
    try {
      const result = initialized
        ? await api.authLogin(password)
        : await api.authSetup(password);
      onAuthenticated(result.token);
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError('Erro ao conectar ao servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F6F8FA] dark:bg-[#0B0F14] text-[#0F172A] dark:text-[#E6EDF3]">
      <div className="flex items-center justify-between px-6 py-4">
        <span className="font-display text-lg font-semibold tracking-tight whitespace-nowrap">
          Mosaico Chat
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#121923] px-3 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F9] dark:hover:bg-[#1A2431] transition-colors cursor-pointer whitespace-nowrap"
          aria-label="Alternar tema"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 pb-16">
        <div className="w-full max-w-md rounded-xl border border-[#DCE3EC] dark:border-[#243041] bg-white dark:bg-[#11171F] p-8">
          <div className="mb-6">
            <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCE3EC] dark:border-[#243041] bg-[#F1F5F9] dark:bg-[#161E28] text-[#2563EB] dark:text-[#60A5FA]">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
              {initialized ? 'Acesso local' : 'Configurar senha inicial'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#475569] dark:text-[#8D9BAC]">
              {initialized
                ? envManaged
                  ? 'Digite a senha definida em ADMIN_PASSWORD para acessar suas conversas e provedores.'
                  : 'Digite sua senha de acesso local para desbloquear suas conversas e chaves de API.'
                : 'Primeiro acesso detectado. Defina a senha que protegerá suas conversas e chaves de API neste servidor.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1.5"
              >
                {initialized ? 'Senha' : 'Nova senha (mín. 6 caracteres)'}
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPass ? 'text' : 'password'}
                  autoFocus
                  autoComplete={initialized ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3.5 py-2.5 pr-10 text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:border-[#2563EB] dark:focus:border-[#60A5FA] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] cursor-pointer"
                  aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {!initialized && (
              <div>
                <label
                  htmlFor="auth-confirm"
                  className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1.5"
                >
                  Confirmar senha
                </label>
                <input
                  id="auth-confirm"
                  type={showPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-[#CBD5E1] dark:border-[#2B3748] bg-[#F8FAFC] dark:bg-[#0D131A] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:border-[#2563EB] dark:focus:border-[#60A5FA] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              {loading
                ? initialized
                  ? 'Entrando…'
                  : 'Salvando…'
                : initialized
                  ? 'Entrar'
                  : 'Definir senha e entrar'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E5EBF2] dark:border-[#1E2937] text-xs leading-relaxed text-[#64748B] dark:text-[#7D8C9F]">
            As chaves de API ficam armazenadas apenas no servidor. O navegador recebe somente uma sessão temporária.
          </div>
        </div>
      </div>
    </div>
  );
};
