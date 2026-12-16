# Limited Phase 2 — documentation and UAT addendum

## Changes to record

- **Authentication and password workflows.** Deployment requires one fresh sign-in. After a password change or reset, the previous sessions fail their next authenticated request. The password change screen returns the current user to sign-in. A suspended or archived account cannot use protected routes. The session lifetime remains one hour.
- **Registration and recovery.** Registration codes expire after ten minutes, allow five verification attempts, and can be used once. Registration code sends and reset email requests each allow three requests per address per 15 minutes. Reset submissions allow ten per address per 15 minutes. Login failures count consistently across case and surrounding spaces. The first five failures trigger a one-minute lock. These counters are held by the running server and reset on restart.
- **Access matrix.** Residents can view only their own profile and request history. Staff see their own staff profile. To view a pending request's supporting files or linked ID, staff must have current review permission. Administrators may also view resident IDs for account approval. Unlinked files are unavailable. Private responses request no caching.
- **File rules.** Keep the 5 MB per file limit. IDs accept JPEG and PNG. Requirements and authorization proofs may also be PDFs. Images are decoded and saved as JPEG under generated filenames. PDFs receive basic header and ending checks only. This is not a malware scan.
- **Duplicate bookings.** The existing form guard and serialized booking check remain in place. Simultaneous identical submissions should create one active request and one ticket. Two distinct residents can book the same day with different numbers if capacity allows.
- **Operations.** Backup verification logs temporary server output in instance.log and allows 45 seconds for shutdown. Keep verified backups and uploaded files outside version control. The source export excludes live data and configuration. Use the installation procedure in README.MD for a fresh setup.

No schema migration, ERD, data dictionary, fee, receipt, certificate, or screen layout change is required. Update the login and password sequence, role permissions, file validation, and recovery sections. Refresh only screenshots that show changed messages or the destination after a password change.

## Regression evidence — 16 December 2026

Append to the original UAT results. Automated checks do not replace acceptance sign-off.

| Area | Expected and observed result | Evidence |
|---|---|---|
| All roles | Sign in, change password, old session denied, new login accepted | MariaDB integration |
| Resident | Other residents' profile and request lists denied, own history available | MariaDB integration |
| Staff | Linked pending image available to reviewer, access denied after permission removal, administrator account list denied | MariaDB integration |
| Administrator | ID preview, account management, audit and settings checks pass | MariaDB integration |
| Booking | One identical submission accepted, distinct residents get distinct tickets | MariaDB integration |
| Payments | Release, receipt reprint and unverified historical fallback preserved | MariaDB integration |
| Authentication | OTP attempts, replay, resend limits, login lock and malformed JSON checks pass | Jest |
| Uploads | Invalid JPEG, PNG and PDF content rejected, reviewer image retrieval works | Jest and MariaDB integration |

The working tree passed 19 Jest tests and 8 MariaDB tests including the pending audit-label regression. Integration used disposable records and simulated email. Frontend production build passed. Local and Cloudflare home pages served the current build and both document lists returned three entries. Browser walkthroughs and live email delivery were outside these automated checks.

## Repository follow-up

The local origin/main history contained 155 distinct paths under server/uploads and earlier installation SQL with account and operational rows. This count is paths, not people. No server/.env commits were found on that reference. Repository visibility was not verified. The current source snapshot has no prior commits and does not remove past copies.

The repository owner should restrict access, assess affected records and credentials, and coordinate removal of historical uploads and old database snapshots across remote references and shared copies. Preserve the sanitized installation schema. Coordinate with collaborators before replacing shared history. Do not distribute a copy of the original .git directory.
