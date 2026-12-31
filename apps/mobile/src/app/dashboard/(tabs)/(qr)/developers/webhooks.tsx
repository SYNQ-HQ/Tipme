import { useLocalSearchParams } from 'expo-router';
import { modeAsked } from '~/developers/frame';
import { HookPage, HooksPage } from '~/developers/hook-pages';

/** `?id=`: one webhook, as on the website; `?add=live`: with a new one asked for at once. */
export default function WebhooksScreen() {
  const { id, add } = useLocalSearchParams<{ id?: string; add?: string }>();
  return id ? (
    <HookPage key={id} id={id} />
  ) : (
    <HooksPage add={modeAsked(add)} />
  );
}
