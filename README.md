![SmartCampus Management System](public/store-assets/feature-banner.png)

# SmartCampus Management System — School, College & University ERP

**SmartCampus Management System** (`com.smartcampus.management`) is an offline-ready, role-secured educational management platform built for **Schools**, **Colleges**, and **Universities**.

Manage student admissions, class & exam roll numbers, daily attendance, dynamic fee cards, academic results, staff payroll/records, and multi-campus Director governance across **Android phones, tablets, Windows/macOS/Linux PCs, and Web browsers** — with `$0` mandatory server fees.

---

## Key Features

- **All Education Levels Supported:** Dedicated modes for **School** (Pre-K to Class 12), **College** (Inter, Associate, BS), **University** (BS, MS/MPhil, PhD), or **All Levels**.
- **Student Admissions, IDs & Exam Roll Numbers:** Student profiles with photos, emergency contacts, promotion tracking, and auto-generated exam labels/roll numbers.
- **Daily Attendance & Parent Alerts:** Fast attendance marking for classes with absent/leave tracking and parent notification support.
- **Dynamic Fee Structure & Printable Fee Cards:** Custom fee columns, fee challans/receipts, pending dues analytics, and printable student fee cards.
- **Exams, Date Sheets & Mark Sheets:** Multi-subject score entry, automatic grading, and printable result cards.
- **Role-Scoped Portals:** Dedicated portals for **Director**, **Teacher**, **Student**, **Accountant/Staff**, plus an isolated **Programmer Governance Console** with 4-digit PIN auto-lock and per-campus update control.
- **Offline-First + Optional Cloud Sync:** Runs locally offline and on LAN without internet; optionally syncs across devices when signed in with Firebase.

---

## Screenshots

| Desktop Portal | Mobile View |
| --- | --- |
| ![Desktop Sign-In](public/store-assets/screenshot-desktop-login.png) | ![Mobile Sign-In](public/store-assets/screenshot-mobile-app.png) |

---

## Build & Run Locally

### Web / LAN Server
```bash
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:3000`.

### Build Android APK (Uptodown, Samsung Galaxy Store, Huawei AppGallery, Aptoide, Softonic)
On Windows, double-click:
```bat
scripts\Build-Android-APK.bat
```
Or push a version tag (for example `v1.0.0`) on GitHub to trigger **Actions -> Build Android APK & Windows Setup**, which builds your `.apk` and Windows `.exe` automatically.

### Build Desktop Installers (Windows / macOS / Linux)
```bash
npm run setup:win
npm run setup:mac
npm run setup:linux
```

---

## Security & Privacy
- Salted password hashing with role-based permissions and per-campus password isolation.
- Optional biometric fingerprint lock and 3-failed-attempt security alerts.
- Full Privacy Policy available in [PRIVACY_POLICY.md](PRIVACY_POLICY.md).
- Store submission & keyword guide available in [STORE_SUBMISSION_PACK.md](STORE_SUBMISSION_PACK.md).
