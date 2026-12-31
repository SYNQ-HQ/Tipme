import { forgetLock } from '~/lock/lock';
import { forgetFace } from '~/withdraw/face-pin';
import { forgetWidgets } from './widgets';

/** Signed out: the phone keeps no PIN of theirs and no lock, and its widgets none of their money or words. */
export const forgetHere = (): void => {
  forgetFace();
  forgetLock();
  forgetWidgets();
};
