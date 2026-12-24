'use client';
import { useEffect, useState, type FormEvent } from 'react';
import type {
  BusinessDetail,
  InvitationRequest,
  InviteeCard,
  ManagerRole,
} from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import { invite, searchInvitees } from '@/lib/business/members-api';
import {
  forgetPendingInvite,
  keepPendingInvite,
  readPendingInvite,
} from '@/lib/business/pending-invite';

export type InviteAs = 'staff' | ManagerRole;
export type InviteChannel = 'email' | 'link' | 'user';
const ERROR_WORDS: Record<string, string> = {
  INVITATIONS_BLOCKED:
    'This person isn’t taking invitations from your business.',
  INVITEE_UNAVAILABLE: 'No TipMe page can be invited with that username.',
  ALREADY_A_MEMBER: 'They’re already on this team.',
  BUSINESS_NOT_VERIFIED:
    'Your business is paused, so it can’t invite anyone right now.',
  RATE_LIMITED:
    'That’s a lot of invitations at once. Wait a minute, then try again.',
};

/**
 * Inviting someone to a business: every choice, check and request, shared by today's People section
 * and the redesigned Business (moved out of people.tsx unchanged). A business never creates an
 * account: whoever accepts uses their own.
 */
export function useInvite(business: BusinessDetail, onInvited: () => void) {
  const owner = business.you.role === 'owner';
  const open = business.locations.filter((location) => !location.closed);
  const [as, setAs] = useState<InviteAs>('staff');
  // Who is signed in, as the shell knows them: a login with a page is known by its handle.
  const { account } = useAccount();
  const person = account?.handle ?? account?.userId;
  // An invitation typed when Free was full (this tab only), offered again once there is room.
  const kept =
    person &&
    business.usage &&
    business.usage.staff.used < business.usage.staff.limit
      ? readPendingInvite(person, business.id)
      : null;
  const [pickedLocation, setLocationId] = useState<string | null>(null);
  const locationId =
    pickedLocation ??
    business.you.locationId ??
    open.find((location) => location.id === kept?.locationId)?.id ??
    open[0]?.id ??
    '';
  const [channel, setChannel] = useState<InviteChannel>('email');
  const [typedEmail, setEmail] = useState<string | null>(null);
  const email = typedEmail ?? kept?.email ?? '';
  /** The plan refused one more person: the moment takes the form's place until the plan changes. */
  const [limit, setLimit] = useState<{
    plan?: string;
    keptEmail?: string;
  } | null>(null);
  const [query, setQuery] = useState('');
  // Kept with the query it answers, so a stale answer never shows under a newer query.
  const [answer, setAnswer] = useState<{
    q: string;
    cards: InviteeCard[];
  } | null>(null);
  const searched = query.trim().replace(/^@/, '');
  const found =
    answer && answer.q === searched && searched.length >= 2
      ? answer.cards
      : null;
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    field?: 'email' | 'user';
    words: string;
  } | null>(null);
  /** Whom the last invitation went to: an address, or "@handle". */
  const [sent, setSent] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  // A short pause after typing, so a search doesn't run on every key.
  useEffect(() => {
    if (channel !== 'user') return;
    if (searched.length < 2) return;
    const timer = setTimeout(() => {
      void searchInvitees(business.id, searched).then((result) =>
        setAnswer({ q: searched, cards: result.ok ? result.data : [] }),
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [business.id, channel, searched]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSent(null);
    const target =
      channel === 'email'
        ? { kind: 'email' as const, email: email.trim() }
        : channel === 'user'
          ? { kind: 'user' as const, handle: chosen ?? '' }
          : { kind: 'link' as const };
    if (
      target.kind === 'email' &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target.email)
    ) {
      setError({ field: 'email', words: 'Enter an email address.' });
      return;
    }
    if (target.kind === 'user' && !chosen) {
      setError({ field: 'user', words: 'Choose who to invite from the list.' });
      return;
    }
    const request: InvitationRequest =
      as === 'staff'
        ? { kind: 'staff', locationId, target }
        : as === 'owner'
          ? { kind: 'manager', role: 'owner', target }
          : { kind: 'manager', role: 'location_manager', locationId, target };
    setBusy(true);
    const result = await invite(business.id, request);
    setBusy(false);
    if (!result.ok && result.code === 'BUSINESS_STAFF_LIMIT') {
      const typed = target.kind === 'email' ? target.email : null;
      setLimit(
        typed &&
          person &&
          keepPendingInvite(person, business.id, { email: typed, locationId })
          ? { plan: business.usage?.plan, keptEmail: typed }
          : { plan: business.usage?.plan },
      );
      return;
    }
    if (!result.ok) {
      setError({
        ...(target.kind === 'email' && result.code === 'VALIDATION_FAILED'
          ? { field: 'email' as const }
          : target.kind === 'user'
            ? { field: 'user' as const }
            : {}),
        words:
          ERROR_WORDS[result.code] ??
          (result.code === 'VALIDATION_FAILED' && target.kind === 'email'
            ? 'Enter an email address.'
            : 'We couldn’t send that. Please try again.'),
      });
      return;
    }
    onInvited();
    if (person && target.kind === 'email' && target.email === kept?.email)
      forgetPendingInvite(person, business.id);
    if (result.data.link) setLink(result.data.link);
    else {
      setSent(target.kind === 'email' ? target.email : `@${target.handle}`);
      setEmail('');
      setQuery('');
      setChosen(null);
      setAnswer(null);
    }
  };

  return {
    owner,
    open,
    as,
    setAs,
    kept,
    locationId,
    setLocationId,
    channel,
    setChannel: (next: InviteChannel) => {
      setChannel(next);
      setError(null);
      setSent(null);
    },
    email,
    setEmail,
    limit,
    clearLimit: () => setLimit(null),
    query,
    setQuery: (next: string) => {
      setQuery(next);
      setChosen(null);
    },
    found,
    chosen,
    setChosen,
    busy,
    error,
    sent,
    clearSent: () => setSent(null),
    link,
    clearLink: () => setLink(null),
    submit,
  };
}
