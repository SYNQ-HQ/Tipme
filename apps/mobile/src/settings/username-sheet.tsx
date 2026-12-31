import {
  changesLeft,
  useHandleChange,
} from '@/app/dashboard/settings/sections/use-my-page';
import { PRO } from '@/lib/dashboard-nav';
import { useSiteHost } from '@/lib/site-host';
import { PRESSED } from '~/account/form';
import { Field } from '~/ui/field';
import { Pair, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { say } from '~/ui/toast';
import type { Job } from './about-sheet';
import { Acts, Lead, Soft } from './parts';

/** Another username: whether it can be, the new one, then what changing it means before it is done. */
export function Username({ open, onClose }: Job) {
  const host = useSiteHost();
  const model = useHandleChange('');
  const { profile, left, takeBack, freeChange, special, busy, error } = model;
  const next = model.confirming;
  const free = !special && profile.plan !== 'pro';
  const spent = !special && !free && left === 0;
  const same = model.wanted === profile.handle;
  const old = model.previous.length > 0 && (
    <Soft>{`These lead to your page too: ${model.previous.map((name) => `@${name}`).join(', ')}`}</Soft>
  );
  const review = () => {
    if (!busy && !same) void model.review(PRESSED);
  };
  return (
    <Sheet
      open={open}
      title={
        next
          ? `Change to @${next}?`
          : takeBack
            ? 'Choose a new username'
            : free || spent
              ? 'Username'
              : 'Change your username'
      }
      busy={busy}
      onClose={onClose}
      testID="username-sheet"
    >
      {next ? (
        <>
          <Soft>
            {takeBack
              ? `Links and QR codes with @${takeBack.handle} will stop working now.`
              : `Old links and printed QR codes keep working, and nobody else can take @${profile.handle}.`}
          </Soft>
          <Pair first label="Your new link">{`${host}/@${next}`}</Pair>
          {!special && left !== null && (
            <Pair label="Changes left after this">{left - 1}</Pair>
          )}
          <Acts>
            <Button
              label="Yes, change it"
              full
              busy={busy}
              onPress={async () => {
                if (busy || !(await model.save(next))) return;
                say(`Your page is now at ${host}/@${next}`);
                onClose();
              }}
            />
            <Button
              label="Go back"
              kind="quiet"
              full
              disabled={busy}
              onPress={model.closeConfirm}
            />
          </Acts>
        </>
      ) : free || spent ? (
        <>
          <Lead>{`@${profile.handle}`}</Lead>
          <Problem>{error}</Problem>
          <Soft>
            {free
              ? 'You can change it with Pro. Old links and printed codes would keep working.'
              : 'You’ve used all your changes. The TipMe team can change it for you.'}
          </Soft>
          {old}
          <Acts>
            {free ? (
              <Button label="See Pro" full href={PRO} onPress={onClose} />
            ) : (
              <Button
                label="Ask TipMe"
                full
                href="mailto:support@usetipme.xyz"
              />
            )}
          </Acts>
        </>
      ) : (
        <>
          <Soft>
            {special
              ? 'This change is free. It won’t use up any of your changes.'
              : left === null
                ? 'Going back to an old one counts as a change too.'
                : `${changesLeft(left)[0]!.toUpperCase()}${changesLeft(left).slice(1)}. Going back to an old one counts too.`}
          </Soft>
          <Field
            label="Username"
            maxLength={31}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            value={model.handle}
            onChangeText={model.type}
            onSubmitEditing={review}
            hint="3 to 30 letters, numbers or underscores."
            problem={error}
          />
          {!freeChange && old}
          <Acts>
            <Button
              label="Continue"
              full
              busy={busy}
              disabled={same}
              onPress={review}
            />
          </Acts>
        </>
      )}
    </Sheet>
  );
}
