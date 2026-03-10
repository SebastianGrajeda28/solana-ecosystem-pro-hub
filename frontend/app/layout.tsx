import './globals.css';
import type { Metadata } from 'next';
import { AuthProvider } from '@/context/AuthContext';
import { DashboardDataProvider } from '@/context/DashboardDataContext';
import { ClusterDataProvider } from '@/context/ClusterDataContext';
import MainLayout from '@/components/MainLayout';

export const metadata: Metadata = {
  title: 'Solana Pairs Trading Hub',
  description: 'Professional pairs trading analysis for the Solana ecosystem',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-mono antialiased">
        <AuthProvider>
          <DashboardDataProvider>
            <ClusterDataProvider>
              <MainLayout>{children}</MainLayout>
            </ClusterDataProvider>
          </DashboardDataProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
