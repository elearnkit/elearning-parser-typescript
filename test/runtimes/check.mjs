import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { course } from '../package.mjs';
import { verify } from './portable.mjs';

const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
for (const [name, text] of course) await writer.add(name, new TextReader(text));
await verify(await writer.close());
console.log('Core, ZIP, remote storage and Response checks passed.');
