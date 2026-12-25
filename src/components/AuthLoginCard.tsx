import { useState } from 'react';
import { KeyRound, Lock, Mail, User as UserIcon, X } from 'lucide-react';

interface AuthLoginCardProps {
  oauthConfigured: boolean;
  needsAdminBootstrap: boolean;
  onConnectGoogle: () => void;
  connectingOAuth: boolean;
  oauthError: string | null;
  onAuthSuccess: () => Promise<void>;
  onClose?: () => void;
}

export function AuthLoginCard({
  oauthConfigured,
  needsAdminBootstrap,
  onConnectGoogle,
  connectingOAuth,
  oauthError,
  onAuthSuccess,
  onClose,
}: AuthLoginCardProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const callbackUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : '/auth/callback';

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const endpoint = needsAdminBootstrap ? '/api/auth/setup-admin' : '/api/auth/login';
      const payload = needsAdminBootstrap
        ? { name: name.trim(), email: email.trim(), password }
        : { email: email.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal melakukan autentikasi.');
      }
      await onAuthSuccess();
      if (onClose) onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Terjadi kesalahan saat masuk.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {needsAdminBootstrap ? 'Klaim Akun Admin Pertama' : 'Masuk ke Nusantara Atlas'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {needsAdminBootstrap
              ? 'Login pertama akan otomatis ditetapkan sebagai Administrator utama untuk mengelola data spasial dan peran pengguna.'
              : 'Masuk dengan akun lokal atau hubungkan akun Google OAuth2 Anda.'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Tutup dialog masuk"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Email & Password Form (First-Run Admin Bootstrap or Standard Login) */}
      <form onSubmit={handleSubmitForm} className="mt-5 space-y-3.5">
        {needsAdminBootstrap && (
          <div>
            <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700">
              Nama Lengkap Admin
            </label>
            <div className="relative mt-1">
              <UserIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama administrator"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700">
            Email
          </label>
          <div className="relative mt-1">
            <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@nusantara-gis.id"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
            {needsAdminBootstrap ? 'Kata Sandi Baru (min. 8 karakter)' : 'Kata Sandi'}
          </label>
          <div className="relative mt-1">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="auth-password"
              type="password"
              required
              minLength={needsAdminBootstrap ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {formError && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
        >
          <Lock className="h-3.5 w-3.5" />
          {submitting
            ? 'Memproses...'
            : needsAdminBootstrap
              ? 'Daftar & Masuk sebagai Admin Pertama'
              : 'Masuk'}
        </button>
      </form>

      {/* Divider */}
      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-slate-200" />
        <span className="text-[11px] font-medium text-slate-400">atau masuk melalui OAuth2</span>
        <div className="h-px flex-1 bg-slate-200" />
      </div>

      {/* Google OAuth2 Button inside the Login Form */}
      <button
        type="button"
        onClick={onConnectGoogle}
        disabled={connectingOAuth}
        className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
      >
        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.08.72-2.46 1.15-4.225 1.15-3.25 0-6.01-2.19-6.99-5.14H1.01v3.14C3.02 21.13 7.18 24 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.01 14c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.14H1.01C.37 7.42 0 8.87 0 11.64s.37 4.22 1.01 5.5l4-3.14Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.18 0 3.02 2.87 1.01 6.86l4 3.14C5.99 6.94 8.75 4.75 12 4.75Z"
          />
        </svg>
        {connectingOAuth ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}
      </button>

      {oauthError && (
        <p role="alert" className="mt-2.5 text-xs font-medium text-red-600">
          {oauthError}
        </p>
      )}

      {!oauthConfigured && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
          <p className="font-semibold text-slate-800">
            Catatan OAuth2 Google (Opsional jika belum diatur)
          </p>
          <p className="mt-1">
            Isi <code className="font-mono">GOOGLE_CLIENT_ID</code> &amp;{' '}
            <code className="font-mono">GOOGLE_CLIENT_SECRET</code> di Secrets dan daftarkan callback:
          </p>
          <code className="mt-1.5 block truncate font-mono text-slate-800 select-all">
            {callbackUrl}
          </code>
        </div>
      )}
    </div>
  );
}
