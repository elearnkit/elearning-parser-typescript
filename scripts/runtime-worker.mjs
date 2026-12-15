import { parsePackage, parseZip, parsePackageJson, parseZipJson } from '@elearnkit/elearning-parser';

export default {
  async fetch(request) {
    const full = request.headers.get('X-Full') === 'true';
    if (new URL(request.url).pathname === '/files') {
      const { entries, path } = await request.json();
      const files = new Map(entries);
      return full ? new Response(parsePackageJson(files, path)) : Response.json(parsePackage(files));
    }
    const bytes = await request.arrayBuffer();
    return full ? new Response(await parseZipJson(bytes)) : Response.json(await parseZip(bytes));
  },
};
