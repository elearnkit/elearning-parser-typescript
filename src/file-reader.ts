import { Reader } from '@zip.js/zip.js';
import type { FileHandle } from 'node:fs/promises';

/** Read only the ranges requested by zip.js, including on short filesystem reads. */
export class FileReader extends Reader<FileHandle> {
  constructor(private readonly file: FileHandle, size: number) {
    super(file);
    this.size = size;
  }

  override async readUint8Array(index: number, length: number): Promise<Uint8Array> {
    const bytes = new Uint8Array(Math.max(0, Math.min(length, this.size - index)));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await this.file.read(bytes, offset, bytes.length - offset, index + offset);
      if (!bytesRead) throw new Error('Unexpected end of ZIP file');
      offset += bytesRead;
    }
    return bytes;
  }
}
