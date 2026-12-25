# Full Prompt for Claude AI — Next-Gen Automated LAN + Desktop Academy Software

Copy and paste everything inside the prompt block below into Claude AI whenever you want to generate another website/software with all features from this app **plus zero-typing automation, Director-as-LAN-Server multi-device networking, tight Director-controlled access security, and extra institutional safeguards**:

```text
Act as a Principal Full-Stack & Desktop Software Architect and UI/UX Engineer. Build a complete, 100% free, zero-subscription, offline-first + Local Network (LAN) Multi-Device School / Academy Management System (Web + VS Code + Electron PC Installer Setup) that surpasses commercial school ERPs in automation, attractiveness, speed, and tight role-based security.

============================================================
1. CORE ARCHITECTURE: DIRECTOR-AS-SERVER + MULTI-DEVICE LAN
============================================================
Design a dual-mode Express + SQLite/Atomic JSON Server (Node.js + React + TypeScript + Vite with `base: './'` + Electron desktop wrapper):
1. **Director's PC Acts as the Live Network Server (100% Free, Zero Cloud Needed)**:
   - Bind the backend HTTP + WebSocket/SSE server on `0.0.0.0:3000` whenever the application runs on the main/Director computer (or via the installed Desktop Software).
   - Provide a **Director Host Server Control Panel** showing:
     - Live server status, active LAN URLs (auto-detected Wi-Fi / Ethernet IPv4 addresses like `http://192.168.1.25:3000`), and a crisp **Scannable QR Code** so teachers, students, operators, and guards can connect in 1 second from phones, tablets, or laptops on the same Wi-Fi/router.
     - Connected Active Sessions list (device IP, username, role, last activity, and a **1-Click Force Kick / Revoke Session** button for the Director).
     - Automated Windows Firewall / LAN connection troubleshooter checklist built right into Settings.
2. **Real-Time Multi-Device Synchronization**:
   - All connected devices (Teachers on laptops, Students on phones, Operators at the front desk, Guards at the gate) read/write to the **Director PC's authoritative database** via REST + WebSocket/SSE live push updates—no stale local-only copies when connected on the network, with automatic optimistic conflict protection and queued retry if Wi-Fi blinks.
3. **Zero-Friction PC Software & Installer**:
   - Include `electron/main.cjs`, `electron/preload.cjs`, `electron-builder.yml` (Windows NSIS `.exe` Setup Wizard with Desktop & Start Menu shortcuts, macOS `.dmg`, Linux `.AppImage`), `.vscode/launch.json`, `.vscode/tasks.json`, and 1-click build scripts so the website and desktop software share 100% identical features, themes, and database logic.

============================================================
2. TIGHT SECURITY & DIRECTOR GRANULAR VISIBILITY CONTROL
============================================================
1. **Zero Trust & Signed Server-Side Authorization**:
   - Store passwords strictly with per-user random salts and iterated PBKDF2/SHA-256 hashing (`>= 100,000` iterations, timing-safe comparison). Never store plaintext passwords in API responses or client storage.
   - Use signed `HttpOnly` / HMAC-SHA256 session tokens carrying `{ userId, role, sessionVersion, exp }`.
   - Enforce **server-side permission filtering on EVERY API endpoint and WebSocket channel**—never rely on hiding UI buttons alone! If a Student or Teacher calls an endpoint directly, the backend must strip unauthorized records, fields, and salaries.
2. **Director Per-Role & Per-User Access Matrix (See Exactly What Director Allows)**:
   - Inside **Users & Access → Permission Matrix**, give the Director granular toggle switches both per Role (`operator`, `teacher`, `staff`, `student`, `class4`, `bodyguard`) AND per individual user override for:
     - Every visible sidebar module/page (`dashboard`, `students`, `admissions`, `attendance`, `biometric`, `exams`, `results`, `fees`, `payroll`, `staff`, `timetable`, `notices`, `portal`, `3dCampus`, `campusMap`, `dataSettings`).
     - Action capabilities (`canViewFees`, `canCollectFee`, `canViewSalaries`, `canEditStudents`, `canDeleteRecords`, `canExportExcel`, `canIssueDMC`, `canManageTimetable`).
     - Data scope (`All Classes` vs `Assigned Classes Only` vs `Self Record Only`, plus optional **Mask Financial Totals** lock for front-desk operators).
