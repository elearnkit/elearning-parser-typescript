import { parsePackage, parseZip } from '@elearnkit/elearning-parser';

export default {
  async fetch(request) {
    const result = new URL(request.url).pathname === '/files'
      ? parsePackage(new Map(await request.json()))
      : await parseZip(await request.arrayBuffer());
    return Response.json(result);
  },
};
