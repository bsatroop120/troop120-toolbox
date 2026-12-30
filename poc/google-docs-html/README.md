# Google Docs HTML viewer proof of concept — not for production

Branch-only experiment; no application UI, database migration, extra dependency, public sharing, member OAuth, or Apps Script. The default PDF route and active assets remain unchanged.

Google Drive files.export supports application/zip for zipped HTML and limits export to 10 MB (https://developers.google.com/workspace/drive/api/guides/ref-export-formats and https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export).

## Test
- Run `py poc/google-docs-html/browser_test.py` with Python Playwright and installed Chrome (on Linux use the appropriate executable/channel).
- Run `deno test --allow-env poc/google-docs-html/handler_test.ts` in a disposable process; all network requests and credentials are fictional.
- Run `deno test --allow-env supabase/functions/resource-document-sources/drive_test.ts` and `deno check supabase/functions/resource-document-sources/index.ts`.
- Open index.html locally to compare a locally supplied HTML or ZIP with a PDF. No upload, network fetch or persistent storage is used by the harness.

## Real-provider validation (outstanding)
Use only a disposable local Supabase environment with a verified test-unit credential already configured through the normal integration and a private synthetic Google Doc that the service account can read. Do not copy production secrets or change sharing. Set GOOGLE_DOCS_HTML_POC=true **only** locally. Invoke resource-document-sources with the same authenticated request as read-navigation-pdf but action=poc-read-navigation-html. Save the returned ZIP locally and compare with read-navigation-pdf for the same document in the standalone harness. Confirm member access, denied audience/other-unit, folder path, revocation and actual Google export formatting. Delete temporary downloads. Never place private files in Git. The endpoint is disabled by default and is not deployed.

## Findings
Chrome automated fixture at widths 1200 and 375: headings, colored/bold text, lists, table and raster image; no horizontal overflow; active markup and remote image blocked; ZIP traversal rejected. PDF switch loads a blob URL for a generated fictional PDF, not a live Google PDF. Existing Drive unit tests: 13 pass; mock HTTP POC test: pass. Edge type check: pass. No signed-in production data, live provider export, native PDF rendering fidelity, physical mobile browser, or isolated real Supabase/RLS integration run verified.

## Limitations
This is not Google's native viewer or a production sanitizer. The ZIP parser bounds compressed and expanded sizes, entry counts and individual HTML/image sizes; it rejects traversal and unsafe entries, but does not validate CRC or all ZIP variants. The allowlist intentionally drops URLs, links, arbitrary CSS, interactive elements, SVG, unknown image types and complex layout rules. Limited tag/class selectors, descendant and child combinators, and text-only list-item before markers are carried through; CSS declarations are parsed and reserialized from an allowlist. No arbitrary stylesheet or URL is copied. Page breaks, headers/footers, multi-column layout, nested or wide tables, annotation/footnote behavior, exact typography and real Google exports require further evaluation. A sandboxed iframe plus restrictive CSP isolate the generated preview. Additional security review and full release readiness are required before any production implementation. Keep PDF for faithful print/download; use HTML only if fidelity and authorization are satisfactory.

Rollback: discard the POC branch. No production or database changes made.

## Formatting follow-up
The local viewer accepts HTML directly as well as ZIP. It preserves allowed page margins, paragraph/list indentation, line spacing, typography and generated list markers. Desktop retains page dimensions; narrow screens reduce page padding and cap indentation. No columns are inferred from spaces. The optional browser test argument accepts a locally supplied checkbox-list export (keep it outside Git). Real uploaded export tested at 1200px and 375px: all 24 markers rendered, original desktop line height and indentation restored, no horizontal overflow. Synthetic browser security/formatting checks and 14 Drive/handler tests passed. Live provider retrieval remains unverified.
