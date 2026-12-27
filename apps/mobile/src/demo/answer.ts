/** Placeholder until the demo's answers are recorded. */
export async function demoAnswer(
  _path: string,
  _init?: RequestInit,
): Promise<Response> {
  return new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), {
    status: 404,
  });
}
