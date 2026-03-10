'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export default function Header() {
  const { user, logout } = useAuth();
  const [connected, setConnected] = useState<boolean | null>(null);

  useEffect(() => {
    const check = async () => {
      try {
        const r = await fetch(`${API_URL}/health`, { cache: 'no-store' });
        setConnected(r.ok);
      } catch {
        setConnected(false);
      }
    };
    check();
    const id = setInterval(check, 15000);
    return () => clearInterval(id);
  }, []);

  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="h-12 px-4 flex items-center justify-between bg-[#0a0a0a] border-b border-[#222]">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              connected === null ? 'bg-[#555]' : connected ? 'bg-[#00ff88] animate-pulse' : 'bg-[#ff4444]'
            }`}
          />
          <span className="text-[11px] text-[#888] uppercase tracking-wider">
            {connected === null ? 'Checking...' : connected ? 'API Connected' : 'Disconnected'}
          </span>
        </div>
      </div>

      <div className="relative">
        <button
          onClick={() => setMenuOpen(!menuOpen)}
          className="flex items-center gap-2 px-3 py-1.5 text-xs text-[#888] hover:text-[#ccc] border border-[#222] hover:border-[#333] transition"
        >
          <span className="w-6 h-6 rounded bg-[#1a1a1a] flex items-center justify-center text-[#00ff88] text-[10px] font-bold">
            {user?.name?.[0]?.toUpperCase() || '?'}
          </span>
          {user?.name || 'Account'}
          <span className="text-[#555]">▼</span>
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
            <div className="absolute right-0 top-full mt-1 w-48 bg-[#111] border border-[#222] py-1 z-20">
              <div className="px-3 py-2 text-[11px] text-[#555] border-b border-[#222]">
                {user?.email}
              </div>
              <button
                onClick={() => {
                  logout();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-xs text-[#ff4444] hover:bg-[#1a1a1a]"
              >
                Log out
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
}
