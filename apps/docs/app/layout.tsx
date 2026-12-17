import type { Metadata } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import { Provider } from '@/components/provider';
import './global.css';

// The landing page's faces (apps/web/src/app/layout.tsx), from copies in this app (fonts/, SIL OFL
// 1.1), so no page makes a third-party font request.
const manrope = localFont({
  src: '../fonts/Manrope-Latin.woff2',
  weight: '200 800',
  display: 'swap',
  variable: '--font-manrope',
});

// Draws ₦ and the Yoruba, Igbo and Hausa letters Manrope lacks; used only for those characters.
const interGlyphs = localFont({
  src: '../fonts/Inter-400-700.woff2',
  weight: '400 700',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--font-glyph-fallback',
  declarations: [
    {
      prop: 'unicode-range',
      value: 'U+20A6, U+0300-036F, U+0180-024F, U+0250-02AF, U+1E00-1EFF',
    },
  ],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://docs.usetipme.xyz'),
  title: {
    default: 'TipMe developers',
    template: '%s | TipMe developers',
  },
  description: 'Take tips through TipMe from your own site, app or platform.',
  icons: {
    icon: [
      { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/favicon-48.png', sizes: '48x48', type: 'image/png' },
    ],
    apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180' },
  },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en-NG"
      className={`${manrope.variable} ${interGlyphs.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col">
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
