import { DurableObject } from 'cloudflare:workers';
import { tick } from './check.mjs';

/** One object holds what the last minute saw. KV can lag by a minute, which would repeat alerts. */
export class UptimeState extends DurableObject {
  async run() {
    const state = await tick({
      state: await this.ctx.storage.get('state'),
      now: Date.now(),
      env: this.env,
      fetchImpl: (url, init) => fetch(url, init),
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    await this.ctx.storage.put('state', state);
  }
}

export default {
  async scheduled(_event, env) {
    await env.UPTIME_STATE.get(env.UPTIME_STATE.idFromName('tipme')).run();
  },
};
