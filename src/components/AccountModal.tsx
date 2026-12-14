import { Lock, LogOut, Mail, User, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SupportedLanguage, UserProfile } from '../types.ts';

interface AccountModalProps {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onUpdateProfile: (updates: {
    name?: string;
    country?: string;
    preferred_language?: SupportedLanguage;
  }) => Promise<void>;
  onRegisterAccount: (params: { email: string; password: string; name?: string }) => Promise<void>;
  onLoginAccount: (params: { email: string; password: string }) => Promise<void>;
  onLogout: () => Promise<void>;
}

const COUNTRY_OPTIONS = [
  'Jamaica',
  'Trinidad and Tobago',
  'Barbados',
  'Bahamas',
  'Saint Lucia',
  'Grenada',
  'Antigua and Barbuda',
  'Saint Vincent and the Grenadines',
  'Dominica',
  'Saint Kitts and Nevis',
  'Belize',
  'Guyana',
  'Haiti',
  'Dominican Republic',
  'Cuba',
  'Puerto Rico',
  'Cayman Islands',
  'Turks and Caicos Islands',
  'United States',
  'United Kingdom',
  'Canada',
  'France',
  'Spain',
  'Portugal',
  'Brazil',
  'Mexico',
  'Australia',
  'India',
  'Nigeria',
  'South Africa',
  'Japan',
  'Germany',
];

export function AccountModal({
  open,
  user,
  onClose,
  onUpdateProfile,
  onRegisterAccount,
  onLoginAccount,
  onLogout,
}: AccountModalProps) {
  const [name, setName] = useState(user.name);
  const [country, setCountry] = useState(user.country);
  const [language, setLanguage] = useState<SupportedLanguage>(user.preferred_language);
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [email, setEmail] = useState(user.email || '');
  const [password, setPassword] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setName(user.name);
    setCountry(user.country);
    setLanguage(user.preferred_language);
    setEmail(user.email || '');
    setPassword('');
    setErrorMsg(null);
    setStatusMsg(null);
  }, [user.id, user.name, user.country, user.preferred_language, user.email, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSavePrefs(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await onUpdateProfile({ name, country, preferred_language: language });
      setStatusMsg('Preferences saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAccountAuth(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (authMode === 'register') {
        await onRegisterAccount({ email, password, name });
        setStatusMsg('Account created. Your saved garden and images are private to your account.');
      } else {
        await onLoginAccount({ email, password });
        setStatusMsg('Signed in. Your private garden and history are loaded.');
      }
      setPassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Account and regional preferences"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#DDE3D8] bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-[#EAEFE6] pb-4">
          <div className="flex items-center gap-2.5">
            <User className="h-5 w-5 text-[#1F5E3B]" />
            <h2 className="font-display text-xl font-semibold text-[#1A211C]">Account & Region</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#4F5A52] hover:bg-[#EFF2EC]"
            aria-label="Close account modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-[#DDE3D8] bg-[#F7F8F5] p-3.5 text-sm">
          <p className="font-medium text-[#1A211C]">
            {user.is_anonymous ? 'Private Browser Session' : `Signed in as ${user.email}`}
          </p>
          <p className="mt-0.5 text-xs text-[#4F5A52]">
            {user.is_anonymous
              ? 'Your saved plants and photos are private to this session. Create a password-protected account below to access them across devices.'
              : 'Your saved garden, photos, and identification history are private to your account.'}
          </p>
        </div>

        <form onSubmit={handleSavePrefs} className="mt-5 space-y-4">
          <div>
            <label htmlFor="acc-name" className="block text-xs font-semibold text-[#4F5A52]">
              Display name
            </label>
            <input
              id="acc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-white px-3.5 py-2 text-sm text-[#1A211C]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="acc-country" className="block text-xs font-semibold text-[#4F5A52]">
                Default country / region
              </label>
              <select
                id="acc-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-white px-3 py-2 text-sm text-[#1A211C]"
              >
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="acc-lang" className="block text-xs font-semibold text-[#4F5A52]">
                Preferred language
              </label>
              <select
                id="acc-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-white px-3 py-2 text-sm text-[#1A211C]"
              >
                <option value="en">English (en)</option>
                <option value="fr">Français (fr)</option>
                <option value="es">Español (es)</option>
                <option value="pt">Português (pt)</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] rounded-xl bg-[#1F5E3B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#17472C] disabled:opacity-50"
          >
            Save preferences
          </button>
        </form>

        {user.is_anonymous ? (
          <div className="mt-6 border-t border-[#EAEFE6] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-[#1A211C]">
                <Lock className="h-4 w-4 text-[#1F5E3B]" />
                <span>{authMode === 'register' ? 'Save account with password' : 'Sign in to account'}</span>
              </h3>
              <div className="flex rounded-lg border border-[#DDE3D8] bg-[#EFF2EC] p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setErrorMsg(null);
                    setStatusMsg(null);
                  }}
                  className={`min-h-[34px] rounded-md px-2.5 py-1 transition-colors ${
                    authMode === 'register' ? 'bg-white text-[#1F5E3B] shadow-xs' : 'text-[#4F5A52]'
                  }`}
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setErrorMsg(null);
                    setStatusMsg(null);
                  }}
                  className={`min-h-[34px] rounded-md px-2.5 py-1 transition-colors ${
                    authMode === 'login' ? 'bg-white text-[#1F5E3B] shadow-xs' : 'text-[#4F5A52]'
                  }`}
                >
                  Sign in
                </button>
              </div>
            </div>

            <form onSubmit={handleAccountAuth} className="mt-3 space-y-2.5">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4F5A52]" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-white pl-9 pr-3.5 py-2 text-sm text-[#1A211C]"
                />
              </div>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={authMode === 'register' ? 'Choose password (8+ characters)' : 'Enter password'}
                className="min-h-[44px] w-full rounded-xl border border-[#C9D2C4] bg-white px-3.5 py-2 text-sm text-[#1A211C]"
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] w-full rounded-xl border border-[#1F5E3B] bg-[#EBF5EE] px-4 py-2 text-sm font-semibold text-[#1F5E3B] hover:bg-[#DCEADB] disabled:opacity-50"
              >
                {authMode === 'register' ? 'Create account & keep my photos' : 'Sign in'}
              </button>
            </form>
          </div>
        ) : (
          <div className="mt-6 border-t border-[#EAEFE6] pt-4">
            <button
              type="button"
              onClick={onLogout}
              className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E7C6C6] px-4 py-2 text-sm font-medium text-[#9E2A2B] hover:bg-[#FCEAEA]"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out & start private session</span>
            </button>
          </div>
        )}

        {statusMsg ? <p className="mt-4 text-sm font-medium text-[#1F5E3B]">{statusMsg}</p> : null}
        {errorMsg ? <p className="mt-4 text-sm font-medium text-[#9E2A2B]">{errorMsg}</p> : null}
      </div>
    </div>
  );
}
