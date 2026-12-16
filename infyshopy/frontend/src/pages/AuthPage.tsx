import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Lock, User, ArrowRight, ShieldCheck, Sparkles } from 'lucide-react';

export const AuthPage: React.FC = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = (location.state as any)?.from?.pathname || '/';

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const res = await login(username, password);
    setLoading(false);

    if (res.ok) {
      setPassword('');
      navigate(from, { replace: true });
    } else {
      setError(res.error || 'Failed to sign in');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#eeeaff] via-[#f7f9ff] to-[#e8f6ff] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#e2e8e5] rounded-2xl shadow-xl overflow-hidden">
        {/* Brand Header Banner */}
        <div className="bg-[#143e32] p-8 text-center text-white relative">
          <div className="text-3xl font-black tracking-tight flex items-center justify-center gap-1.5">
            <span>INFY</span>
            <span className="text-[#c6dc9b]">SHOPY</span>
          </div>
          <div className="text-[10px] tracking-[3px] uppercase text-[#a0bcaa] font-semibold mt-1">
            Marketplace Listing Studio
          </div>
          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 bg-[#ffffff15] rounded-full text-xs text-[#c6dc9b] font-medium border border-[#ffffff15]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Multi-Portal B2B Catalog Automation</span>
          </div>
        </div>

        {/* Sign In Form */}
        <div className="p-6">
          <h2 className="text-sm font-bold text-[#143e32] mb-1">Authorized Sign In</h2>
          <p className="text-[11px] text-gray-500 mb-5">
            This workspace is private. Enter your account credentials to continue.
          </p>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
            >
              <span>⚠️</span>
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSignIn} className="space-y-4" autoComplete="off">
            <div>
              <label htmlFor="infy-username" className="block text-xs font-semibold text-[#243b32] mb-1">
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  id="infy-username"
                  name="infy-account-id"
                  type="text"
                  required
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full pl-9 pr-3 py-2 text-xs border border-[#cdd8d2] rounded-lg focus:outline-none focus:border-[#143e32]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="infy-password" className="block text-xs font-semibold text-[#243b32] mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  id="infy-password"
                  name="infy-account-secret"
                  type="password"
                  required
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full pl-9 pr-3 py-2 text-xs border border-[#cdd8d2] rounded-lg focus:outline-none focus:border-[#143e32]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-[#143e32] text-white rounded-lg text-xs font-bold hover:bg-[#1a4f40] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
            >
              <span>{loading ? 'Authenticating...' : 'Sign In to Studio'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Security badge footer */}
          <div className="mt-6 pt-4 border-t border-gray-100 flex items-center justify-center gap-1.5 text-[11px] text-gray-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>JWT Protected Session · HttpOnly Cookie · Same-Origin CSRF Protected</span>
          </div>
        </div>
      </div>
    </div>
  );
};
