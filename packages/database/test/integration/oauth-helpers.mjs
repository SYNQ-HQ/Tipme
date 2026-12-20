/** An OAuth app's input as the dashboard sends it (public API step 8 tests). */
export const appInput = (extra = {}) => ({
  name: 'Example Books',
  logoUploadId: null,
  kind: 'server',
  website: 'https://books.example.com',
  privacyUrl: 'https://books.example.com/privacy',
  redirectUris: ['https://books.example.com/oauth/tipme'],
  returnUrls: ['https://books.example.com/thanks'],
  scopes: ['pages:read', 'tips:read'],
  webhookUrlTest: null,
  webhookUrlLive: null,
  description: '',
  ...extra,
});
