import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  JoinActs,
  JoinCard,
  JoinLede,
  JoinScreen,
  JoinTitle,
} from '~/account/join';
import { setDemo } from '~/demo/mode';
import { HAS_SERVER } from '~/native/config';
import { Button } from '~/ui/press';

/** The first screen, signed out: make a page, sign in, or look around with made-up people. */
export default function Start() {
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  const to = (path: string) =>
    router.push(
      (next ? `${path}?next=${encodeURIComponent(next)}` : path) as never,
    );
  return (
    <JoinScreen testID="start">
      <JoinCard peek="glad">
        {/* Broken here so neither line is one lone word, from 320 to 430 wide. */}
        <JoinTitle center>{'A little tip goes\na long\u00a0way'}</JoinTitle>
        <JoinLede center>
          Get tipped from your own page, and take the money out to your bank.
        </JoinLede>
        <JoinActs>
          {HAS_SERVER && (
            <>
              <Button
                label="Create your page"
                kind="purple"
                full
                onPress={() => to('/sign-up')}
              />
              <Button
                label="Sign in"
                kind="quiet"
                full
                onPress={() => to('/sign-in')}
              />
            </>
          )}
          <Button
            label="Look around first"
            kind={HAS_SERVER ? 'quiet' : 'purple'}
            full
            hint="Opens a demo with made-up people and money"
            onPress={() => {
              setDemo(true);
              router.replace('/dashboard' as never);
            }}
          />
        </JoinActs>
      </JoinCard>
    </JoinScreen>
  );
}
