import { useMemo } from 'react';
import {
  useLocalSearchParams,
  usePathname as useExpoPathname,
  useRouter as useExpoRouter,
} from 'expo-router';
import { followHref } from './links';

// The website's router, for shared hooks that move the page: the app keeps the website's own paths.
export function useRouter() {
  const router = useExpoRouter();
  return useMemo(
    () => ({
      push: (href: string) => followHref(router, href),
      replace: (href: string) => followHref(router, href, 'replace'),
      back: () =>
        router.canGoBack() ? router.back() : router.replace('/dashboard'),
      refresh: () => undefined,
      prefetch: () => undefined,
    }),
    [router],
  );
}
// Each screen reads its own address: one that is covered by another must not take on that one's.
export const usePathname = () => useExpoPathname();
export const useParams = <T extends Record<string, string>>() =>
  useLocalSearchParams() as unknown as T;
export const useSearchParams = () => {
  const all = useLocalSearchParams();
  return useMemo(
    () =>
      new URLSearchParams(Object.entries(all).map(([k, v]) => [k, String(v)])),
    [all],
  );
};
export const redirect = (): never => {
  throw new Error('redirect() is the website’s own; use the router here.');
};
export const notFound = redirect;
