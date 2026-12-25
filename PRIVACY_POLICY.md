# Privacy Policy — SmartCampus Management System

**Last Updated:** December 2026  
**Developer / Contact Email:** manymadsanaullah@gmail.com  
**Application Name:** SmartCampus Management System (`com.smartcampus.management`)

## 1. Overview
SmartCampus Management System is an offline-first educational management application for schools, colleges, and universities. We respect the privacy of students, parents, teachers, staff, and institution directors.

## 2. Data Storage & Architecture
- **Local / Offline Mode (Default):** Institutional records (student profiles, attendance, fee records, exam marks, and staff accounts) are stored locally on the institution's device or private local network server (`localStorage`, IndexedDB, and/or local SQLite/JSON storage controlled solely by the institution).
- **Optional Cloud Sync:** When an institution Director or Owner explicitly signs in with Firebase Cloud Sync, encrypted institutional workspace records are synchronized to their designated Firebase project strictly behind role-based authentication rules.
- **No Unsolicited Data Selling or Third-Party Tracking:** SmartCampus does **not** sell student or staff personal data, does **not** run hidden behavioral ad trackers across school data, and does **not** share student records with third-party data brokers.

## 3. Permissions Used (Android / Desktop / Web)
Depending on the features enabled by the institution Director, the app may request:
- **Camera / Storage / Photos (Optional):** Only used when capturing or uploading student profile photos, ID card portraits, or exporting/importing institutional `.json` / `.xlsx` backups.
- **Location / GPS (Optional):** Only used if the Director enables Campus Geofence Attendance / Staff Sign-In verification inside the institution boundary.
- **Biometrics / Fingerprint (Optional):** Handled strictly by the device's native WebAuthn / OS biometric prompt; biometric templates never leave the device.
- **Notifications (Optional):** Used for software update notices and optional parent absence alerts initiated by staff.

## 4. Children's & Student Data
SmartCampus is operated by school/college administrators and teachers to maintain official educational records. Student accounts cannot self-register on public portals; all accounts and permissions are provisioned and managed by authorized school staff or the Programmer administrator.

## 5. Data Retention, Export & Deletion
Institution Directors retain full control of their workspace data and can export full backups or delete student, staff, or workspace records directly inside the application at any time.

## 6. Contact
For privacy inquiries, data deletion requests, or store compliance verification, contact:  
**Email:** manymadsanaullah@gmail.com
