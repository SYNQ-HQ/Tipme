import type { ReactNode } from 'react';

/** An iPhone searches from a tab of its own. */
export const Finds = ({
  children,
}: {
  label: string;
  find: ReactNode;
  children: ReactNode;
}) => children;
