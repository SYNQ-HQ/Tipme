import { useRouter } from 'expo-router';
import {
  claimClosedWords,
  claimLinkDay,
  useClaimLink,
} from '@/app/sign-up/claim/use-claim-link';
import { useSiteHost } from '@/lib/site-host';
import { Flow, type FlowPage } from '~/shell/flow';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Problem } from '~/ui/parts';
import { useEmailPages } from './email-pages';
import { wayOut } from './leave';
import { Said, Wait } from './pieces';

/** Claiming a username someone at TipMe kept. The code in the link never shows. */
export function Claim() {
  const router = useRouter();
  const { view, busy, error, claim, signedIn, toDashboard } = useClaimLink();
  const host = useSiteHost();
  const name = 'name' in view ? view.name : '';
  const email = useEmailPages({
    title: `@${name} is waiting for you`,
    lead:
      view.step === 'sign-in'
        ? `Someone at TipMe kept this username for you. The link works once, until ${claimLinkDay.format(new Date(view.expiresAt))}.`
        : '',
    onSignedIn: signedIn,
  });
  const pages = (): FlowPage[] => {
    switch (view.step) {
      case 'checking':
        return [{ key: 'checking', body: <Wait label="Checking your link" /> }];
      case 'sign-in':
        return email.pages;
      case 'closed': {
        const words = claimClosedWords(view.state);
        return [
          {
            key: 'closed',
            body: (
              <Said
                // Too many tries is a lockout: no face there.
                {...(view.state === 'limited'
                  ? { icon: 'lock' }
                  : { heart: 'wonder' })}
                title={words.title}
                testID="claim"
                foot={
                  <>
                    <Button
                      label="Create a page"
                      kind="purple"
                      full
                      href="/sign-up"
                    />
                    <Button label="Sign in" kind="plain" full href="/sign-in" />
                  </>
                }
              >
                {words.text}
              </Said>
            ),
          },
        ];
      }
      case 'confirm':
        return [
          {
            key: 'confirm',
            title: `Claim @${view.name}`,
            held: busy,
            body: (
              <Screen
                testID="claim"
                centred
                lead={
                  view.current
                    ? `Your username changes from @${view.current} to @${view.name}. Old links and QR codes keep working.`
                    : `Your page will be at ${host}/@${view.name}. Only you can see it until you put it online.`
                }
                foot={
                  <Button
                    label={`Claim @${view.name}`}
                    kind="purple"
                    full
                    busy={busy}
                    onPress={() => void claim()}
                  />
                }
              >
                <Problem>{error}</Problem>
              </Screen>
            ),
          },
        ];
      case 'claimed':
        return [
          {
            key: 'claimed',
            held: true,
            body: (
              <Said
                heart="glad"
                title={`@${view.name} is yours`}
                testID="claim"
                foot={
                  <Button
                    label="Go to Home"
                    kind="purple"
                    full
                    onPress={toDashboard}
                  />
                }
              >
                {view.previous
                  ? `Links and QR codes with @${view.previous} still lead to your page.`
                  : `Your page is at ${host}/@${view.name}.`}
              </Said>
            ),
          },
        ];
    }
  };
  return <Flow pages={pages()} onBack={email.back} leave={wayOut(router)} />;
}
