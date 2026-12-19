/**
 * /embed/<handle> while the developer API is closed (public API step 7): a plain 404 with no site
 * chrome, no request and nothing stored.
 */
export default function EmbedNotFound() {
  return (
    <main
      id="main"
      style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}
    >
      <h1 style={{ fontSize: 20, margin: 0 }}>Not found.</h1>
    </main>
  );
}
