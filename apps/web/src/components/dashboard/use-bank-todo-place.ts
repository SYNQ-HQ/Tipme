'use client';
import { useState } from 'react';
import { bankTodoPlacement, type BankTodoPlace } from '@/lib/poster-home';
import { usePhone } from './use-phone';

/**
 * Where Home draws the add-bank to-do, decided once per visit at the first paint of its content
 * (bankTodoPlacement): `todoNow` is read at that moment and kept, so a to-do that arrives later
 * never moves the content. `contentShown` is whether Home's content is on screen.
 */
export function useBankTodoPlace(
  contentShown: boolean,
  todoNow: boolean,
): BankTodoPlace {
  const phone = usePhone();
  const [atFirstPaint, setAtFirstPaint] = useState<boolean | null>(null);
  // Set while rendering (React's derived-state pattern), so the first paint already has it.
  if (contentShown && atFirstPaint === null) setAtFirstPaint(todoNow);
  return bankTodoPlacement({
    phone,
    contentShown,
    todoKnownAtFirstPaint: contentShown ? (atFirstPaint ?? todoNow) : null,
  });
}
