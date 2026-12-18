import type { WebhookEndpointView } from '@tipme/contracts';

// Board D3's endpoint form data: add, and the same form to edit (PATCH since step 5).

export type EndpointForm = {
  url: string;
  description: string;
  every: boolean;
  events: string[];
};

export const blankEndpoint = (): EndpointForm => ({
  url: '',
  description: '',
  every: true,
  // Choosing starts with the two checkout events ticked (board D3.4).
  events: ['checkout.paid', 'checkout.expired'],
});

export const endpointFormOf = (e: WebhookEndpointView): EndpointForm => {
  const every = e.events.length === 1 && e.events[0] === '*';
  return {
    url: e.url,
    description: e.description ?? '',
    every,
    events: every ? ['checkout.paid', 'checkout.expired'] : e.events,
  };
};

/**
 * What an add or an edit sends. An add leaves a blank description out; an edit always sends it,
 * because the server keeps the old one when it is left out and stores '' as none (fix round 1, M5).
 */
export function endpointBody(form: EndpointForm, { edit = false } = {}) {
  const description = form.description.trim();
  return {
    url: form.url.trim(),
    events: form.every ? ['*'] : form.events,
    ...(description || edit ? { description } : {}),
  };
}
