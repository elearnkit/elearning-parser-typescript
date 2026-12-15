# Changelog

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
- Use the same ESM API and TypeScript types on npm and JSR. The portable
  entry points run on Node.js, Deno, Bun, browsers and Cloudflare Workers.

The compatibility target is [parser spec 0.4.0-draft.1](https://github.com/elearnkit/elearning-parser-spec/tree/06bec6f09071e92c5ee0666af46beee660a51104).
The parser expects UTF-8 manifests at the package root and limits ZIP metadata
to 16 MiB. It does not execute courses or certify standards compliance.
