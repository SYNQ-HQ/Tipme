import { useRouter } from 'expo-router';
import { useHandleClaim } from '@/components/account/use-handle-claim';
import { UsernameForm } from '~/account/username';
import { Sheet } from '~/ui/sheet';
import type { Job } from './about-sheet';
import { Soft } from './parts';

/** A login with no page makes one: sign up's own check, claim and words. Then the welcome opens. */
export function OwnPageSheet({ open, onClose }: Job) {
  const router = useRouter();
  const claiming = useHandleClaim({
    onClaimed: () => {
      onClose();
      router.replace('/dashboard/welcome');
    },
  });
  return (
    <Sheet
      open={open}
      title="Choose your username"
      busy={claiming.busy}
      onClose={onClose}
      testID="own-page-sheet"
    >
      <Soft>
        This is the link you’ll share, so pick one you’ll keep. Changing it
        later is part of Pro.
      </Soft>
      <UsernameForm claiming={claiming} kind="black" />
    </Sheet>
  );
}
