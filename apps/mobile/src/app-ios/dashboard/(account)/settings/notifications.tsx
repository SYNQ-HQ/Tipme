import { useContext } from 'react';
import { RecipientContext } from '@/components/account/recipient-context';
import { NotificationsPage } from '~/settings/notifications-page';

export default function NotificationsScreen() {
  return (
    <NotificationsPage hasPage={useContext(RecipientContext) !== null} />
  );
}
