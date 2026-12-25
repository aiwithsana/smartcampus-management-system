# BFA Academy Security Specification & Hardened Rules Audit (Phase 0)

## 1. Data Invariants
1. **Master Gate & School Membership**: Every sub-collection document under `/schools/{schoolId}/...` requires the parent `/schools/{schoolId}` to exist AND the requester to hold an active membership document at `/schools/{schoolId}/members/$(request.auth.uid)` (or be the verified global bootstrap Admin `manymadsanaullah@gmail.com`).
2. **No Public Self-Registration / Privilege Escalation**: Users CANNOT create or elevate their own `role`, `permissions`, `assignedClasses`, or `admins/{uid}` marker. Only an authenticated Admin (or bootstrap owner) can write `/schools/{schoolId}/members/{uid}` or `/schools/{schoolId}/invites/{inviteId}`. A pre-invited user may ONLY claim an invite matching their own verified email (`request.auth.token.email == invite.email && request.auth.token.email_verified == true`), and their newly created member document MUST copy the exact `role` and `assignedClasses` from that invite.
3. **Zero Plain-Text Credentials**: Neither `/users/{uid}` nor `/schools/{schoolId}/members/{uid}` accepts `password`, `passwordHash`, or `vaultCipher` keys in Firestore. Authentication is strictly delegated to Firebase Auth.
4. **Role Financial Isolation**: Teachers, Receptionists, Students, Class-4 Staff, and Bodyguards CANNOT read or write `/fees`, `/expenses`, or `/salaryRecords` unless explicitly authorized with `'fees'`/`'payroll'` in their `permissions` list (`admin`, `director`, `accountant`, `operator` have authorized access; students may read only their own fee receipts where `resource.data.studentId == member.studentId`).
5. **Teacher & Student Scope Isolation**:
   - Teachers can read/mark attendance, exams, and results ONLY for students/records in `member.assignedClasses` (validated via `resource.data.className in member.assignedClasses` on list/get/write).
   - Students can read ONLY their own student record, attendance, fees, and results (`studentId == member.studentId`).
6. **Immutable Ownership & Temporal Integrity**: `createdAt == request.time`, `createdBy == request.auth.uid`, `schoolId == pathSchoolId` on creation; `createdAt`, `createdBy`, `schoolId`, and `id` are immutable on updates; `updatedAt == request.time` and `updatedBy == request.auth.uid` on every update.
7. **PII Isolation**: `/users/{userId}` containing email & phone is readable ONLY by `request.auth.uid == userId` or verified Admin.

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unverified Email Admin Spoof**: Token has `email: "manymadsanaullah@gmail.com"` with `email_verified: false` attempting `setDoc` on `/schools/bfa-main`.
2. **Self-Assigned Admin Escalation**: Regular user creating `/admins/$(uid)` or updating `/schools/bfa-main/members/$(uid)` with `{ role: "admin" }`.
3. **Ghost Field / Shadow Update**: Authenticated user sending `{ ...validStudent, isVerified: true }` or `{ ...validFee, vaultCipher: "abc" }`.
4. **Cross-School Orphan Write**: Member of `school-A` attempting to create `/schools/school-B/students/STU-1` with `{ schoolId: "school-A" }`.
5. **Path ID Poisoning**: Request targeting `/schools/bfa-main/students/../../../evil_1500_char_id...`.
6. **Unbounded Array Resource Exhaustion**: Sending `assignedClasses` with > 80 items or `studentIds` with > 20 items (`Denial of Wallet`).
7. **Client Timestamp Forgery**: Creating a payment with `createdAt: Timestamp.fromDate(new Date('2020-01-01'))` instead of `serverTimestamp()`.
8. **Impersonated `createdBy` Spoof**: Teacher-A creating an attendance record with `createdBy: "teacher_B_uid"`.
9. **Teacher Unauthorized Financial Read**: Authenticated `teacher` calling `list` or `get` on `/schools/bfa-main/fees` or `/schools/bfa-main/expenses`.
10. **Student Reading Peer Data**: Authenticated `student` (`studentId: "STU-1"`) listing `/schools/bfa-main/results` without `where('studentId', '==', 'STU-1')` or getting `/schools/bfa-main/students/STU-2`.
11. **Terminal State Mutation**: Non-admin attempting to edit a `/fees/{feeId}` receipt after `status == "Paid"` or a `/gateLogs/{logId}` entry after `status == "Checked Out"`.
12. **Blanket User PII Scrape**: Teacher/Student calling `getDocs(collection(db, 'users'))` to enumerate staff emails/phones.
