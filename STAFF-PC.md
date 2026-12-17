# E-Serbisyo Windows server handover

## Daily use

Turn on the server PC. The website starts automatically. Keep it awake and online during service hours. Open https://fortune-eserbisyo.ragetech.dev on the client devices.

On the server PC, the registered operator can double-click **stop.bat** and press **Y** after staff finish their work. Press **N** to cancel. Double-click **start.bat** to resume service. Wait for the status message before closing the window. Starting twice is safe. Stopping leaves the next Windows boot enabled. Leave the database and tunnel running.

Keep both files beside website-control.ps1. Use shortcuts if you want them on the desktop. On an existing installation an administrator can run grant-website-control.ps1 once to allow the registered task account to operate the website. The new installer does this automatically. These controls use port 5000. Reserve manual-launch.bat for development PCs without a scheduled server.

## Stop or resume the website

Let staff finish active requests and payments first. On the server PC, open Task Scheduler, select Task Scheduler Library and find **Fortune-Website**. Choose **End** to stop the website until someone selects **Run** or Windows starts again. To keep it offline across restarts, choose **Disable** and then **End**. To resume, choose **Enable** and then **Run**.

An administrator can also use PowerShell. For a temporary stop, run this command.

~~~powershell
Stop-ScheduledTask -TaskName Fortune-Website
~~~

To keep it offline through reboots, run both commands.

~~~powershell
Disable-ScheduledTask -TaskName Fortune-Website
Stop-ScheduledTask -TaskName Fortune-Website
~~~

To restore automatic startup and bring the website online immediately, run both commands.

~~~powershell
Enable-ScheduledTask -TaskName Fortune-Website
Start-ScheduledTask -TaskName Fortune-Website
~~~

Check the task state with `Get-ScheduledTask -TaskName Fortune-Website`. Once running, verify the public page and document list. While the website is stopped, visitors may see a Cloudflare gateway error. Leave MariaDB, backup tasks and the Cloudflare service running. Other sites may share the tunnel.

## Prepare the replacement PC

1. Use a fixed local folder such as C:\E-Serbisyo. Restrict write access to the operator and administrators. Use an approved Windows account with a local profile, access to the application folder and write access to server\uploads and its own local app data. Sign in once to initialize its profile. Record its identity with `whoami`. Task Scheduler runs Node with limited privileges without storing the account password.
2. Install Node.js 24 with npm for all users and a compatible local MariaDB installation. This setup uses port 3306 on loopback. Keep the database private. Allow outbound internet access for email and Cloudflare. Do not forward database or application ports on the router.
3. In the project root, use an ordinary operator terminal to run the following commands. Use the lockfiles and build once before startup.

~~~powershell
npm.cmd --prefix server ci
npm.cmd --prefix client-vue ci
npm.cmd --prefix client-vue run build
if (!(Test-Path server\.env)) { Copy-Item server\.env.example server\.env -ErrorAction Stop }
~~~

   Only create server\.env on a fresh installation. Preserve an existing configuration. Set PORT=5000, DB_HOST=127.0.0.1, DB_NAME=barangay_system and PUBLIC_APP_URL=https://fortune-eserbisyo.ragetech.dev. Configure the authorized mail provider and a strong private JWT_SECRET. Remove unused placeholder SMTP settings if using the Gmail fallback. Keep credentials out of source control.

4. For a migration, rehearse the restore privately. Follow [recovery instructions](database/RECOVERY.md) for the verified database and matching uploads. Recreate the restricted database user on the new host. For an empty demonstration only, use the README schema and first-admin instructions instead. Never seed a restored database. The package contains no production records, login secrets or tunnel token.
5. Configure database startup. If MariaDB already starts as a Windows service or task, keep that one launcher. For a local XAMPP installation at C:\xampp without another launcher, shut down the staging database cleanly after setup and add `-InstallXamppBoot` to the command below. This option needs an initialized data directory and operator access to XAMPP data. Do not enable XAMPP control-panel autostart in parallel.

## Install website startup

Open Windows PowerShell as administrator in the project root. Replace COMPUTER\Operator with the recorded account. Review the script first. If Windows blocks downloaded scripts, verify their source before unblocking the specific installer.

~~~powershell
.\install-website-startup.ps1 -Account 'COMPUTER\Operator'
~~~

The installer starts Fortune-Website immediately and on each boot. The task runs in a background session, waits up to two minutes for the application database, then serves the prebuilt website. Windows retries a failed process five times at one-minute intervals. A healthy long-running task normally shows Running. Check the operator's %LOCALAPPDATA%\E-Serbisyo\website-startup.log for the latest startup result. Times are UTC. If S4U registration fails, have the Windows administrator check local batch logon rights.

Test http://127.0.0.1:5000 and http://127.0.0.1:5000/api/requests/documents locally before public cutover. Confirm the document list, role access, receipt history, private uploads and mail using approved test records. Rebuild the frontend after changes. To restart after a backend update, use Stop-ScheduledTask and Start-ScheduledTask with -TaskName Fortune-Website during a maintenance window. If moving the folder, stop and unregister only this website task and reinstall from the new path.

## Transfer the public address

1. Ask the authorized ragetech.dev administrator to prepare a dedicated Cloudflare Tunnel for the replacement host. Follow the [Cloudflare setup instructions](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) for Windows. Install the connector as an automatic Windows service with the dashboard-provided command in a private administrator terminal. Protect its token. Do not copy service command lines into tickets or Git.
2. Verify the replacement connector is healthy. Keep the production hostname on the current PC until cutover. Do not connect two independent, writable databases to the same public route.
3. During an agreed maintenance window, pause writes on the original site. Make and verify a final backup. Restore the matching data and files on the new host. Check counts, login, files, queues and receipts before switching the public hostname to the new connector at http://127.0.0.1:5000. Do not stop a shared connector serving other sites.
4. Confirm the service with `Get-Service Cloudflared`. From a phone using mobile data, check the public login page and document list. Restart the new PC in the maintenance window and repeat from the phone before signing in. Verify only one website process serves port 5000. If validation fails before accepting new writes, route back to the old host. Reconcile any newer writes before rollback.
5. Recreate and test backup and integrity jobs separately. The previous PC's scheduled jobs, encrypted archive key and machine-specific paths are not transferred by this installer. Verify a restore on the new host and protect the recovery key separately. Record the responsible operator and the approved backup destination before decommissioning the old PC.
