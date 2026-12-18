/**
 * The handle typed on the landing page, shown during the email and code steps (audit #23): the
 * poster sign-up's link line (HandleLink), word for word, in today's style.
 */
export function HandleHint({ host, handle }: { host: string; handle: string }) {
  return (
    <p className="auth-handle-link">
      {host}/@<b>{handle}</b>
    </p>
  );
}
