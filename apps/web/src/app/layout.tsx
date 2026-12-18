import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { Providers } from '@/lib/providers';
import './globals.css';

/* Inter, self-hosted by Next: Spanish accents, tabular figures, optical sizes. */
const inter = Inter({ variable: '--font-inter', subsets: ['latin', 'latin-ext'], display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Lupa', template: '%s · Lupa' },
  description: 'Gestión integral de proyectos · Project management and finance',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  colorScheme: 'dark',
  themeColor: '#10141d',
};

/* Sets the page language before the first paint. The workspace is dark only. */
const langScript = `try{var l=localStorage.getItem('lupa-locale');if(l)document.documentElement.lang=l==='en'?'en':'es-CO'}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="es-CO" className={inter.variable} data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: langScript }} />
      </head>
      <body>
        {/* Providers read today's date in Bogotá for the cut-off filter, so they render per request. */}
        <Suspense fallback={null}>
          <Providers>{children}</Providers>
        </Suspense>
      </body>
    </html>
  );
}
