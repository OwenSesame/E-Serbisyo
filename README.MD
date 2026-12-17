# E-Serbisyo: Barangay Fortune Document Request System

A full-stack web application for digitizing barangay document requests, resident verification, front-desk processing queues, official certificate printing, and administrative analytics.

## Future upgrades

<details>
<summary>Seven proposals for consideration after UAT and documentation</summary>

- SMS notifications for request status changes
- QR code verification for issued documents
- Advanced analytics and downloadable reports
- Online payment integration
- Digital signatures for certificates
- Real-time queue monitoring
- Cloud database hosting

</details>

## Tech Stack

- **Frontend:** Vue 3, Vite, Tailwind CSS, Vue Router, Axios, Chart.js (`vue-chartjs`)
- **Backend:** Node.js, Express 5, MySQL (`mysql2`), JWT Authentication, Bcrypt, Multer, Sharp, Nodemailer
- **Testing:** Jest, Supertest

## Key Features

- **Role-Based Access Control (RBAC):** Dedicated portals and permissions for **Residents**, **Front Desk Staff**, and **Admins**.
- **Resident Portal:** Account registration with ID upload, document request submission with appointment date selection, request status tracking, and password reset via email.
- **Staff Processing Queue:** Dedicated Pending Review and Ready to Print/Release workflows, receipt generation, and printable official certificates.
- **Admin Dashboard & Governance:** Analytics charts, resident account approvals, staff permission management, configurable document templates, system settings, and audit logs.
- **Image Optimization & Security:** Uploaded IDs/requirements optimized with `sharp`, rate-limited endpoints, hashed passwords with `bcrypt`, and JWT-protected APIs.

## Project Structure

```text
barangay-fortune-system/
├── client-vue/      # Vue 3 + Vite frontend
├── database/        # MySQL schema & seed dump (barangay_system.sql)
└── server/          # Express REST API, middleware, uploads, and Jest tests
```

## Getting Started

### 1. Database Setup

1. Create a MySQL database named `barangay_system`.
2. Import [`database/barangay_system.sql`](database/barangay_system.sql) into MySQL (e.g., via phpMyAdmin or the `mysql` CLI).

3. For an empty installation only, after installing dependencies and configuring the server environment, run `node seed.js` from `server` in a private terminal. Save the generated administrator password securely and change it after login. Create staff through the admin portal. The installer includes three document templates and no personal records or shared passwords.

For existing installations see [Phase 1 migration, backup and verification](database/RECOVERY.md). Never import the installation schema over a working database.

### 2. Quick Setup (Windows)

For unattended startup and moving the public site to a staff PC, follow [Windows server handover](STAFF-PC.md). Use only one website launcher per computer.

Run [`install_dependencies.bat`](install_dependencies.bat) to install both backend and frontend dependencies and generate `server/.env` from the example if missing. Configure the database and application secrets. For a manual development launch without Task Scheduler use [manual-launch.bat](manual-launch.bat). On the installed staff server use [start.bat](start.bat) and [stop.bat](stop.bat).

### 3. Manual Setup

#### Backend Setup

```bash
cd server
npm install
cp .env.example .env
```

Update `server/.env` with your MySQL credentials and `JWT_SECRET`, then start the server:

```bash
node server.js
```

To run backend unit/integration tests:

```bash
npm test
```

#### Frontend Setup

```bash
cd client-vue
npm install
npm run dev
```

Open `http://127.0.0.1:5000` for the frontend and API. When deploying the tunnel, set `PUBLIC_APP_URL=https://fortune-eserbisyo.ragetech.dev` in `server/.env` and restart the app so password reset emails use the public hostname.

See [Phase 2 documentation and regression evidence](database/PHASE2.md) for the updated access, password and upload rules.

See [Phase 3B account security and UAT notes](database/PHASE3B.md) for the session model and current password requirements.

See [Phase 3D interface and print checks](database/PHASE3D.md) for mobile navigation, record layouts and documentation updates.

See [Phase 3C document review and UAT notes](database/PHASE3C.md) for document access, PDF requirements and audit events. Use Node.js 22 or later.