3. **Director-Only Encrypted Credential Vault**:
   - Maintain a secondary Vault Key derived from the Director's Master Password (AES-GCM encrypted ciphertext per managed user) so ONLY the authenticated Director can view or re-issue passwords for Staff, Teachers, Operators, Guards, or Students—and log every reveal/change in an immutable **Security Audit Log**.
4. **Always-Visible Persistent Forgot / Reset Password Flow**:
   - Render a prominent **Forgot Password? Reset or Recover** button on the Login screen that **ALWAYS stays visible in both Web builds and compiled Electron/VS Code Desktop Software** (never conditional or hidden in desktop mode).
   - Provide offline recovery options: Registered Director Phone reset, Offline Recovery Key (`BFA-XXXX-XXXX-XXXX`), Factory Reset confirmation (`RESET`), and clear instructions for Teachers/Students to request recovery via the Director Vault or a one-time Director-issued Reset PIN.
   - Include brute-force rate limiting (5 failed attempts -> 30s+ progressive lockout) and configurable inactivity Auto-Lock.

============================================================
3. MAXIMUM AUTOMATION (MINIMAL MANUAL DATA ENTRY)
============================================================
Eliminate repetitive typing across every workflow:
1. **1-Click Smart Student Registration**:
   - Auto-generate strictly unique Roll Numbers per class (with global & per-class deduplication guard so two students NEVER get the same roll number).
   - Auto-suggest guardian phone/address when an existing guardian name is typed (sibling detection!).
   - Automatically create a Student Portal Login (auto-generated username + strong password saved to Director Vault) AND automatically generate the Enrollment/Admission row using the Class Fee Structure rates.
2. **Grade-First Smart Cascading Forms**:
   - In Admissions, Attendance, Fee Collection, and Result Entry, always put **Class / Grade FIRST**; choosing a class immediately filters Students to only that class and auto-populates class Fee Structure dues, subjects, and max marks.
3. **Zero-Typing Smart Scan & Quick-Fill**:
   - **Auto-Fill from Roll No / QR ID Scan / Phone**: Entering a student Roll No or scanning their QR ID Card auto-fills every related form.
   - **Bulk CSV / Excel Drop-In Importer**: Paste rows directly from Excel or drop `.xlsx`/`.csv`/`.json` files with automatic column auto-mapping.
   - **Keyboard-First Rapid Fee & Attendance Mode**: Mark an entire class Present with 1 click and toggle only Absent/Leave students; press Enter in Fee Receipt to record payment, generate next auto-increment Receipt No, and print thermal/A4 receipt automatically.
4. **Auto Salary Increment Engine + Dynamic Percentage Lookup Matrix**:
   - Entering a teacher's base salary & increment % (or effective date) automatically computes the post-increment salary in live preview, applies annual/scheduled increments, and includes a **Multi-Percentage Random/Custom Calculator Table** (instantly inspect 5%, 10%, 15%, 20%, or any custom % of any entered figure—for fees, discounts, salaries, taxes, or commissions).
5. **Auto Swat Board Style DMC & Custom Template System**:
   - Automatically compile subject marks, totals, percentages, BISE Swat style grades, marks-in-words, pass/fail status, QR/biometric verification hash, and academic remarks into an official **BISE Swat style DMC**.
   - Support uploading a custom institutional letterhead/DMC background/watermark attachment so schools can customize the official certificate template in 1 click.
