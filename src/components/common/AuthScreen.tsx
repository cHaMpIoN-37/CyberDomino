import React, { useState } from 'react';
import { AlertCircle, Shield } from 'lucide-react';
import { login, register, type AuthenticatedUser } from '../../services/api';

interface AuthScreenProps {
  onAuthenticated: (user: AuthenticatedUser) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await (mode === 'login' ? login(email, password) : register(email, password));
      onAuthenticated(result.user);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#070B12] text-slate-100 flex items-center justify-center p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-lg border border-[#263244] bg-[#0B111A] p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-center gap-3">
          <div className="rounded-md border border-cyan-500/30 bg-cyan-950/30 p-2 text-cyan-300">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">CyberDomino</h1>
            <p className="text-xs text-slate-400">Sign in to your private SBOM workspace</p>
          </div>
        </div>

        <div>
          <h2 className="text-sm font-semibold text-slate-200">
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            SBOM analyses are private to the account that uploaded them.
          </p>
        </div>

        <label className="block space-y-1.5 text-xs text-slate-300">
          Email
          <input
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="w-full rounded border border-[#263244] bg-[#070B12] px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-500"
          />
        </label>

        <label className="block space-y-1.5 text-xs text-slate-300">
          Password
          <input
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            minLength={12}
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="w-full rounded border border-[#263244] bg-[#070B12] px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-500"
          />
          {mode === 'register' && (
            <span className="block text-[11px] text-slate-500">Use 12 to 128 characters.</span>
          )}
        </label>

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded border border-red-500/30 bg-red-950/20 p-3 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
        >
          {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>

        <p className="text-center text-xs text-slate-400">
          {mode === 'login' ? 'Need an account?' : 'Already registered?'}{' '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            className="font-medium text-cyan-300 hover:text-cyan-200"
          >
            {mode === 'login' ? 'Create one' : 'Sign in'}
          </button>
        </p>
      </form>
    </main>
  );
};
