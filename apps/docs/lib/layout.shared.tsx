import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { Wordmark } from '@/components/wordmark';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="tm-nav-title">
          <Wordmark className="tm-nav-wordmark" label="TipMe" />
          <span className="tm-nav-label">Developers</span>
        </span>
      ),
      url: '/',
    },
    links: [
      { text: 'usetipme.xyz', url: 'https://usetipme.xyz', external: true },
      {
        text: 'Status',
        url: 'https://status.usetipme.xyz',
        external: true,
      },
    ],
  };
}
