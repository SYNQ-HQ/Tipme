export interface HandOverProps {
  /** The page's address, as it is read. */
  link: string;
  /** The code isn't drawn yet, or is on its way to another app. */
  off: boolean;
  send: (save: boolean) => Promise<void>;
  copy: () => Promise<unknown>;
}
