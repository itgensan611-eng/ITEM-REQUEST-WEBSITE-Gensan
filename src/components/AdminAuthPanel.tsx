import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { api, setAdminToken } from '../lib/api';
import {
  formatFirebaseAuthError,
  signInWithFirebaseGoogle,
} from '../lib/firebase';
import type { ItAdmin } from '../types';

interface AdminAuthPanelProps {
  onAuthenticated: (admin: ItAdmin) => void;
}

export const AdminAuthPanel: React.FC<AdminAuthPanelProps> = ({
  onAuthenticated,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await api.loginAdmin({
        identifier: identifier.trim(),
        password,
      });
      setAdminToken(result.token);
      onAuthenticated(result.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const user = await signInWithFirebaseGoogle();
      const idToken = await user.getIdToken();
      const result = await api.loginWithFirebaseIdToken(idToken);
      setAdminToken(result.token);
      onAuthenticated(result.admin);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Google IT Admin sign-in failed.'));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-xl border border-cyan-500/25 bg-[#08192E]/90 p-8 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-emerald-400/50 bg-white p-1">
            {!logoFailed ? (
              <img
                src="/assets/aistudio/LOGO_IT_2025_Transparent_83b8ea51.png"
                alt="IT Department Gensan"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-full w-full object-contain"
              />
            ) : (
              <Lock className="h-5 w-5 text-[#0F4C81]" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">IT Admin Login</h1>
            <p className="text-xs text-slate-400">
              Authorized Gensan IT personnel only
            </p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="mt-6 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="login-id"
              className="block text-xs font-medium text-slate-200"
            >
              IT Email or Username
            </label>
            <input
              id="login-id"
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="youremail@gmail.com"
              className="mt-1.5 block w-full rounded-md border border-slate-700/90 bg-[#051020] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
            />
          </div>

          <div>
            <label
              htmlFor="login-pass"
              className="block text-xs font-medium text-slate-200"
            >
              Password
            </label>
            <input
              id="login-pass"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 block w-full rounded-md border border-slate-700/90 bg-[#051020] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/25"
            />
          </div>

          <button
            type="submit"
            disabled={loading || googleLoading}
            className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign In to IT Workspace'}
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-700/80" />
            <span className="mx-3 shrink-0 text-[11px] uppercase tracking-wider text-slate-400">
              or
            </span>
            <div className="flex-grow border-t border-slate-700/80" />
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading || googleLoading}
              className="gsi-material-button w-full justify-center"
            >
              <span className="gsi-material-button-content-wrapper">
                <svg className="gsi-material-button-icon" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>
                  {googleLoading ? 'Signing in with Google...' : 'Sign in with Google'}
                </span>
              </span>
            </button>
          </div>

          <p className="pt-1 text-center text-xs text-slate-400">
            Access is restricted to IT Admins. Contact an IT Super Admin for login credentials.
          </p>
        </form>
      </div>
    </div>
  );
};
