# eLearning Parser for TypeScript

Inspect SCORM 1.2, SCORM 2004, AICC, cmi5 and Tin Can packages in a browser or
Node.js. Read a local course ZIP, preview its launch metadata and decide whether
to upload it. The parser never uploads a package or runs its course content.

This is a development build. The package has not been published to npm.

## Try the browser preview

Use Node.js 24 and run the following commands from a checkout.

```sh
npm ci
npm run example
```

Visit [the local example](http://127.0.0.1:4173), choose a course ZIP and inspect
the metadata and validation results. No backend is required. The example only
displays an upload button if the host supplies an asynchronous
`window.uploadCourse(file)` function before loading the example script.
The button stays disabled until parsing succeeds with no validation errors.
A separate click invokes the host function with the original File.

## Browser API

Use the package root in a bundler, or import the standalone ESM build from
`./dist/browser.js` when serving your own page. The following example assumes
a file input named `course` and a preview element named `preview`.

```ts
import { parseZip } from '@elearnkit/elearning-parser';

const input = document.querySelector<HTMLInputElement>('#course')!;
const preview = document.querySelector('#preview')!;
input.addEventListener('change', async () => {
  const file = input.files?.[0];
  if (!file) return;
  const result = await parseZip(file);
  if (input.files?.[0] !== file) return;
  preview.textContent = 'error' in result
    ? [result.error, ...result.errors].join(' ')
    : JSON.stringify(result, null, 2);
});
```

`parseZip` accepts a File, Blob, Uint8Array or ArrayBuffer. For decoded manifests,
use the synchronous `parsePackage(files)` with a map from relative file paths
to their text content. Include names for any xAPI marker files.

## Node.js API

```ts
import { parsePath } from '@elearnkit/elearning-parser/node';

const result = await parsePath('./course.zip'); // Also accepts a directory.
if ('error' in result) {
  console.log(result.error, result.errors);
} else {
  console.log(result.moduleType, result.title, result.launchUrl);
  console.log(result.errors, result.warnings);
  if (result.moduleType === 'SCORM_2004') {
    console.log(result.details.sequencingLevel);
  }
}
```

Missing files and other filesystem errors reject the promise. Detection and
parsing failures return a typed result with `error` set to DETECTION or PARSE.
Usable metadata can still have validation errors. Check the errors array before
allowing an upload. Browser inspection is a convenience for users. Perform
independent validation on the server before accepting content.

## Scope

The implementation targets the [shared parser specification](https://github.com/elearnkit/elearning-parser-spec)
and reports the supported metadata projection. It expects UTF-8 manifests at
package root and can resolve package-relative SCORM course LOM XML. ZIP
inspection limits XML and AICC metadata to 16 MiB total. The current SCORM
sequencing classification covers the tested controls. Full standards validation,
course playback and sequencing execution are outside the library's scope.

## Development and verification

```sh
npm ci
npm test
npx playwright install --only-shell chromium
npm run test:browser
```

The Chromium test selects valid and invalid files through the actual input,
checks that selecting them triggers no network requests and verifies that the
first upload happens only after a separate click. The test intercepts that
request locally.

To run the same shared cases as CI, use Python 3.11 or later and the
[workflow's pinned specification](.github/workflows/ci.yml).

```sh
git clone https://github.com/elearnkit/elearning-parser-spec.git ../elearning-parser-spec
spec_sha=$(sed -n 's|.*uses: elearnkit/elearning-parser-spec@\([a-f0-9]*\).*|\1|p' .github/workflows/ci.yml)
git -C ../elearning-parser-spec checkout --detach "$spec_sha"
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r ../elearning-parser-spec/requirements.txt
./scripts/check-parser-spec.sh ../elearning-parser-spec
```

## License

[Apache License 2.0](LICENSE)
