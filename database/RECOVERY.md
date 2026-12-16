# Phase 1 operations and UAT addendum

## Data model and behavior

Document requests have zero or one queue ticket, enforced by the unique index uq_queue_request on queue_managementtable.request_id. New bookings create both rows in one transaction. Daily sequence numbers can repeat on different dates. A historical request without a ticket stays without one unless original evidence is recovered.

| Request event | Request status | Existing ticket status |
|---|---|---|
| Resident cancels | Cancelled | Cancelled |
| Staff forfeits an overdue unpaid request | Cancelled | Cancelled |
| Reviewer rejects | Rejected | Rejected |
| Release | Released | Completed |

No screen layout, form fields, receipt format or role changes are required. Update the ERD, data dictionary, status diagram, installation instructions and recovery section. Preserve prior UAT results and append regression evidence.

## Existing MariaDB 10.4 installation

1. Take a verified backup first. In the project root run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File database/backup.ps1`. Confirm verified.sha256 exists and matches the SHA-256 of db.sql.
2. Rehearse on an isolated copy. Run database/phase1.sql against barangay_system with a client that stops on errors. The index commits separately. If duplicates exist, stop and reconcile from original evidence. Never delete tickets automatically. The update repairs only Waiting or Serving tickets on closed requests. Repeating it should report zero corrections.
3. Restart the API and verify the document list. Compare counts by request and service status. Check missing tickets separately. For legacy payments, only import when a unique matching payment event supports the original amount and timestamp. Never substitute current fees or the date of reprinting.

## Recovery

The local Windows task Fortune-VerifiedBackup runs daily at 6 PM under the signed-in operator, with missed starts enabled. It requires XAMPP at C:\xampp, local root access without a password on loopback port 3306 and free loopback port 43332 for a temporary restore. This script is installation-specific. Keep credentials out of Git. Update the task action if the checkout moves.

Backups are sensitive. Restrict access to %LOCALAPPDATA%\E-Serbisyo\Backups. Each dated folder holds db.sql, uploads and my.ini. The job imports into a separate temporary server, runs mysqlcheck and compares a second export by SHA-256 before writing verified.sha256. Uploads are copied separately and are outside the SQL checksum. Check Task Scheduler results and disk space regularly. There is no automatic pruning or off-device copy. Keep an encrypted independent copy, including separately protected application configuration. These exports exclude MariaDB system accounts.

To recover, stop writes, preserve the current state, verify the hash, and import db.sql into an empty barangay_system on a separate compatible instance. Check tables, account counts, queue states and receipts. Stage the matching uploads, compare configuration and verify login and document retrieval before switching over. Keep the previous instance available for rollback.

## Regression checks

Run npm test in server and npm run build in client-vue. For the API integration suite use a disposable local MariaDB on a separate port. Set TEST_DB_PORT and, if needed, TEST_DB_USER and TEST_DB_PASSWORD before running npm run test:queue:mysql in server. Never point tests at the operating database.

2026-12-16 verification covered 11 Jest tests, 6 MariaDB suite tests, a clean schema import, migration replay, restore comparison, frontend build and local/public document list checks. The migration corrected seven releases and seven cancellations. One historic rejection lacks a ticket and three older payments lack sufficient evidence for a permanent receipt. No replacement numbers or payment details were inferred. Browser-based UAT remains separate.
