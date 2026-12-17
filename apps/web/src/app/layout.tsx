import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { Instrument_Sans, Plus_Jakarta_Sans } from 'next/font/google';
import { Providers } from '@/lib/providers';
import './globals.css';

/* One friendly, highly legible family for the whole product: Spanish accents, tabular figures, many weights. */
const jakarta = Plus_Jakarta_Sans({ variable: '--font-jakarta', subsets: ['latin', 'latin-ext'], display: 'swap' });
/* A refined display sans, used sparingly for brand headlines such as the sign-in panel. */
const display = Instrument_Sans({ variable: '--font-display', subsets: ['latin', 'latin-ext'], display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Lupa', template: '%s · Lupa' },
  description: 'Control financiero de proyectos · Project finance control',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f4ee' },
    { media: '(prefers-color-scheme: dark)', color: '#0e0b07' },
  ],
};

/* Applies the saved theme before the first paint, so dark mode never flashes white. */
const themeScript = `try{var t=localStorage.getItem('lupa-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light';var l=localStorage.getItem('lupa-locale');if(l)document.documentElement.lang=l==='en'?'en':'es-CO'}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="es-CO" className={`${jakarta.variable} ${display.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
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
