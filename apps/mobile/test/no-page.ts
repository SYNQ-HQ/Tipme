import { json, refused, type stubServer } from './growing-server';

/** The login has no page of its own: it runs a business, or works at one. */
export function noPage(server: ReturnType<typeof stubServer>): void {
  server.answers['GET /v1/me/profile'] = () =>
    refused('PROFILE_NOT_FOUND', 404);
  server.answers['GET /v1/me/account'] = () =>
    json({
      data: {
        userId: '01a2afd1-0000-7000-8000-000000000002',
        email: 'chika@example.com',
        emailVerified: true,
        hasProfile: false,
        handle: null,
      },
    });
}
