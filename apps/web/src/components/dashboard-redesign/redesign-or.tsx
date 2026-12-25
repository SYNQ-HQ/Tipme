'use client';
import { createContext, useContext, type ReactNode } from 'react';

/** Whether the frame around this page is the redesigned one (the dashboard's shell says so). */
export const InRedesign = createContext(false);

/**
 * A page that people without the redesigned frame can open too (a login with only a business, an
 * unknown address inside one of today's screens): the redesign inside its own frame, else today's
 * page, so neither is ever drawn in the other's frame.
 */
export function RedesignOr({
  today,
  children,
}: {
  today: ReactNode;
  children: ReactNode;
}) {
  return useContext(InRedesign) ? children : today;
}
