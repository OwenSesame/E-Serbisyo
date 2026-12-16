# Database operations and recovery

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

Backups are sensitive. Restrict access to %LOCALAPPDATA%\E-Serbisyo\Backups. Each dated folder holds db.sql, uploads and my.ini. The job imports into a separate temporary server, runs mysqlcheck and compares a second export by SHA-256 before writing verified.sha256. The backup compares each upload with its source and writes uploads.csv with SHA-256 hashes. The dump excludes MariaDB users and application secrets. Keep configuration separately protected.

To recover, stop writes, preserve the current state, verify the hash, and import db.sql into an empty barangay_system on a separate compatible instance. Check tables, account counts, queue states and receipts. Stage the matching uploads, compare configuration and verify login and document retrieval before switching over. Keep the previous instance available for rollback.

## Regression checks

Run npm test in server and npm run build in client-vue. For the API integration suite use a disposable local MariaDB on a separate port. Set TEST_DB_PORT and, if needed, TEST_DB_USER and TEST_DB_PASSWORD before running npm run test:queue:mysql in server. Never point tests at the operating database.

2026-12-16 verification covered 11 Jest tests, 6 MariaDB suite tests, a clean schema import, migration replay, restore comparison, frontend build and local/public document list checks. The migration corrected seven releases and seven cancellations. One historic rejection lacks a ticket and three older payments lack sufficient evidence for a permanent receipt. No replacement numbers or payment details were inferred. Browser-based UAT remains separate.

## Phase 3A — local operations

The live app uses fortune_app on 127.0.0.1. The web process can read and append audit and payment records. It cannot edit or delete them, administer schemas, or access the other project database through these grants. Only date-specific limits allow deletion. The backup operator and schema migrations still require separate administrative access. No MariaDB service configuration changes were made.

On a fresh local XAMPP installation, import the schema and configure the server environment for initial local setup. Run `node server/installRuntimeUser.js` once from the project root with local provisioning credentials configured in server/.env. The script requires the existing local root setup, creates a new account, tests it and atomically replaces the DB settings with a generated password. It refuses to reuse an existing account or overwrite .env.local. After restoring to a new server, recreate grants separately before restarting the app. Never commit server/.env or a backup of it.

### Local backup locations

- The 6 PM Fortune-VerifiedBackup task uses the Windows operator profile. The scheduled restore test uses loopback port 43332. A missed job runs when Windows permits. The PC and MariaDB must be running for success.
- The primary backup folder is %LOCALAPPDATA%\E-Serbisyo\Backups. These copies contain sensitive plaintext. Keep the profile private.
- The archive.json file under %LOCALAPPDATA%\E-Serbisyo selects D:\E-Serbisyo\EncryptedBackups on this PC. The mirror uses AES-256-GCM and verifies decryption against the ZIP hash before publishing each .fortune file. The second drive is on this PC. No backup is sent to a cloud provider.
- The 32-byte recovery.key is under %LOCALAPPDATA%\E-Serbisyo on C:. Loss of that key prevents recovery of encrypted copies. Keep a separate secured offline copy of the key, away from the archives. Never upload the key or put it in Git.
- Retention applies only to new primary folders marked managed-v1.sha256. It keeps at least 30 marked copies and every copy younger than 30 days. An older copy is eligible for removal only after verifying its matching encrypted archive hash. Preexisting backups and encrypted archives are retained. Monitor disk usage.

To recover an encrypted archive in a private empty folder, use PowerShell from the project root. Set $archive to the chosen .fortune file and $output to a new local ZIP path.

~~~powershell
node database/archive.mjs restore $archive $output "$env:LOCALAPPDATA\E-Serbisyo\recovery.key"
~~~

Extract the ZIP privately. Verify the SQL hash and uploads.csv, then follow the isolated recovery procedure above. Do not point the test server at the live data directory or load the supplied my.ini unchanged.

### Monitoring and evidence

Fortune-Integrity runs hourly and writes %LOCALAPPDATA%\E-Serbisyo\integrity-status.txt. A nonzero task result warrants investigation. It checks for a verified backup within 26 hours, the configured mirror, and seven categories of queue, receipt and relationship inconsistencies. Historical payment exceptions 84–86 are local to this installation. Review the exception list in integrity.sql before reuse elsewhere. The monitor reports counts and never repairs records automatically.

On 16 December 2026, the isolated encrypted recovery drill restored all 11 database tables and verified 175 uploads. A deliberately inconsistent queue status was detected on the restored copy. The restricted account passed resident, staff and administrator workflows on synthetic records. The backup and hourly tasks both returned zero through Task Scheduler. No new screens or ERD changes are required.