6. **Live Auto-Synced & Self-Healing Multi-Sheet Excel Workbook (`.xlsx`)**:
   - Export ALL database tables into separate sheets inside a single formatted `.xlsx` workbook (`Sheet 1: Students`, `Sheet 2: Admissions`, `Sheet 3: Attendance`, `Exams`, `Results`, `Payments`, `Staff`, `Staff Attendance`, `Timetable`, `Notices`, `Staff Tasks`, `Gate Logs`, `Classes`, `Fee Structure`, `Salary Increments`, `Biometric Profiles`, `Biometric Logs`, `Expenses`, `Summary`).
   - Whenever ANY record is added, updated, or deleted anywhere on the network, automatically rewrite the live `.xlsx` file on the server/Director PC (`exports/BFA_Academy_Database.xlsx` and `Documents/BFA Academy/BFA_Academy_Database.xlsx`).
   - **Self-Healing Auto-Recreation**: Before writing, check if the `.xlsx` file exists on disk; if someone deleted or moved it, **recreate the complete multi-sheet `.xlsx` file automatically on the next database change** and notify the Director.

============================================================
4. ESSENTIAL EXTRA MODULES (SO NOTHING IMPORTANT IS MISSING)
============================================================
Include all core academy modules plus high-impact features most ERPs miss:
1. **Year-End Session Promotion & Rollover Wizard**: 1-click promote an entire class (e.g., Class 5 -> Class 6) while archiving historical results/fees safely and issuing fresh admissions.
2. **Printable QR / Barcode Student & Staff ID Cards**: Auto-generated front/back ID cards using Student photos, Roll Nos, Guardian phone, and scannable verification QR codes that work with Attendance & Gate Security.
3. **Biometric & Gate Security Integration**: Support WebAuthn/Windows Hello + USB Fingerprint Pad enrollment and instant Check-In / Check-Out + Biometric Portal Login for Director, Staff, and Students, plus Visitor Gate Pass logs for Security Guards.
4. **Income, Expense & Daily Cash Closing Ledger**: Track daily fee collections minus academy expenses (salaries, utilities, stationery) with a Director **Daily Cash Closing Slip**.
5. **Automated Fee Defaulter & Low-Attendance Alert Engine**: Automatic Bell notifications + 1-click WhatsApp Roman-Urdu / English / Urdu parent messages for absentees, due fees, and exam DMCs.
6. **Dashboard Quick Actions + Interactive Date-at-a-Glance Analytics**: Quick Actions bar sitting directly above Year & Date at a Glance (Today, MTD, 30D, 3M, 6M, 1Y, Exact Date Picker, Yesterday Delta, Day-by-Day & Month-by-Month tables).
7. **Weekly Timetable Clash Detector**: Automatically blocks double-booking the same teacher or same class in the same day/period.
8. **Role-Adaptive Visual Design & Animations**: Distinct, attractive, smooth-animated color themes tailored per user after sign-in (Royal Executive for Director, Colorful Cosmic Explorer Studio for Students/Kids, Scholarly Sage for Teachers, Precision Cyan for Operators, Warm Amber for Class 4, High-Contrast Sentinel for Bodyguards). Never boring generic gray.
9. **Automatic Hourly Snapshots + Universal Backup & Restore**: Rolling restore points on the server PC + one-click restore from `.json`, `.xlsx`, `.xls`, `.csv`, or legacy `.html` backups without losing Director password/session state.

============================================================
5. OUTPUT REQUIREMENTS
============================================================
- Deliver complete, working, modular TypeScript/React + Node/Express + Electron source code with zero placeholder stubs.
- Write fast unit tests (`node:test`) covering authentication, permission filtering, unique roll numbers, salary % math, Swat DMC grading, timetable clash detection, and multi-sheet `.xlsx` generation/recreation.
- Verify everything compiles cleanly (`tsc --noEmit` and `vite build`) and test the real running app in a headless browser before finishing.
```
