import { readDirectory } from '../dist/directory.js';

// Only decoded metadata and presence markers cross the runtime boundary.
export async function directoryFiles(root) {
  const entries = await readDirectory(root);
  if (!entries) throw new Error('Invalid package directory');
  return [...entries];
}
