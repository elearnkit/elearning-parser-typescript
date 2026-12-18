# Changelog

## 0.5.2 (2026-12-18)

- Load external XML for mixed-case SCORM file metadata
- Validate completion scores in the same external XML files selected by the loader
- Resolve directory references against listed paths while retaining exact ZIP filenames

## 0.5.1 (2026-12-18)

- Preserve exact ZIP metadata paths containing dot segments

## 0.5.0 (2026-12-18)

- Check JSR entry point and symbol documentation in CI (#20)
- Document all five JSR entry points and their public APIs (#19)
- Add pluggable file access, parser registration and independent validation (#18)
- Read ZIP ranges directly on Deno filesystem paths (#17)

## 0.4.2 (2026-12-16)

- Use the time component for SCORM sequencing limits (#15)

## 0.4.1 (2026-12-16)

- Match Java XML spelling, repeated siblings and malformed CSV handling.
- Preserve SCORM 1.2 identifiers and reject leading minus signs on ISO and colon-form LOM durations.
- Check full JSON and summaries for 378 packages across five runtimes.

## 0.4.0 (2026-12-15)

- Preserve nested SCORM manifests, sequencing rules, package properties and
  precise completion scores. Invalid scores now produce a parse error.
- Match Java's handling of repeated SCORM item IDs, AICC launch parameters,
  cmi5 blocks and objective references.
- Verify summaries and complete JSON against 277 packages from draft
  0.6.0-draft.1 on Node.js, Deno, Bun, Chromium and Cloudflare Workers.

## 0.3.0 (2026-12-15)

Use parseZipJson or parsePathJson to read complete Java-compatible JSON,
including nested manifests and validation findings. Keep the returned string
for byte comparisons. Existing summary functions remain available.
All five runtime targets now check the complete output against draft 0.5.0-draft.1.

## 0.2.0 (2026-12-15)

This release brings the TypeScript parser to JSR under the same package name
and version as npm. Both packages use the GitHub Actions release workflow.
The parser behavior and public API are unchanged from npm 0.1.0.

## 0.1.0 (2026-12-15)

The first TypeScript parser supports SCORM 1.2, SCORM 2004, AICC, cmi5 and
Tin Can packages. Use it to inspect course metadata and validation findings
before importing content into a learning platform.

- Preview browser-selected ZIPs locally without uploading the file or running
  course content. Read ZIPs and directories on Node.js, or provide a decoded
  file map, a ZIP response or your own storage client.
- Narrow results by format to inspect sequencing and navigation metadata,
  prerequisites, mastery scores, launch targets and activity details.
- Show structured diagnostics with a code, severity and package-relative
  location. Distinguish detection and parse failures from recoverable findings.
- Use the ESM API and TypeScript types on npm. The portable entry points
  run on Node.js, Deno, Bun, browsers and Cloudflare Workers.

The compatibility target is [parser spec 0.4.0-draft.1](https://github.com/elearnkit/elearning-parser-spec/tree/06bec6f09071e92c5ee0666af46beee660a51104).
The parser expects UTF-8 manifests at the package root and limits ZIP metadata
to 16 MiB. It does not execute courses or certify standards compliance.
