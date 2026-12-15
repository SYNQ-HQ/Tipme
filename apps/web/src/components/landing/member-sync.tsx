'use client';
import { useEffect, useLayoutEffect } from 'react';
import { MEMBER_CLASS } from '@/lib/landing/member';
import { apiFetch } from '@/lib/session-client';
import { readSignedInHint, SIGNED_IN_HINT_CHANGED } from '@/lib/signed-in-hint';

/**
 * Keeps html.tm-member (set before first paint from the signed-in hint) in step with the hint,
 * as the site header's NavAccount does. A layout effect, so a client navigation to Home (where
 * the head script does not run) has the class before its first paint too. A visitor's page makes
 * no request. With a hint, the profile is read once per visit: an ended session answers 401,
 * session-client clears the hint, and Home turns back to the visitor's page. A sign-in or
 * sign-out in another tab follows too.
 */
export function MemberSync() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => root.classList.toggle(MEMBER_CLASS, readSignedInHint());
    apply();
    window.addEventListener(SIGNED_IN_HINT_CHANGED, apply);
    window.addEventListener('storage', apply);
    return () => {
      window.removeEventListener(SIGNED_IN_HINT_CHANGED, apply);
      window.removeEventListener('storage', apply);
      root.classList.remove(MEMBER_CLASS);
    };
  }, []);
  useEffect(() => {
    if (readSignedInHint()) void apiFetch('/v1/me/profile');
  }, []);
  return null;
}
