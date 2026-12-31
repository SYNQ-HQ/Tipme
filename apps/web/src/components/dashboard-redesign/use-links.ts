'use client';
import { useState } from 'react';
import {
  detectPlatform,
  isAdultPlatform,
  linkHandle,
  PRO_LINK_LIMIT,
  SOCIAL_PLATFORMS,
  socialLinkProblem,
  type SocialLink,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import {
  addRow,
  editorFrom,
  hiddenStatus,
  moveRow,
  rowProblems,
  setRowUrl,
  toggleFeatured,
  type LinkRow,
} from '@/lib/link-editor';
import { bareLink, wholeLink } from '@/lib/redesign-settings';
import { saveLinks } from '@/lib/save-links';

const PRO_LINKS = `Up to ${PRO_LINK_LIMIT} links, more sites, a big one and your own order come with Pro.`;
/** The site a link is to. */
export const siteOf = ({ platform }: Pick<SocialLink, 'platform'>) =>
  SOCIAL_PLATFORMS[platform].label;

/**
 * The page's links, for the website and both phones. Each change is saved as it is made; the server checks every one again.
 * `saved` is told what happened, in words. What can't be saved is in `problem`.
 */
export function useLinks(saved: (words: string) => void = () => undefined) {
  const { profile, setProfile } = useRecipient();
  const { rows, hidden, plan, legacy, limit, sites } = editorFrom(profile);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  /** True when saved. A list that is too long can only get shorter, one link at a time. */
  const save = async (
    next: LinkRow[],
    done: string,
    also: { show?: boolean; kept?: typeof hidden } = {},
  ) => {
    if (busy) return false;
    setBusy(true);
    setProblem('');
    const result = await saveLinks({
      legacy,
      plan,
      rows: next,
      show: also.show ?? profile.socialsPublic,
      kept: also.kept ?? hidden,
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      saved(done);
      return true;
    }
    setProblem(
      result.code === 'SOCIAL_LINKS_PRO_REQUIRED'
        ? PRO_LINKS
        : result.code === 'SOCIAL_LINK_UNAVAILABLE'
          ? 'OnlyFans and Fansly links can’t be added right now.'
          : (result.fields?.length ?? 0) > 0
            ? 'Check that link, then try again.'
            : 'We couldn’t save that. Please try again.',
    );
    return false;
  };
  /** What stops this address from being one of the page's links, or the site it is on. */
  const read = (url: string) => {
    const platform = detectPlatform(url);
    if (!platform)
      return {
        wrong:
          socialLinkProblem('website', url) === 'link_page'
            ? 'Link pages and short links aren’t supported. Add each site on its own.'
            : 'Paste the full link from the app or site.',
      };
    const site = SOCIAL_PLATFORMS[platform].label;
    if (!sites.includes(platform))
      return {
        wrong: legacy
          ? 'For a moment only Facebook, Instagram and X links can be saved.'
          : profile.adultLinks === false && isAdultPlatform(platform)
            ? 'OnlyFans and Fansly links can’t be added right now.'
            : platform === 'website'
              ? 'Your own website comes with Pro.'
              : `${site} links come with Pro.`,
      };
    return { platform, site };
  };
  const refuse = (words: string) => {
    setProblem(words);
    return false;
  };
  const indexOf = (row: Pick<LinkRow, 'url'>) =>
    rows.findIndex((other) => other.url === row.url);
  return {
    rows,
    limit,
    pro: plan === 'pro',
    /** More than the plan shows: they can only go, one by one. */
    over: rows.length > limit,
    busy,
    problem,
    clear: () => setProblem(''),
    show: profile.socialsPublic,
    setShow: (show: boolean) =>
      save(rows, show ? 'Your links show' : 'Your links are hidden', { show }),
    /** Adds the address someone typed. */
    add: async (typed: string) => {
      const url = wholeLink(typed);
      if (!url) return false;
      const is = read(url);
      if (is.wrong !== undefined) return refuse(is.wrong);
      const next = addRow(rows, is.platform, plan, url);
      const added = next.find((row) => !rows.includes(row));
      const wrong = added && rowProblems(next, plan)[added.id];
      return wrong ? refuse(wrong) : save(next, `${is.site} added`);
    },
    /** Puts another address in this one's place. */
    change: async (row: LinkRow, typed: string) => {
      const url = wholeLink(typed);
      const is = read(url);
      if (is.wrong !== undefined) return refuse(is.wrong);
      if (rows.some((other) => other.url === url && other.url !== row.url))
        return refuse('You’ve added this link already.');
      const next = setRowUrl(rows, indexOf(row), url).map((other, i) =>
        i === indexOf(row) ? { ...other, platform: is.platform } : other,
      );
      const wrong = rowProblems(next, plan)[next[indexOf(row)]?.id ?? ''];
      return wrong ? refuse(wrong) : save(next, `${is.site} saved`);
    },
    remove: (row: LinkRow) =>
      save(
        rows.filter((other) => other.url !== row.url),
        `${siteOf(row)} removed`,
      ),
    move: (row: LinkRow, by: number) =>
      save(
        moveRow(rows, indexOf(row), by),
        `${siteOf(row)} moved ${by < 0 ? 'up' : 'down'}`,
      ),
    feature: (row: LinkRow) =>
      save(
        toggleFeatured(rows, indexOf(row)),
        row.featured
          ? `${siteOf(row)} is no longer the big one`
          : `${siteOf(row)} is the big one`,
      ),
    /** Links a page that left Pro keeps, and may take away. */
    kept: hiddenStatus(profile.links ?? [], rows, hidden).map(({ link }) => ({
      link,
      name: linkHandle(link) ?? bareLink(link.url),
      remove: () =>
        save(rows, `${siteOf(link)} removed`, {
          kept: hidden.filter((other) => other !== link),
        }),
    })),
  };
}
