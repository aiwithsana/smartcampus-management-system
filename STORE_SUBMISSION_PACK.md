# SmartCampus — Uptodown, GitHub & Free App Store Upload Kit

Everything needed to upload **SmartCampus Management System** cleanly to **Uptodown**, **GitHub**, **Samsung Galaxy Store**, **Huawei AppGallery**, **Aptoide**, and **Softonic** — plus honest best practices to maximize visibility and ranking.

---

## 1. Honest Truth About Ranking at the Top
No software change can automatically force a store to pin an app at #1. App stores rank listings based on:
1. **Verified Store Listing Completeness** (clean signed APK, crisp 512x512 icon, 1024x500 / 16:9 banner, 3+ screenshots, clear Privacy Policy).
2. **Exact Search Keyword Match** in the Title, Short Description, Full Description, and Tags.
3. **Regular Updates & Changelog Quality** (new versions show up in *"Updated Recently"* feeds on Uptodown & GitHub).
4. **Downloads, Positive Reviews, and Low Crash / Uninstall Rates**.

This pack optimizes everything you *can* control.

---

## 2. Included Assets Ready to Upload (`public/store-assets/` & `public/`)

| Asset | File Path | Where to Upload |
| --- | --- | --- |
| **App Icon (512x512 PNG)** | `public/pwa-512x512.png` | Uptodown, Galaxy Store, AppGallery, Aptoide, Softonic |
| **Feature Banner (16:9 PNG)** | `public/store-assets/feature-banner.png` | Uptodown Feature Image, GitHub Social Preview, AppGallery |
| **Desktop Portal Screenshot** | `public/store-assets/screenshot-desktop-login.png` | Uptodown, Softonic, GitHub README |
| **Desktop Admin Screenshot** | `public/store-assets/screenshot-desktop-dashboard.png` | Uptodown, Softonic, Store Galleries |
| **Mobile App Screenshot** | `public/store-assets/screenshot-mobile-app.png` | Uptodown, Galaxy Store, AppGallery, Aptoide |
| **Privacy Policy** | `PRIVACY_POLICY.md` | Required URL on Uptodown, Galaxy Store, AppGallery |
| **GitHub Automated APK + EXE Workflow** | `.github/workflows/build-release.yml` | Builds Android `.apk` & Windows `.exe` on GitHub |

---

## 3. Copy-Paste Listing Text for Uptodown & App Stores

### App Name (30–50 chars)
```
SmartCampus: School & Campus ERP
```
*(Alternative if full title is preferred: `SmartCampus Management System`)*

### Package ID / Bundle ID
```
com.smartcampus.management
```

### Category & Subcategory
- **Primary Category:** Education
- **Secondary / Productivity Tag:** Business / Productivity / School Management
- **Age Rating:** Everyone / 4+ / PEGI 3
- **Content Rating:** Free Educational Software (Optional Institutional License)

### Short Description (Under 80 Characters — Exact Keyword Match)
```
Offline School, College & University ERP: attendance, fees, exams & portals.
```

### Long Description (ASO Keyword-Optimized — Copy & Paste)
```
SmartCampus Management System is a fast, offline-first educational ERP built for Schools, Colleges, and Universities. Manage admissions, student profiles, attendance, fee cards, exam roll numbers, and multi-campus staff portals from one clean app on Android phones, tablets, and PCs.

KEY FEATURES FOR SCHOOLS, COLLEGES & UNIVERSITIES:
• Multi-Level Support: Switch or lock campuses to School (up to Class 12), College (Inter/Associate/BS), University (BS/MS/PhD), or All Levels.
• Admissions & Student IDs: Full student directories with photos, parent contacts, class assignments, and printable student IDs.
• Smart Exam Labels & Roll Numbers: Generate exam roll numbers, seating labels, subject marks, and result cards effortlessly.
• Daily Attendance & Parent Alerts: Mark class attendance in seconds and review absent/leave summaries by date.
• Dynamic Fee Management & Receipts: Customize fee columns, collect fees, track pending dues, and print clean student fee cards.
• Role-Based Portals: Separate sign-in portals for Directors, Teachers, Students, and Staff with strong password protection.
• Offline-First Reliability: Keep working even without internet; optionally enable cloud sync across devices.
• Multi-Device Ready: Designed for mobile phones, tablets, Chromebooks, and Windows/Mac/Linux desktops.

WHY INSTITUTIONS CHOOSE SMARTCAMPUS:
✓ Zero mandatory server subscription to start
✓ Fast instant startup and clean distraction-free layout
✓ Export and restore full institutional backups anytime
✓ Built-in security alerts and per-campus update permission controls

Download SmartCampus today to organize admissions, fees, attendance, and exams in one unified campus app.
```

### Best Search Keywords / Tags (For Uptodown, Galaxy Store & GitHub Topics)
```
school management app, student attendance tracker, school fee management, college erp, university management system, exam result generator, offline school software, student records app, teacher portal, campus erp, smartcampus
```

### GitHub Repository Topics (Add in GitHub Repo Settings -> Topics)
```
school-management-system, campus-erp, education, android-apk, electron-app, capacitor, react, typescript, offline-first, student-management
```

### Changelog for v1.0.0
```
• Initial release of SmartCampus Management System (School, College & University ERP)
• Added Education Level filtering (All Levels, School, College, University)
• Added Student Admissions, Exam Roll Number Labels, Attendance, Results & Printable Fee Cards
• Added Role-Scoped Director, Teacher, Student & Staff Portals with offline storage & backup restore
```

---

## 4. Step-by-Step Checklist: GitHub -> APK -> Uptodown

### Step A: Push Clean Code to GitHub
1. Click the **GitHub** button shown in chat (or AI Studio toolbar) and push this repository to your GitHub account.
2. In your GitHub repo **Settings -> General -> Social preview**, upload `public/store-assets/feature-banner.png`.
3. Add the **GitHub Topics** listed above so developers & schools find your repository on GitHub Search.

### Step B: Get Your Signed Release `.apk`
- **Option 1 (On Windows PC — Recommended for Store Keys):**
  1. Run `scripts\Build-Android-APK.bat`.
  2. In Android Studio click **Build -> Generate Signed Bundle / APK -> APK**, create/save your `.jks` keystore safely, and build `app-release.apk`.
- **Option 2 (Free Cloud Build via GitHub Actions):**
  1. In GitHub Repo **Settings -> Secrets and variables -> Actions**, optionally add your keystore secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASS`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASS`.
  2. Push a tag like `v1.0.0` (or open **Actions -> Build Android APK & Windows Setup -> Run workflow**).
  3. Download the built `.apk` and Windows `.exe` from **GitHub Releases / Artifacts**.

### Step C: Upload to Uptodown Developers Console (`https://developers.uptodown.com`)
1. Sign up for a free Uptodown Developer account.
2. Click **Upload App / Add New App** and select category **Education**.
3. Upload your **signed release `.apk`** (Uptodown checks digital signatures before publishing).
4. Upload `public/pwa-512x512.png` as the icon, `public/store-assets/feature-banner.png` as the banner, and screenshots from `public/store-assets/`.
5. Paste the **Short Description**, **Long Description**, **Tags**, and link your GitHub `PRIVACY_POLICY.md` URL (e.g., `https://github.com/<your-username>/<your-repo>/blob/main/PRIVACY_POLICY.md`).
6. Publish regular improvements (`v1.0.1`, `v1.0.2`, etc.) with clean changelogs so Uptodown marks your app as **Actively Maintained**.
