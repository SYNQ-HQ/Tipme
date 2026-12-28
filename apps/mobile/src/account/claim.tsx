import {
  claimClosedWords,
  claimLinkDay,
  useClaimLink,
} from '@/app/sign-up/claim/use-claim-link';
import { useSiteHost } from '@/lib/site-host';
import { Button } from '~/ui/press';
import { EmailCode } from './email-code';
import {
  JoinActs,
  JoinCard,
  JoinLede,
  JoinNote,
  JoinTitle,
  JoinWait,
} from './join';

/** Claiming a username someone at TipMe kept. The code in the link never shows. */
export function Claim() {
  const { view, busy, error, claim, signedIn, toDashboard } = useClaimLink();
  const host = useSiteHost();
  switch (view.step) {
    case 'checking':
      return <JoinWait label="Checking your link" />;
    case 'closed': {
      const words = claimClosedWords(view.state);
      return (
        // Too many tries is a lockout: no face there.
        <JoinCard {...(view.state === 'limited' ? {} : { inside: 'wonder' })}>
          <JoinTitle center>{words.title}</JoinTitle>
          <JoinLede center>{words.text}</JoinLede>
          <JoinActs>
            <Button label="Create a page" kind="purple" full href="/sign-up" />
            <Button label="Sign in" kind="quiet" full href="/sign-in" />
          </JoinActs>
        </JoinCard>
      );
    }
    case 'claimed':
      return (
        <JoinCard inside="glad">
          <JoinTitle center>{`@${view.name} is yours`}</JoinTitle>
          <JoinLede center>
            {view.previous
              ? `Links and QR codes with @${view.previous} still lead to your page.`
              : `Your page is at ${host}/@${view.name}.`}
          </JoinLede>
          <JoinActs>
            <Button
              label="Go to my dashboard"
              kind="purple"
              full
              onPress={toDashboard}
            />
          </JoinActs>
        </JoinCard>
      );
    case 'sign-in':
      return (
        <EmailCode
          title={`@${view.name} is waiting for you`}
          lede={`Someone at TipMe kept this username for you. The link works once, until ${claimLinkDay.format(new Date(view.expiresAt))}.`}
          onSignedIn={signedIn}
        />
      );
    case 'confirm':
      return (
        <JoinCard peek={error ? null : busy ? 'busy' : 'glad'}>
          <JoinTitle>{`Claim @${view.name}`}</JoinTitle>
          <JoinLede>
            {view.current
              ? `Your username changes from @${view.current} to @${view.name}. Old links and QR codes keep working.`
              : `Your page will be at ${host}/@${view.name}. Only you can see it until you put it online.`}
          </JoinLede>
          {error !== '' && (
            <JoinNote tone="bad" title="Not claimed">
              {error}
            </JoinNote>
          )}
          <JoinActs>
            <Button
              label={busy ? 'Claiming' : `Claim @${view.name}`}
              kind="purple"
              full
              busy={busy}
              onPress={() => void claim()}
            />
          </JoinActs>
        </JoinCard>
      );
  }
}
