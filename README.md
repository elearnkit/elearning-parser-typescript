# eLearning Parser for TypeScript

Inspect SCORM 1.2, SCORM 2004, AICC, cmi5 and Tin Can packages. Read a course
ZIP, preview its launch metadata and review validation findings before import.
The parser never uploads a package or runs its course content.

## Installation and examples

Both registries expose the same ESM entry points and TypeScript types.

```sh
# npm
npm install @elearnkit/elearning-parser@0.5.2
```

```sh
# Deno with JSR
deno add jsr:@elearnkit/elearning-parser@0.5.2
```

With either installation, parse a ZIP obtained by your application.

```ts
import { parseZip } from '@elearnkit/elearning-parser';

export async function preview(file: File) {
  const result = await parseZip(file);
  if ('error' in result) return { failure: result.error, issues: result.diagnostics };
  return { title: result.title, launch: result.launchUrl, issues: result.diagnostics };
}
```

The npm package targets Node.js 22+. The portable API is tested on Node.js 24,
Deno 2.9.8, Bun 1.4.5, Chromium and local Cloudflare workerd without
`nodejs_compat`. Only Node.js needs the `/node` entry point for filesystem
access. Browser applications can bundle the portable entry points.

To try a checkout before publication, run `npm ci && npm run build` on Node.js
24, then inspect a folder or archive with the [CLI example](https://github.com/elearnkit/elearning-parser-typescript/blob/main/examples/inspect.ts).

```sh
node examples/inspect.ts ./course.zip
```

## Choose an input

The same core parses metadata and produces validation diagnostics for every
input. Import a subpath to control which dependencies enter your application.

| Subpath | Function | Input |
| --- | --- | --- |
| `/core` | `parsePackage` | Map of package-relative paths to decoded text, with no archive or I/O dependency |
| `/zip` | `parseZip` | Local File, Blob, Uint8Array or ArrayBuffer |
| `/remote` | `parseRemote` | Caller-provided listing and read functions for an unpacked course |
| `/remote` | `parseRemoteZip` | A ZIP response obtained by the caller |
| `/node` | `parsePath` | Node.js directory or ZIP path |

The root exports the portable functions. Only the Node.js adapter imports
filesystem APIs. In a browser, pass the selected File directly to `parseZip`.
No storage configuration or network connection is needed after the page loads.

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

## Complete JSON from source

The JSON functions return the full record defined by the
[shared specification](https://github.com/elearnkit/elearning-parser-spec),
including nested metadata and validation results.

```ts
import { parseZipJson } from '@elearnkit/elearning-parser';

const file = document.querySelector<HTMLInputElement>('#course')?.files?.[0];
if (file) {
  const json = await parseZipJson(file);
  console.log(JSON.parse(json).validation);
}
```

Use `parsePackageJson` for decoded entries, `parseRemoteJson` or
`parseRemoteZipJson` for storage and responses, and `parsePathJson` from
`@elearnkit/elearning-parser/node` for local paths. Keep the returned string
for byte comparisons. Parsing and reserializing it can change decimal precision
and object order. The existing summary APIs still expose title and launch URL.
Directory errors can include the absolute package path in a validation message.

For SCORM 2004 fourth edition, the full manifest adds nullable authored
attributes and effective values. Use `effectiveWriteSharedData` on each map,
`effectiveConditionCombination` on each condition group and
`authoredAttemptAbsoluteDurationLimit` on limit conditions. A null authored
value means omission. Missing keys indicate unavailable evidence. The original
fields retain legacy defaults and numeric seconds. Strict draft 8 consumers
can use the parser specification's `runner/draft8.py` filter.

Draft 10 adds nullable authored strings for the original threshold text,
decimal controls and objective map targets. The nullable boolean
`authoredCompletedByMeasure` distinguishes false from omission. Use
`authoredTargetObjectiveID` for exact identity. Only IMS maps supply
satisfaction and normalized measure. Use only ADL maps for completion, progress
and scores. On IMS maps, ignore the legacy `readCompletionStatus` (default
`true`) and `writeCompletionStatus` (default `false`) fields. Keep local and
referenced groups separate, including empty objects. See the parser
specification's `specification/contract.md` for the
field map and `runner/draft9.py` for the previous wire shape.

## Portable API

For a decoded package, include UTF-8 text and the relative paths of marker
files in a map. The core reads the map synchronously. ZIP and storage APIs
return promises. All return the same `ParseResult` type.

```ts
import { parsePackage, type ParseResult } from '@elearnkit/elearning-parser/core';

const result: ParseResult = parsePackage(new Map([
  ['imsmanifest.xml', manifestText],
  ['metadata/course.xml', metadataText],
]));
if ('error' in result) {
  // DETECTION means no supported format was identified. PARSE means reading failed.
  console.log(result.error, result.errors);
} else if (result.moduleType === 'SCORM_12') {
  console.log(result.details.masteryScores, result.details.prerequisites);
}
```

Successful results include a title, identifier, launch URL, manifest path,
edition and format-specific details. Use `moduleType` to narrow the result.

| Module type | Selected details |
| --- | --- |
| `SCORM_12` | Mastery scores and prerequisites |
| `SCORM_2004` | Completion thresholds and sequencing level |
| `AICC` | Unit IDs and prerequisite expressions |
| `CMI5` | Move-on rules, mastery scores and context templates |
| `XAPI` | Activity IDs, localized names and activity type |

In Deno, Bun or a Worker, pass a locally obtained buffer to `parseZip`. This
Worker example accepts a ZIP request body and returns the parser result.

```ts
import { parseZip } from '@elearnkit/elearning-parser/zip';

export default {
  async fetch(request: Request): Promise<Response> {
    const result = await parseZip(await request.arrayBuffer());
    return Response.json(result, { status: 'error' in result ? 422 : 200 });
  },
};
```

## Browser API

For a browser without a bundler, copy `dist/browser.js` from the npm package
into the same directory as this HTML file and serve both from your site.
With a bundler, import `parseZip` from `@elearnkit/elearning-parser` instead.

```html
<label>Course ZIP <input id="course" type="file" accept=".zip"></label>
<pre id="preview"></pre>
<script type="module">
  import { parseZip } from './browser.js';

  const input = document.querySelector('#course');
  const preview = document.querySelector('#preview');
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const result = await parseZip(file);
    if (input.files?.[0] !== file) return;
    preview.textContent = 'error' in result
      ? [result.error, ...result.errors].join(' ')
      : JSON.stringify(result, null, 2);
  });
</script>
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

## Remote storage

Your application controls credentials, network access and retries. For a hosted
ZIP, pass a successful response to `parseRemoteZip`. It buffers the response as
a Blob. For unpacked courses, list paths relative to one course root using
forward slashes. The adapter reads XML and AICC files and skips media bodies.

```ts
import { parseRemote, parseRemoteZip } from '@elearnkit/elearning-parser/remote';

const archived = await parseRemoteZip(await fetch(courseUrl));
const unpacked = await parseRemote({
  list: () => storage.listCoursePaths(courseId),
  read: path => storage.readCourseFile(courseId, path),
});
```

Here `storage` is your application's client. Listings can be synchronous or
asynchronous iterables. Reads can return text, bytes, an ArrayBuffer or a Blob.
Listing and read failures reject the promise, as do unsuccessful HTTP responses.

Alternatively, pass a `FileAccess` object to `parseRemote` or `parseRemoteJson`.
Supply `root`, recursive `listFiles(directory)`, `fileExists(path)` and `open(path)`.
Each open can return a fresh `ReadableStream<Uint8Array>`. The parser lists relative
names and reads selected metadata with a 16 MiB budget. Use `fullPath` for storage
keys and `fileExistsBatch` for grouped lookups. See the [recording example](scripts/storage-adapter.mjs).

## Reading a report

Every result includes `diagnostics`. Each entry contains a stable `code`, an
`ERROR` or `WARNING` severity, and the package-relative source filename in
`location`. The existing `errors` and `warnings` arrays keep repeated codes.
Check for a fatal `error` even when the diagnostic list is empty.

```ts
const result = await parseZip(file);
for (const { severity, location, code } of result.diagnostics) {
  console.log(severity, location, code);
}
if (!('error' in result) && result.moduleType === 'SCORM_2004') {
  console.log(result.details.primaryObjectives, result.details.hiddenNavigation);
}
```

SCORM 1.2 exposes declared item time limit actions. SCORM 2004 includes
primary objective IDs, rollup actions in declaration order and hidden navigation
controls. AICC uses the first ROOT member in the course structure to resolve the
launch file and descriptor, preserving the AU file's unit order. Multiple Tin Can
launches and eLearnKit text extensions describe the first activity only.
See the [shared contract](https://github.com/elearnkit/elearning-parser-spec/blob/ae75010a365763229aa5057aa0e670d1ee75cb2a/specification/contract.md).

## Scope

The implementation targets the [shared parser specification](https://github.com/elearnkit/elearning-parser-spec)
and supports summary and complete JSON responses. It expects UTF-8 manifests at
package root and can resolve package-relative SCORM course LOM XML. ZIP
inspection limits XML and AICC metadata to 16 MiB total. A directly referenced
resource with an href can launch even when marked as an asset or untyped.
For SCORM 2004, `CAM 1.3` identifies second edition. Without a schema version,
the manifest must declare the ADL `adlcp_v1p2` namespace to identify second
edition. `adlcp_v1p3` alone cannot distinguish third from fourth edition,
so the parser reports `DETECTION` in that case. The current SCORM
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

With Deno 2.9.8 and Bun 1.4.5 on the path, run `npm run test:runtimes` after
building. This compares a SCORM course across the core, ZIP and remote adapters
in Node.js, Deno, Bun and local Cloudflare workerd without `nodejs_compat`.
Run `npm run test:package` with Node.js and Deno. This installs the npm
tarball outside the checkout, links a separate Deno consumer to the JSR
source payload and type-checks and runs both against a sample package.
The Deno consumer uses the locked runtime dependencies installed via npm.
Run `deno publish --dry-run --no-lock` from a clean checkout to verify JSR's
file selection. These checks do not publish packages or exercise registry
authentication.

To run the same shared cases as CI, use Python 3.11 or later and the
[workflow's pinned specification](https://github.com/elearnkit/elearning-parser-typescript/blob/main/.github/workflows/ci.yml).

```sh
git clone https://github.com/elearnkit/elearning-parser-spec.git ../elearning-parser-spec
spec_sha=$(sed -n 's|.*uses: elearnkit/elearning-parser-spec@\([a-f0-9]*\).*|\1|p' .github/workflows/ci.yml)
git -C ../elearning-parser-spec checkout --detach "$spec_sha"
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r ../elearning-parser-spec/requirements.txt
PARSER_ALL_RUNTIMES=1 ./scripts/check-parser-spec.sh ../elearning-parser-spec
```

The shared runner compares every directory and ZIP with its expected result
in Node.js, Deno, Bun, Chromium and local workerd. Portable runtimes receive
decoded directory entries. Chromium receives ZIPs through the preview file
input with subsequent network requests blocked and checked. Omit
`PARSER_ALL_RUNTIMES` for Node.js alone.

See the [release guide](https://github.com/elearnkit/elearning-parser-typescript/blob/main/RELEASING.md) for versioning, changelog generation and
the manually approved npm and JSR publishing workflow.

## License

[Apache License 2.0](LICENSE)

## Independent parser operations

For a decoded map, use `detectModuleType(files)`, `parseOnlyJson(files)` or
`validatePackageJson(files)`. The last two return standalone JSON strings and
preserve the full error response on failure. Pass `ParserOptions` to
`parsePackageJson(files, '', options)` or `parseRemoteJson(storage, options)`.
`maxManifestSize` limits XML manifest bytes. Set `calculateModuleSize: true` to
use a SCORM provider's optional `totalSize()`. Unknown size remains -1.

## Custom detectors, parsers and caching

Create a `ParserRegistry` per application configuration. Higher priorities run
first. The default SCORM detector has priority 100. A detector returns a type
name or declines with `undefined`. Both callbacks can be asynchronous.

```ts
import { CachedFileAccess, ParserRegistry } from '@elearnkit/elearning-parser';

const registry = new ParserRegistry();
const token = registry.registerDetector('Vendor', 110, async files =>
  await files.fileExists('vendor.json') ? 'VENDOR' : undefined);
registry.registerParser('VENDOR', (files, options) => parseVendorJson(files, options));
const cached = new CachedFileAccess(provider);
const json = await registry.parseJson(cached);
registry.unregisterDetector(token);
registry.unregisterParser('VENDOR');
```

Here `provider` implements `FileAccess` and the application supplies
`parseVendorJson`. The optional cache holds up to 128 entries and 16 MiB of
body data by default. Read `cached.statistics` for hits, misses, entries and
bytes. Call `await cached.clearCaches()` when the package changes.
