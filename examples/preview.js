import { parseZip } from './browser.js';

const input = document.querySelector('#course');
const status = document.querySelector('[role=status]');
const output = document.querySelector('#result');
const button = document.querySelector('button');

// A host can supply this callback before loading the page. The demo has no upload service.
const upload = window.uploadCourse;
button.hidden = typeof upload !== 'function';
let selection = 0;
let approvedFile;

input.addEventListener('change', async () => {
  const token = ++selection;
  approvedFile = undefined;
  button.disabled = true;
  output.textContent = '';
  output.hidden = true;
  const file = input.files[0];
  if (!file) {
    status.textContent = 'Waiting for a file.';
    return;
  }
  status.textContent = 'Inspecting locally…';
  try {
    const result = await parseZip(file);
    if (selection !== token) return;
    output.textContent = JSON.stringify(result, null, 2);
    output.hidden = false;
    if ('error' in result || result.errors.length) {
      status.textContent = 'Cannot upload this package. Check the diagnostics.';
      return;
    }
    status.textContent = 'Preview ready.';
    approvedFile = file;
    button.disabled = false;
  } catch {
    if (selection === token) status.textContent = 'Unable to read the selected file.';
  }
});

button.addEventListener('click', async () => {
  if (!approvedFile || approvedFile !== input.files[0] || typeof upload !== 'function') return;
  button.disabled = true;
  input.disabled = true;
  try {
    await upload(approvedFile);
    status.textContent = 'Upload complete.';
    approvedFile = undefined;
  } catch {
    status.textContent = 'Upload failed. Try again.';
    button.disabled = false;
  } finally {
    input.disabled = false;
  }
});
