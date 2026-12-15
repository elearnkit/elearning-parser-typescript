# Releasing the TypeScript parser

The npm and JSR package is `@elearnkit/elearning-parser`. Pull requests and
pushes run tests and dry runs only. The [publish workflow](.github/workflows/publish.yml)
requires an explicit dispatch on a tag. It creates no tags or GitHub releases.

## Verify a release candidate without publishing

Use a clean, full checkout of the reviewed commit with Node.js 24, Deno 2.9.8,
Bun 1.4.5 and Python 3.11+. Run the [development and conformance checks](README.md#development-and-verification)
including the five-runtime matrix. Then verify the manifests and the artifacts.

```sh
node scripts/prepare-release.mjs --verify v0.4.0
npm run test:package
npm publish --dry-run --access public --ignore-scripts
deno publish --dry-run --no-lock
git status --short
```

The tag argument here is a string to compare against the package version.
This check needs no tag. The package test builds the npm tarball and exercises
it through a separate install. It also stages the JSR file set, links an
isolated Deno project to that directory and tests portable subpaths. Review
the dry-run file lists and check the working tree is still clean.

## Owner setup before publication

1. Verify the [release environment](https://github.com/elearnkit/elearning-parser-typescript/settings/environments)
   requires approval and restricts deployment tags to `v*`. Check the
   [repository rules](https://github.com/elearnkit/elearning-parser-typescript/settings/rules)
   protect release tags against deletion and updates.
2. In [npm package settings](https://www.npmjs.com/package/@elearnkit/elearning-parser/access),
   configure a GitHub Actions trusted publisher for owner `elearnkit`,
   repository `elearning-parser-typescript`, workflow `publish.yml` and
   environment `release`. The [npm trusted publishing guide](https://docs.npmjs.com/trusted-publishers/)
   requires the first successful publish within two days of configuration.
   Wait until ready to publish before creating that connection.
3. A scope reservation alone does not set up the package. If npm requires a
   first publication to unlock package settings, the owner must separately
   authorize and perform that first npm publication from the approved commit.
   In that case select only JSR for the matching tag and configure npm trust
   before the next release. A local publish does not provide GitHub Actions
   provenance.
4. Create the package in the [JSR scope](https://jsr.io/new) if needed. In
   [package settings](https://jsr.io/@elearnkit/elearning-parser/settings),
   link `elearnkit/elearning-parser-typescript` as the
   [publishing repository](https://jsr.io/docs/publishing-packages).

## Publish an approved release

After approval and merge, the owner can tag the reviewed main commit with
its exact `vX.Y.Z` and push that tag. In [Publish parser](https://github.com/elearnkit/elearning-parser-typescript/actions/workflows/publish.yml)
select **Run workflow**, choose the tag and select the desired registries.
The workflow checks main ancestry, version alignment and changelog, then
reruns the full CI suite before environment approval. Check the tag and commit
in the approval dialog. Only the publishing job requests an OIDC token.

Verify the version, linked commit and provenance on [npm](https://www.npmjs.com/package/@elearnkit/elearning-parser)
and [JSR](https://jsr.io/@elearnkit/elearning-parser). Test the
[installation examples](README.md#installation-and-examples) in clean projects
once the registries and clients make the version available. If only one
registry succeeded, dispatch again with the same tag and only the missing
registry selected. Do not move tags or overwrite a published version.

After publication, refresh the [documentation examples, dashboard and inspector](https://github.com/elearnkit/elearnkit.github.io)
with the released version and matching source commit. Recheck the hosted
inspector with a local ZIP and verify the dashboard links to the matching
[conformance report](https://github.com/elearnkit/elearning-parser-conformance).

## Prepare the next release pull request

Start from a clean, full checkout of main with tags fetched. On a new branch
run `npm run release:prepare -- patch` or select `minor` or `major`.
The script updates both manifests, the npm lockfile and changelog. It drafts
notes from non-merge commits since the current stable tag.

Edit the notes for users, including compatibility or migration guidance.
Update the version examples in the README and verification commands here.
Commit the generated files and documentation edits. Verify the candidate
from the clean checkout and open a PR for review.
