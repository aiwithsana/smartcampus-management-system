# Full PC Installer Setup — SmartCampus Management System

This project includes a complete Desktop Installer pipeline (`electron-builder.yml`, `electron/main.cjs`, `electron/preload.cjs`) that packages **every single module** of SmartCampus into an installable offline + LAN PC application:

- Dashboard with Quick Actions & Year/Date Analytics
- Role-based themes (Director, Teacher, Student/Kid, Operator, Class 4, Bodyguard)
- Students (strictly unique roll numbers + photos + Student 360° profile)
- Grade-first Admissions (select Class/Grade first, filters student dropdown)
- Attendance, Exams & Results, Auto Swat Board DMCs (plus custom attachment template)
- Biometric Verification System (Director, Staff, Students) & Quick Sign-In
- Teacher Salary Increment Calculator & Dynamic Percentage Lookup Table
- Fees, Dynamic Fee Columns, Printable Receipts & Fee Cards
- Staff & Attendance, Weekly Timetable with clash detection, Notice Board, Staff & Duty Portal
- Live Auto-Synced & Auto-Recreated Multi-Sheet Excel (`Documents/BFA Academy/BFA_Academy_Database.xlsx`)
- Persistent **Forgot Password? Reset or Recover** button on the login screen
- Built-in LAN Server (port `3000` by default) so other devices on the same Wi-Fi/LAN can also connect

---

## Option A — Build the Full Windows Setup `.exe` (1 Click)

1. Make sure **Node.js LTS** is installed on your Windows PC and you **extracted the full ZIP folder** first (do not run `.bat` directly inside a `.zip` preview).
2. Double-click **`scripts\Build-Windows-Setup.bat`** (the window stays open with `pause` even if anything fails).
3. It automatically reuses the local `node_modules\electron\dist` runtime (skipping the 120MB re-download that caused timeouts), retries via a fast mirror if needed, and creates **`release\SmartCampus-Setup-1.0.0.exe`**, a full Windows Setup Wizard with:
   - Custom installation directory chooser
   - **Desktop Shortcut** & **Start Menu** entry
   - Windows Uninstaller
4. If NSIS installer tools cannot be downloaded on a restricted/offline network, it automatically builds **`release\win-unpacked\SmartCampus.exe`** as an instant zero-install desktop app.

## Option B — Instant 1-Click PC App Launcher (Zero Electron Download Needed)

If you want to run immediately on Windows without downloading Electron/NSIS (~150MB):
1. Double-click **`scripts\Launch-BFA-Academy-PC.bat`**.
2. It opens SmartCampus in a dedicated standalone PC app window (Edge/Chrome App mode) AND starts the LAN server on port `3000` with automatic multi-sheet Excel sync (`exports\BFA_Academy_Database.xlsx`).

## Option C — Build on macOS or Linux

```bash
chmod +x scripts/Build-Unix-Setup.sh
./scripts/Build-Unix-Setup.sh
```

---

## Option D — Update Software & Send Notifications After Changing Code (1 Click)

Whenever you make changes in AI Studio and download the new ZIP folder:

1. Extract the full ZIP folder.
2. **Windows:** Double-click **`scripts\Create-Update-Notification.bat`** (or run `npm run update:notify` on any OS / `scripts/Create-Update-Notification.sh` on macOS/Linux).
   - It automatically builds the new app bundle (`dist\`), stages the new code (`pending-dist\`), and writes `pending-update.json` into **`%LOCALAPPDATA%\BFA Academy`**, **`%APPDATA%\BFA Academy`**, `updates\latest-update.json`, `exports\pending-update.json`, and `Documents\BFA Academy` (skipping `Documents` safely if Windows OneDrive or Controlled Folder Access blocks it).
   - Press **Enter** to accept smart defaults, or enter your own Version, Title, Summary, and Change Details.
   - At the end, choose:
     - **`[1]`** Open/restart your installed app and approve the update in **Programmer Console** (default for future updates).
     - **`[2]`** Rebuild the full Windows `.exe` installer via `scripts\Build-Windows-Setup.bat` (**do this once** if you currently have an older `.exe` installed that predates hot-swap updates).
3. Open your installed **SmartCampus** app on your laptop and go to the **Programmer Console**.
   - The new update appears automatically under **One-Click Update Package & Online Broadcast** with a **NEW CODE READY** badge (or click **Import Update .json** to pick `updates\latest-update.json`).
4. Enter your **Programmer Password** and click **Approve & Broadcast Online**.
   - Your laptop app activates the newly staged code (`active-dist\`) right after your Programmer Password is verified and shows a **Restart App Now** button to load the updated software immediately.
   - **Online devices** connected to the internet receive the update notification automatically via Cloud Sync (requires signing in with the owner Google account while online).
   - **Offline / LAN devices** connected to your laptop Wi-Fi hotspot receive the notification directly from your laptop server.
   - Directors marked **Updates: Paid ✓** can accept the update directly; all other Directors keep working on their previous version until you enter your Programmer Password or unlock Paid Updates.
