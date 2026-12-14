# Releasing the TypeScript parser

The same stable version goes to npm and JSR. Pull requests and pushes run
tests and dry runs only. The [publish workflow](.github/workflows/publish.yml)
requires an explicit dispatch on a tag. It creates no tags or GitHub releases.

## Before the first release

1. Configure the [GitHub release environment](https://github.com/elearnkit/elearning-parser-typescript/settings/environments)
   with required review and deployment tags restricted to `v*`. Protect release
   tags against deletion and updates.
2. In the [npm package settings](https://www.npmjs.com/package/@elearnkit/elearning-parser/access),
   configure a [GitHub Actions trusted publisher](https://docs.npmjs.com/trusted-publishers/)
   for owner `elearnkit`, repository `elearning-parser-typescript`, workflow
   `publish.yml`, environment `release` and the publish permission.
   A reserved scope alone does not configure the package. If the package
   settings are unavailable until a first publication, coordinate that initial
   publication separately with the npm organization owner. Never republish
   that version to npm. Select only JSR for the matching tag.
3. Create the package in the [JSR scope](https://jsr.io/new) if needed. In
   [package settings](https://jsr.io/@elearnkit/elearning-parser/settings),
   link `elearnkit/elearning-parser-typescript` as the
   [publishing repository](https://jsr.io/docs/publishing-packages).
4. Confirm both registry configurations and the required GitHub approvals.
   Only the publishing job requests an OIDC token. GitHub-hosted runners
   produce npm and JSR provenance without long-lived registry credentials.

## Prepare a release pull request

Start from a clean, full checkout of main with tags fetched. On a new branch
run `npm run release:prepare -- stable` to turn `0.1.0-dev.0` into `0.1.0`.
For subsequent releases choose `patch`, `minor` or `major`. The script updates
both manifests, the npm lockfile and changelog. It drafts notes from non-merge
commits since the current stable tag, or all history for the initial release.

Edit the notes for users, including compatibility or migration guidance.
Review the package name, supported specification and README installation
instructions. Commit the four generated files and any documentation edits.
Run the [verification commands](README.md#development-and-verification)
from the clean checkout, then open a PR.
Wait for all checks and review before merging.

## Publish an approved release

After release authorization, tag the reviewed merge commit with its exact
`vX.Y.Z` and push that tag. In [Publish parser](https://github.com/elearnkit/elearning-parser-typescript/actions/workflows/publish.yml)
select **Run workflow**, choose the tag and select the desired registries.
The job checks main ancestry, version alignment and changelog, then re-runs
the full CI suite before the environment approval. Check the tag and commit
in the approval dialog. Verify both registry versions and their provenance
after publishing. If only one registry succeeded, dispatch again with the
same tag and only the missing registry selected.
