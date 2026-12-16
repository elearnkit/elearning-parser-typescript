import assert from 'node:assert/strict';
import test from 'node:test';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { readArchive } from '../dist/archive.js';
import { FileReader } from '../dist/file-reader.js';
import { manifest } from './package.mjs';

function source(bytes, limit = Infinity) {
  return {
    total: 0,
    async read(target, offset, length, position) {
      const part = bytes.subarray(position, position + Math.min(limit, length));
      target.set(part, offset);
      this.total += part.length;
      return { bytesRead: part.length };
    },
  };
}

test('positional reads resume after short reads and truncate at EOF', async () => {
  const bytes = Uint8Array.of(1, 2, 3, 4, 5);
  const reader = new FileReader(source(bytes, 1), bytes.length);
  assert.deepEqual(await reader.readUint8Array(2, 10), bytes.slice(2));
  assert.deepEqual(await reader.readUint8Array(0, 2), bytes.slice(0, 2));
  assert.deepEqual(await reader.readUint8Array(5, 1), new Uint8Array());
  const truncated = new FileReader(source(bytes), 8);
  await assert.rejects(truncated.readUint8Array(4, 4), /Unexpected end/);
});

test('ZIP metadata access skips the large stored asset', async () => {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await writer.add('course/movie.bin', new TextReader('x'.repeat(2 ** 20)), { level: 0 });
  await writer.add('course/imsmanifest.xml', new TextReader(manifest));
  const bytes = await writer.close();
  const file = source(bytes);
  const archive = await readArchive(new FileReader(file, bytes.length));
  assert.equal(archive.base, 'course');
  assert.equal(archive.files.get('imsmanifest.xml'), manifest);
  assert.ok(file.total < bytes.length / 4);
});
