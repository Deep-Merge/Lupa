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
  colorScheme: 'dark light',
  themeColor: '#10141d',
};

/* Sets the language and the theme before the first paint, so a light page never flashes dark. Dark is the default. */
const langScript = `try{var d=document.documentElement,l=localStorage.getItem('lupa-locale'),t=localStorage.getItem('lupa-theme');if(l)d.lang=l==='en'?'en':'es-CO';if(t==='light'){d.dataset.theme='light';var m=document.querySelector('meta[name=theme-color]');if(m)m.content='#f4f6fa'}}catch(e){}`;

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
