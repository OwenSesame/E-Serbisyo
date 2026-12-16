# Phase 3C — document review and UAT addendum

## Updates for the final document

| Section | Revision |
|---|---|
| Functional requirements | Residents upload supporting documents. Authorized reviewers open a generated preview while a request is pending. Administrators review ID images for pending registrations. |
| Security requirements | Explain file type, size, page and readability checks, restricted previews, access logging and no-store responses. |
| Role matrix | Use the table below. Review permission is checked on the server. |
| Activity and sequence diagrams | Include server validation before saving, permission and status checks before preview, the audit write, and denial or retry branches. |
| Screenshots | Refresh the resident request upload hints, staff Files dialog, pending registration ID preview and admin Audit Logs filter. Use fictional examples. |
| Technical requirements | Use Node.js 22 or later. Tested with Node.js 24.22.1. Install server dependencies from the lockfile, including pdf-lib, @hyzyla/pdfium and sharp. No external document conversion service is used. |
| Data dictionary | Add the event types below as examples for audits_logstable.action_type. Existing columns and relationships are unchanged. |
| UAT | Append regression cases and preserve original participant results. |

No ERD migration, new user role, fee change, queue renumbering, receipt redesign or certificate layout change is required.

## File rules and permissions

Registration IDs accept JPG, JPEG and PNG. Request requirements and authorization proofs also accept unlocked, readable PDFs of 1–25 pages. The maximum upload is 5 MB per file. The server checks extension, declared type and decoded content. Uploaded images are optimized. PDF originals are preserved through validation and preview. Existing file removal behavior for rejected or cancelled submissions remains in place.

| Actor | Pending request supporting files | Pending registration ID |
|---|---|---|
| Resident | No reviewer access | No reviewer access |
| Staff without review permission | No | No |
| Staff with review permission | Yes, including the linked applicant ID | No |
| Administrator | Yes | Yes |

The review API uses a record ID and a file category. It does not send the storage location to the client. It rechecks the pending link before returning a preview. The former filename-based download route is disabled. Closing a preview releases the browser object URL. Previously viewed or saved copies cannot be recalled.

PDF pages are rendered locally in a worker and placed in a new image-only PDF. Review copies omit selectable text, embedded files, interactive links and original signature verification information. A preview does not verify a digital signature or perform an antivirus scan. Rendering allows two workers at once and a 20-second limit per file. Busy reviewers may need to retry.

## Security events

Use **Admin → Audit Logs → Document security only** to narrow the table and CSV export. **Document Preview** means the server authorized and prepared a preview. It does not prove the reviewer read it. **Preview Denied** and **Resident Preview Denied** record authenticated refusals on supported review routes. **Upload Rejected** and **Resident Upload Rejected** record upload validation failures. Pre-registration events use the system identity. Details omit file contents and storage names. If the preview audit insert fails, the server withholds the preview. Refusal logging is best effort when the database is unavailable.

## Regression evidence — 16 December 2026

- 25 Jest checks, 10 MariaDB integration tests and 3 frontend tests passed. The production build also passed.
- Synthetic data covered permission changes, pending and closed requests, admin-only registration previews, document event attribution, audit-write failure, unreadable files, over-limit PDFs and two-page preview generation with the original PDF unchanged.
- Other regressions covered login, booking concurrency, queue processing, payments, receipt reprinting and account management.
- A read-only local review found 34 renderable PDFs among 35 files. The remaining file exceeded the limit, was unreadable and had no request link. No legacy file was changed.
- The backup restored 13 tables before changes. All seven data checks were clear after deployment. The local and Cloudflare home pages and production bundle responded successfully.

These automated checks used disposable accounts and simulated mail. Conduct participant UAT separately. Check the preview in the browsers used by the office, including opening a multi-page document, closing the modal, and refreshing the audit list.
