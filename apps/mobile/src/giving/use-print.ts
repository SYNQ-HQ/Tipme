import { printAsync } from 'expo-print';
import { useState } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { track } from '@/lib/analytics';
import type { GivingCode } from '@/lib/giving/codes';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { say } from '~/ui/toast';
import { useCodes } from './code-parts';
import { closedPrinting } from './receipt';
import { paperOf, signsHtml, signSvg, type Shape } from './sign';

/** The organisation's codes on paper: which paper, which colour, and handing them to the phone's printing. */
export function usePrintSigns(organisation: GivingOrganisationDetail) {
  const { codes, logo, retry } = useCodes(organisation);
  const [shape, setShape] = useState<Shape>('sign');
  const [inkId, setInkId] = useState<(typeof SIGN_INKS)[number]['id']>('black');
  const [busy, setBusy] = useState(false);
  const ink = SIGN_INKS.find(({ id }) => id === inkId) ?? SIGN_INKS[0];
  const print = async (sheets: readonly GivingCode[]) => {
    if (logo === undefined) return;
    setBusy(true);
    track('qr_printed', { surface: 'qr' });
    const signs = sheets.map((code) =>
      signSvg({
        code,
        organisation: organisation.name,
        logo,
        ink,
        // The printed page is drawn by the phone's browser, which has the phone's typeface.
        font: () => '-apple-system, Roboto, Arial, sans-serif',
      }),
    );
    try {
      await printAsync({ html: signsHtml(signs, shape), ...paperOf(shape) });
    } catch (error) {
      if (!closedPrinting(error))
        say('We couldn’t print it. Please try again.');
    }
    setBusy(false);
  };
  return {
    codes,
    logo,
    retry,
    shape,
    setShape,
    inkId,
    setInkId,
    ink,
    busy,
    print,
  };
}
export const pagesOf = (count: number) =>
  `Print ${count} ${count === 1 ? 'page' : 'pages'}`;
