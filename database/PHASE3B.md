# Phase 3B — account security and UAT addendum

## Changes for the final document

Update the security requirements, login and logout activity diagram, account management sequence, ERD, data dictionary, deployment instructions and UAT appendix. Update screenshots for registration, password reset, resident password changes, personnel password changes, staff creation and the idle warning. The main business workflows, queue numbering, payments, receipt reprinting, and certificate layout have no changes in this release.

### Authentication and sessions

- Existing passwords remain valid at sign-in. New passwords for residents and personnel require at least 12 characters after trimming outer whitespace and at most 72 UTF-8 bytes. The system rejects selected common patterns and short repeated phrases. Staff password generation uses 18 random characters.
- A successful login creates an independent session. The server requires an active account, a valid signed token, a matching password-derived tag and a matching session record. Devices can sign in separately. Browser tabs sharing a login use the same session.
- Sessions expire 15 minutes after the last confirmed activity or one hour after sign-in, whichever comes first. Qualifying input sends an activity update at most every 30 seconds. Dashboard polling does not count. The browser warns during the last minute of inactivity and offers **Stay signed in** and **Sign out**. Staying signed in does not extend the one-hour maximum. Unsaved changes may be lost.
- Online logout revokes the current session. Offline logout clears this browser immediately and the disconnected server session remains subject to expiry. Password changes and resets invalidate previous tokens across devices. Suspending staff or archiving an account removes sessions in the same transaction. Reactivation requires a new sign-in.
- Login failures are counted by normalized identifier within resident or personnel sign-in. Every fifth failure locks the identifier for 1, 5, 15, 30 and then 60 minutes. A successful credential check clears the count. Failure records expire after two hours without another counted failure.
- Registration codes last ten minutes, permit five attempts and are single use. Resending replaces the previous code. Each address has separate 15-minute limits for registration sends (3), reset emails (3) and reset submissions (10). These limits, registration challenges and login lockouts persist in MariaDB. The additional IP login limiter and password-change limiter are process-local.

### ERD and data dictionary

| Table | Key | Fields and relationships |
|---|---|---|
| auth_sessions | session_id, CHAR(36) | account_role and account_id identify one resident or official. One account may have zero or more sessions. last_activity and expires_at are DATETIME(3). The application validates the role-specific relationship without a database foreign key. |
| auth_limits | key_hash, CHAR(64) | HMAC of the scoped identifier. state_json stores temporary counters, deadlines or a hashed registration code. expires_ms is the expiry in milliseconds since the Unix epoch. No foreign key because registration can precede account creation. |

Expired records are rejected immediately on access. A cleanup job runs every ten minutes in the app process. Keep JWT_SECRET private and stable across restarts.

### Installation and recovery

New installations use database/barangay_system.sql and the updated runtime account installer. For an existing Phase 3A installation, take a verified backup, apply database/phase3b.sql as the database operator, then grant SELECT, INSERT, UPDATE and DELETE only on the two new tables to the local fortune_app account. Deploy the matched API and frontend together. Active users must sign in again. When recovering an older snapshot, invalidate restored sessions and outstanding verification and reset codes before reopening access.

### Regression cases

Append these cases separately from the original acceptance results.

| Case | Expected result |
|---|---|
| Legacy sign-in for all three roles | Existing short password works. A weak replacement fails. A valid replacement invalidates the old token. |
| Inactivity | Warning appears with one minute left. Stay signed in refreshes activity. Expired sessions cannot resume through a late activity request. |
| Logout and suspension | Online logout denies subsequent reads. Suspended staff cannot reuse old tokens after reactivation. |
| Registration concurrency | Two submissions using the same correct code produce one account. Five failed guesses block further use of that code. |
| Persistence | Login lockout and registration limits survive opening a new connection pool. |
| Operational checks | Booking, review, queue, payment, release, receipt history, permissions and audit regressions pass. |

Automated checks use disposable accounts, simulated mail and controlled timestamps. They do not represent participant UAT or a full live-email or browser walkthrough.

On 16 December 2026, 23 Jest tests, 10 MariaDB integration tests and two frontend tests passed. The production build succeeded. The pre-change backup restored 11 tables and the post-change backup restored 13. Both encrypted secondary copies verified. All seven live data integrity checks were clear. The local and Cloudflare pages served the new bundle and four documents.
