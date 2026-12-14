import { verify } from './portable.mjs';

export default {
  async fetch(request) {
    await verify(new Uint8Array(await request.arrayBuffer()));
    return new Response('ok');
  },
};
