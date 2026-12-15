import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from '../examples/server.mjs';

export async function startBrowser() {
  const browser = await chromium.launch();
  const server = previewServer().listen(0, '127.0.0.1');
  const close = async () => {
    server.close();
    await browser.close();
  };
  try {
    await once(server, 'listening');
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(async () => {
      window.parser = await import('/browser.js');
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      errors.push('Unexpected network request after loading preview');
      return route.abort();
    });
    return {
      async parse(path, entries, full) {
        if (entries) {
          return page.evaluate(({ files, path, full }) => full
            ? window.parser.parsePackageJson(new Map(files), path)
            : window.parser.parsePackage(new Map(files)), { files: entries, path, full });
        }
        await page.getByLabel('Course ZIP').setInputFiles(path);
        const output = page.locator('#result');
        await output.waitFor({ state: 'visible' });
        const result = full
          ? await page.getByLabel('Course ZIP').evaluate(input => window.parser.parseZipJson(input.files[0]))
          : JSON.parse(await output.textContent());
        if (errors.length) throw new Error(errors.join('\n'));
        return result;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
