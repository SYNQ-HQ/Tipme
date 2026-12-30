import { useLocalSearchParams } from 'expo-router';
import { Developers } from '~/developers/developers';
import { modeAsked } from '~/developers/frame';
import { HookPage } from '~/developers/hooks';

/** `?id=`: one webhook, as on the website. */
export default function WebhooksScreen() {
  const { id, add } = useLocalSearchParams<{ id?: string; add?: string }>();
  return id ? (
    <HookPage key={id} id={id} />
  ) : (
    <Developers tab="hooks" make={modeAsked(add)} />
  );
}
