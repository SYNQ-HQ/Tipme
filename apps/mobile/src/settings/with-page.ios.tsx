import { Redirect } from 'expo-router';
import { useContext, type ReactNode } from 'react';
import { RecipientContext } from '@/components/account/recipient-context';

/** A part of the account that is about a page: a login with none is shown its account instead. */
export const WithPage = ({ children }: { children: ReactNode }) =>
  useContext(RecipientContext) ? (
    children
  ) : (
    <Redirect href="/dashboard/settings" />
  );
