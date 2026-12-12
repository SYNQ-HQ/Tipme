const HOME = '/dashboard/giving';

/**
 * Where the pretend account set-up page goes back to. Only a path under the Giving dashboard
 * counts: anything else (another site, another page, a path that climbs out, control characters)
 * is replaced by the Giving dashboard itself.
 */
export function onboardingReturnPath(value: string | null | undefined): string {
  if (typeof value !== 'string') return HOME;
  const underGiving =
    value === HOME || /^\/dashboard\/giving(?:[/?#])/.test(value);
  if (
    !underGiving ||
    /[\\\u0000-\u001f\u007f]/.test(value) ||
    value.split(/[?#]/)[0]!.split('/').includes('..')
  )
    return HOME;
  return value;
}
