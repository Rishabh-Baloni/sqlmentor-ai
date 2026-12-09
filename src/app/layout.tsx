import { ConvexAuthNextjsServerProvider } from '@convex-dev/auth/nextjs/server';
import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import type { ReactNode } from 'react';
import Providers from '@/components/Providers';
import { Commissioner, Geist_Mono, Outfit } from 'next/font/google';
import './globals.css';

const outfit = Outfit({ subsets: ['latin'], weight: ['500', '600'], variable: '--font-outfit', display: 'swap' });
const commissioner = Commissioner({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-commissioner', display: 'swap' });
const geistMono = Geist_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-geist-mono', display: 'swap' });

export const metadata: Metadata = { title: 'SQLMentor', description: 'An AI companion that teaches SQL, challenges you and preps you for interviews.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

const themeInit = `try{var c=localStorage.getItem('sqlmentor-theme');var d=c==='dark'||(c!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const body = (
    <html lang="en" suppressHydrationWarning className={`${outfit.variable} ${commissioner.variable} ${geistMono.variable}`}>
      <head><Script id="theme-init" strategy="beforeInteractive">{themeInit}</Script></head>
      <body><Providers>{children}</Providers></body>
    </html>
  );
  // Without a Convex deployment the app still runs (practice only), so skip the auth server provider.
  return process.env.NEXT_PUBLIC_CONVEX_URL ? <ConvexAuthNextjsServerProvider>{body}</ConvexAuthNextjsServerProvider> : body;
}
