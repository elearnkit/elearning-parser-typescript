import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from '../examples/server.mjs';
import { course, zip } from './package.mjs';

test('file selection parses locally before the user chooses to upload', async t => {
  const server = previewServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const uploads = [];
  await page.addInitScript(() => {
    window.uploadCourse = async file => {
      const response = await fetch('/upload', { method: 'POST', body: file });
      if (!response.ok) throw new Error('Upload failed');
    };
  });
  // Intercept the test upload. No course bytes go to an external endpoint.
  await page.route('**/upload', async route => {
    uploads.push(route.request().postDataBuffer());
    await route.fulfill({ status: 204 });
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  const requests = [];
  page.on('request', request => requests.push(request.method()));
  const input = page.getByLabel('Course ZIP');
  const button = page.getByRole('button', { name: 'Upload course' });
  const valid = { name: 'course.zip', mimeType: 'application/zip', buffer: await zip(course) };
  assert.equal(await button.isDisabled(), true);
  await input.setInputFiles(valid);
  await page.getByText('Preview ready.').waitFor();
  const preview = JSON.parse(await page.locator('#result').textContent());
  assert.equal(preview.moduleType, 'SCORM_12');
  assert.equal(preview.title, 'Plumes & pétales');
  assert.equal(preview.description, 'Identify a sparrow');
  assert.equal(preview.launchUrl, 'birds.html?x=1&y=2');
  assert.equal(await button.isEnabled(), true);
  assert.deepEqual(requests, []);
  assert.deepEqual(uploads, []);

  await input.setInputFiles({ ...valid, name: 'broken.zip', buffer: Buffer.from('invalid') });
  await page.getByText('Cannot upload', { exact: false }).waitFor();
  assert.equal(await button.isDisabled(), true);
  assert.equal(JSON.parse(await page.locator('#result').textContent()).error, 'PARSE');
  assert.deepEqual(requests, []);
  assert.deepEqual(uploads, []);

  await input.setInputFiles(valid);
  await page.getByText('Preview ready.').waitFor();
  assert.deepEqual(requests, []);
  await button.click();
  await page.getByText('Upload complete.').waitFor();
  assert.deepEqual(requests, ['POST']);
  assert.deepEqual(uploads, [valid.buffer]);
});
