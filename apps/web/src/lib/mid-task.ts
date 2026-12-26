import { MODAL_OPEN_SELECTOR } from './sticker-bomb.ts';

/** Whether someone is part way through something a redraw would lose: a sheet open, or a field in use. */
export const midTask = (page: Pick<Document, 'querySelector'>): boolean =>
  page.querySelector(
    `${MODAL_OPEN_SELECTOR}, input:focus, textarea:focus, select:focus`,
  ) !== null;
