'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const navItems = [
  { href: '/', label: 'Dashboard', icon: '▣' },
  { href: '/clusters', label: 'Clustering', icon: '◉' },
  { href: '/pairs', label: 'Pairs Analysis', icon: '⚡' },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-56 min-h-screen bg-[#0d0d0d] border-r border-[#222] flex flex-col">
      <div className="p-4 border-b border-[#222]">
        <h1 className="text-sm font-bold text-[#00ff88] tracking-wider">SOLANA HUB</h1>
        <p className="text-[10px] text-[#555] mt-0.5">Clustering (DBSCAN) → Pairs → Backtest</p>
      </div>
      <nav className="flex-1 p-3 space-y-0.5">
        {navItems.map((item) => {
          const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-2 px-3 py-2 text-xs font-medium transition ${
                isActive
                  ? 'bg-[#1a1a1a] text-[#00ff88] border-l-2 border-[#00ff88] -ml-[2px] pl-[14px]'
                  : 'text-[#888] hover:text-[#ccc] hover:bg-[#151515]'
              }`}
            >
              <span className="opacity-70">{item.icon}</span>
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="p-3 border-t border-[#222] text-[10px] text-[#555]">
        v1.0 • Solana Ecosystem
      </div>
    </aside>
  );
}
