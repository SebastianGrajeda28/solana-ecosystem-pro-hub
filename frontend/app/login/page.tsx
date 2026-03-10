'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { login } = useAuth();
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (login(email, password)) {
      router.push('/');
    } else {
      setError('Invalid credentials. Try demo@solana.hub / demo123');
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="border border-[#222] bg-[#0d0d0d] p-8">
          <div className="text-center mb-6">
            <h1 className="text-xl font-bold text-[#00ff88] tracking-wider">SOLANA HUB</h1>
            <p className="text-xs text-[#555] mt-1">Pairs Trading Pro</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[10px] text-[#555] uppercase tracking-wider mb-1.5">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-[#111] border border-[#222] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                placeholder="demo@solana.hub"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#555] uppercase tracking-wider mb-1.5">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-[#111] border border-[#222] px-3 py-2 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                placeholder="••••••••"
              />
            </div>
            {error && (
              <p className="text-xs text-[#ff4444]">{error}</p>
            )}
            <button
              type="submit"
              className="w-full py-2.5 bg-[#00ff88] text-black font-bold text-sm hover:bg-[#00cc6a] transition"
            >
              Sign in
            </button>
          </form>

          <p className="text-[10px] text-[#555] mt-4 text-center">
            Demo: demo@solana.hub / demo123
          </p>
        </div>
      </div>
    </div>
  );
}
