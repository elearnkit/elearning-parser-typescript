import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const pages = new Map([
  ['/', ['text/html', './index.html']],
  ['/preview.js', ['text/javascript', './preview.js']],
  ['/browser.js', ['text/javascript', '../dist/browser.js']],
]);

export function previewServer() {
  return createServer(async (req, res) => {
    const page = pages.get(req.url);
    if (req.method !== 'GET' || !page) return res.writeHead(404).end();
    const [type, file] = page;
    try {
      const body = await readFile(new URL(file, import.meta.url));
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
  previewServer().listen(4173, '127.0.0.1', () => console.log('Open http://127.0.0.1:4173'));
}
