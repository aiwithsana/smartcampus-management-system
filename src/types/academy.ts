export type UserRole =
  | 'admin'
  | 'director'
  | 'teacher'
  | 'accountant'
  | 'receptionist'
  | 'operator'
  | 'student'
  | 'class4'
  | 'bodyguard';

export type InstitutionLevel = 'school' | 'college' | 'university' | 'all';

export type SectionId =
  | 'dashboard'
  | 'studentPortal'
  | 'staffPortal'
  | 'students'
  | 'admissions'
  | 'attendance'
  | 'exams'
  | 'results'
  | 'fees'
  | 'staff'
  | 'timetable'
  | 'notices'
  | 'academicsHub'
  | 'payroll'
  | 'biometric'
  | 'campus3d'
  | 'campusMap'
  | 'schoolAssistant'
  | 'paidSuite'
  | 'userManagement'
  | 'dataSettings'
  | 'programmer';

export interface UserAccount {
  id: string;
  username: string;
  salt: string;
  passwordHash: string;
  hashIterations?: number;
  /** Encrypted copy readable ONLY by an authenticated Director holding the Vault Key */
  vaultCipher?: string;
  passwordUpdatedAt?: string;
  mustChangePassword?: boolean;
  linkedStaffId?: string;
  uid?: string;
  email?: string;
  schoolId?: string;
  permissions?: string[];
  role: UserRole;
  name: string;
  phone?: string;
  studentId?: string;
  classes?: string[];
  periods?: string;
  designation?: string;
  shift?: string;
  active: boolean;
  createdAt: string;
  customFields?: CustomFieldsMap;
}

export interface SecurityEvent {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole | 'guest';
  action: string;
  target?: string;
  status: 'success' | 'warning' | 'blocked';
}

export interface RoleConnectionCredential {
  salt: string;
  hash: string;
  hashIterations?: number;
  /** Encrypted with Director Vault Key so Director can view & copy to share offline */
  vaultCipher?: string;
  updatedAt: string;
}

export interface CampusAreaLockConfig {
  enabled: boolean;
  lat: number;
  lng: number;
  radiusMeters: number;
  label?: string;
}

export interface DirectorVaultFolderMeta {
  enabled: boolean;
  folderLabel?: string;
  serverFolderPath?: string;
  browserFolderName?: string;
  readOnlyGuard?: boolean;
  lastVaultSyncAt?: number | string;
  lastVaultSha256?: string;
  workbookFileName?: string;
  portalFileName?: string;
}

export interface SecurityConfig {
  directorRegistered: boolean;
  academyName: string;
  institutionLevel?: InstitutionLevel;
  vaultSalt: string;
  autoLockMinutes: number;
  maxFailedAttempts: number;
  opEdit?: boolean;
  directorDesktopOnly?: boolean;
  requireConnectionPassword?: boolean;
  roleConnectionPasswords?: Partial<Record<UserRole, RoleConnectionCredential>>;
  campusAreaLock?: CampusAreaLockConfig;
  hiddenSections?: SectionId[];
  displayDefaultsV2Applied?: boolean;
  hideEducationLevels?: boolean;
  recoveryKeyHash?: string;
  recoveryKeySalt?: string;
  otpMeta?: {
    maskedPhone?: string;
    ntfyEnabled?: boolean;
    telegramEnabled?: boolean;
    totpEnabled?: boolean;
    updatedAt?: string;
  };
  directorVaultMeta?: DirectorVaultFolderMeta;
  hasOnlineAccount?: boolean;
  cloudSchoolId?: string;
  lastSyncedAt?: number;
}

export interface WorkspaceSummary {
  id: string;
  academyName: string;
  institutionLevel?: InstitutionLevel;
  directorName: string;
  directorUsername: string;
  studentCount: number;
  disabled?: boolean;
  locked?: boolean;
  hasOnlineAccount?: boolean;
  cloudSchoolId?: string;
  accountMode?: 'online' | 'offline';
}

export interface Student {
  id: string;
  rollNo: string;
  name: string;
  guardian: string;
  className: string;
  phone: string;
  dob: string;
  date: string;
  gender: string;
  status: 'Active' | 'Inactive';
  address: string;
  photo?: string;
  lastPromotedAt?: string;
  academicYear?: string;
  promotedFromClass?: string;
  promotionHold?: {
    held: boolean;
    reason: 'failed_exam' | 'low_attendance' | 'fee_dues' | 'manual_hold';
    note?: string;
  };
  customFields?: CustomFieldsMap;
}

export interface Admission {
  id: string;
  studentId: string;
  date: string;
  className: string;
  year: string;
  fee: number;
  totalFee: number;
  status: 'Enrolled' | 'Pending' | 'Withdrawn' | (string & {});
  auto?: boolean;
  customFields?: CustomFieldsMap;
}

export type AttendanceStatus = 'Present' | 'Absent' | 'Leave' | (string & {});

export interface AttendanceRecord {
  id: string;
  studentId: string;
  className: string;
  date: string;
  status: AttendanceStatus;
  customFields?: CustomFieldsMap;
}

export interface ExamSubject {
  subject: string;
  marks: number;
}

export interface Exam {
  id: string;
  name: string;
  className: string;
  subject: string;
  subjects: ExamSubject[];
  date: string;
  totalMarks: number;
  status: 'Scheduled' | 'Completed' | 'Cancelled' | (string & {});
  customFields?: CustomFieldsMap;
}

export interface ResultSubjectMark {
  subject: string;
  maxMarks: number;
  marks: number;
}

export interface ResultRecord {
  id: string;
  studentId: string;
  examId: string;
  subjectMarks: ResultSubjectMark[];
  marks: number;
  totalMarks: number;
  grade?: string;
  date: string;
  customFields?: CustomFieldsMap;
}

export interface FeePayment {
  id: string;
  receiptNo: string;
  studentId: string;
  type: string;
  totalFee?: number | '';
  amount: number;
  date: string;
  method: string;
  status: 'Paid' | 'Pending' | 'Partial' | (string & {});
  notes: string;
  customFields?: CustomFieldsMap;
}

export type FeeColumnMode = 'total' | 'optional' | 'info';

export interface FeeColumn {
  key: string;
  label: string;
  mode?: FeeColumnMode;
}

export interface FeeStructureRow {
  name: string;
  [colKey: string]: string | number;
}

export type StaffRoleType =
  | 'Teacher'
  | 'Class IV'
  | 'Security Guard'
  | 'Office Staff'
  | 'Driver'
  | 'Other'
  | (string & {});

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRoleType;
  phone: string;
  cnic: string;
  joinDate: string;
  shift: 'Morning' | 'Evening' | 'Full day' | 'Night' | (string & {});
  duty: string;
  subjects: string;
  salary: number;
  status: 'Active' | 'Inactive' | (string & {});
  address: string;
  customFields?: CustomFieldsMap;
}

export type StaffAttendanceStatus = 'Present' | 'Absent' | 'Leave' | 'Late' | (string & {});

export interface StaffAttendanceRecord {
  id: string;
  staffId: string;
  date: string;
  status: StaffAttendanceStatus;
  note?: string;
  customFields?: CustomFieldsMap;
}

export type TimetableDay = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';

export type TimetableSlotType = 'class' | 'break' | 'assembly' | 'activity' | 'other' | (string & {});

export interface TimetablePeriodDef {
  key: string;
  order: number;
  label: string;
  start?: string;
  end?: string;
  defaultType?: TimetableSlotType;
}

export interface TimetableEntry {
  id: string;
  day: TimetableDay;
  period: number;
  periodKey?: string;
  periodLabel?: string;
  className: string;
  subject: string;
  entryType?: TimetableSlotType;
  teacherId?: string;
  teacherName: string;
  start?: string;
  end?: string;
  notes?: string;
  customFields?: CustomFieldsMap;
}

export interface Notice {
  id: string;
  title: string;
  target: 'all' | 'teacher' | 'student' | 'class4' | 'bodyguard' | 'staff' | string;
  message: string;
  date: string;
  author: string;
  customFields?: CustomFieldsMap;
}

export interface StaffTask {
  id: string;
  assignedToId: string;
  title: string;
  area: string;
  dueDate: string;
  status: 'Pending' | 'In Progress' | 'Completed' | (string & {});
  notes?: string;
  customFields?: CustomFieldsMap;
}

export interface GateLog {
  id: string;
  guardId: string;
  guardName: string;
  visitorName: string;
  phone: string;
  purpose: string;
  gate: string;
  date: string;
  timeIn: string;
  timeOut?: string;
  status: 'Inside' | 'Checked Out' | (string & {});
  customFields?: CustomFieldsMap;
}

export interface RestorePoint {
  id: string;
  label: string;
  createdAt: number;
  snapshot: string;
}

export interface AutoSettings {
  admit: boolean;
  sync: boolean;
  cc: string;
  lang: 'rur' | 'en' | 'ur';
  remindDays: number;
  autoSnapHours?: number;
  schedSnapId?: string;
  schedRestoreAt?: number;
  lastBackupAt?: number;
  autoExcelSync?: boolean;
  lastExcelSyncAt?: number;
  lastExcelRecreatedAt?: number;
}

export interface BfaDesktopBridge {
  isDesktop: boolean;
  writeLiveExcel: (base64: string, fileName?: string) => Promise<{ ok: boolean; path: string; recreated: boolean }>;
  openExcelFolder: () => Promise<{ ok: boolean; path?: string }>;
  getPlatformInfo: () => Promise<{ platform: string; exportsDir: string }>;
  getLanInfo?: () => Promise<{ port: number; urls: string[] }>;
  openHotspotSettings?: () => Promise<{ ok: boolean; message: string }>;
  allowFirewallPort?: () => Promise<{ ok: boolean; port: number; message: string }>;
  chooseVaultFolder?: () => Promise<{ ok: boolean; path?: string; cancelled?: boolean; error?: string }>;
  getVaultFolder?: () => Promise<{ ok: boolean; path: string | null }>;
  writeEncryptedVault?: (opts: {
    folderPath?: string;
    xlsxBase64: string;
    portalHtml: string;
    readOnlyGuard?: boolean;
  }) => Promise<{ ok: boolean; xlsxPath?: string; portalPath?: string; sha256?: string; error?: string }>;
  openFolderPath?: (targetPath: string) => Promise<{ ok: boolean; path?: string }>;
  restartApp?: () => Promise<{ ok: boolean; error?: string }>;
  minimizeWindow?: () => Promise<{ ok: boolean }>;
  toggleMaximizeWindow?: () => Promise<{ ok: boolean; maximized?: boolean }>;
  closeWindow?: () => Promise<{ ok: boolean }>;
  isWindowMaximized?: () => Promise<boolean>;
}

declare global {
  interface Window {
    bfaDesktop?: BfaDesktopBridge;
  }
}

export interface BiometricProfile {
  id: string;
  entityType: 'director' | 'staff' | 'student';
  entityId: string; // UserAccount.id or Student.id
  userId?: string; // Linked login account if available
  displayName: string;
  roleLabel: string;
  credentialId: string;
  templateHash: string;
  method: 'webauthn' | 'fingerprint-pad';
  enrolledAt: string;
}

export interface BiometricLog {
  id: string;
  profileId: string;
  entityType: 'director' | 'staff' | 'student';
  entityId: string;
  displayName: string;
  roleLabel: string;
  date: string;
  time: string;
  action: 'Check In' | 'Check Out' | 'Portal Login';
  method: 'webauthn' | 'fingerprint-pad';
  status: 'Verified' | 'Rejected';
}

export interface TeacherSalaryRecord {
  id: string;
  userId?: string;
  staffName: string;
  roleLabel: string;
  baseSalary: number;
  incrementPct: number;
  incrementAmount: number;
  newSalary: number;
  effectiveDate: string;
  notes?: string;
  customFields?: CustomFieldsMap;
}

export interface DmcTemplateConfig {
  styleMode: 'swat-board' | 'custom-attachment';
  boardTitle: string;
  boardSubtitle: string;
  sessionLabel: string;
  examControllerTitle: string;
  principalTitle: string;
  accentColor: string;
  showWatermark: boolean;
  customHeaderImage?: string;
  customBackgroundImage?: string;
  customWatermarkImage?: string;
  customSignatureImage?: string;
  customCssNote?: string;
}

export interface FeeCardTemplateConfig {
  styleMode: 'classic-card' | 'custom-attachment';
  headerTitle: string;
  subtitle: string;
  accentColor: string;
  showWatermark: boolean;
  customHeaderImage?: string;
  customBackgroundImage?: string;
  customWatermarkImage?: string;
  customSignatureImage?: string;
  footerNote?: string;
}

export interface SavedDocumentTemplate {
  id: string;
  kind: 'dmc' | 'feeCard';
  name: string;
  createdAt: string;
  updatedAt: string;
  dmcConfig?: DmcTemplateConfig;
  feeCardConfig?: FeeCardTemplateConfig;
}

export interface BiometricVerificationProof {
  credentialId: string;
  templateHash: string;
  method: 'webauthn' | 'fingerprint-pad';
  signature?: string;
  challenge?: string;
}

export interface ProgrammerDeviceRecord {
  deviceId: string;
  label: string;
  addedAt: string;
}

export interface DirectorOtpTicketPublic {
  id: string;
  workspaceId: string;
  academyName: string;
  directorName: string;
  directorUsername: string;
  maskedPhone?: string;
  status: 'pending' | 'used' | 'expired';
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
  otpPreview?: string;
}

export interface SecurityAlertRecord {
  id: string;
  kind: 'wrong-password-3x' | 'director-otp-request' | 'programmer-otp' | 'device-unlock' | 'phone-change-request';
  message: string;
  targetLabel?: string;
  phoneMasked?: string;
  deliveryChannel: string;
  delivered: boolean;
  createdAt: number;
}

export interface SoftwareUpdateRelease {
  id: string;
  version: string;
  date: string;
  title: string;
  featureKey: string;
  summary: string;
  details: string[];
  releasedAt: number;
  sourceHash?: string;
  changedFiles?: string[];
}

export interface AcceptedUpdateRecord {
  updateId: string;
  version: string;
  title: string;
  featureKey: string;
  date: string;
  acceptedAt: string;
  acceptedBy?: 'programmer-password' | 'updates-allowed' | 'director-password';
}

export interface ProgrammerStatusPublic {
  initialized: boolean;
  ownerEmailRequired: string;
  isAuthorizedDevice: boolean;
  allowAnyDevicePasswordLogin?: boolean;
  ownerEmailVerifiedAt?: string;
  deviceId: string;
  ownerDeviceLabel?: string;
  maskedPhone?: string;
  ntfyEnabled?: boolean;
  telegramEnabled?: boolean;
  hasBiometric?: boolean;
  biometricProfile?: BiometricProfile | null;
  hasQuickPin?: boolean;
  pinUpdatedAt?: string;
  disabledWorkspaceIds: Record<string, boolean>;
  updateAllowedWorkspaceIds: Record<string, boolean>;
  lockedWorkspaces: Record<string, { lockedAt: number; lockedUntil: number; ticketId: string; reason: string }>;
  updates: SoftwareUpdateRelease[];
  workspaceAcceptedUpdates: Record<string, AcceptedUpdateRecord[]>;
}

export interface GlobalWorkspaceCampusMetric {
  workspaceId: string;
  academyName: string;
  institutionLevel: InstitutionLevel;
  directorName: string;
  directorUsername: string;
  totalStudents: number;
  activeStudents: number;
  todayFeesCollected: number;
  yearlyFeesCollected: number;
  yearlyExpenses: number;
  yearlyNetBalance: number;
  pendingDues: number;
  disabled: boolean;
  updatesAllowed: boolean;
  installedUpdatesCount?: number;
  locked: boolean;
  hasStoredPassword?: boolean;
  hasOnlineAccount?: boolean;
  cloudSchoolId?: string;
  accountMode?: 'online' | 'offline';
}

export interface GlobalWorkspaceAnalytics {
  year: number;
  todayDate: string;
  totalWorkspaces: number;
  totalStudents: number;
  todayFeesCollected: number;
  yearlyFeesCollected: number;
  yearlyExpenses: number;
  yearlyNetBalance: number;
  totalPendingDues: number;
  campuses: GlobalWorkspaceCampusMetric[];
}

export interface ParentAlertBatchRecipient {
  studentId: string;
  rollNo: string;
  studentName: string;
  guardianName: string;
  className: string;
  phone: string;
  status: 'Absent' | 'Leave';
  message: string;
}

export interface ParentAlertBatchResult {
  ok: boolean;
  date: string;
  totalQueued: number;
  ntfySent: boolean;
  telegramSent: boolean;
  channelSummary: string;
  batchId: string;
  costUsd: 0;
}

export interface ExpenseRecord {
  id: string;
  title: string;
  category: string;
  amount: number;
  date: string;
  method?: string;
  vendor?: string;
  notes?: string;
  status: 'Approved' | 'Pending' | (string & {});
  customFields?: CustomFieldsMap;
}

export interface GuardianRecord {
  id: string;
  name: string;
  relation?: string;
  phone?: string;
  cnic?: string;
  address?: string;
  studentIds: string[];
  customFields?: CustomFieldsMap;
}

export interface SubjectRecord {
  id: string;
  name: string;
  code?: string;
  className: string;
  teacherId?: string;
  maxMarks?: number;
  customFields?: CustomFieldsMap;
}

export interface StaffInviteRecord {
  id: string;
  schoolId: string;
  email: string;
  username?: string;
  name: string;
  role: UserRole;
  assignedClasses?: string[];
  studentId?: string;
  permissions?: string[];
  status: 'pending' | 'claimed' | 'revoked';
  claimedByUid?: string;
}

export interface AcademyDB {
  students: Student[];
  admissions: Admission[];
  attendance: AttendanceRecord[];
  exams: Exam[];
  results: ResultRecord[];
  fees: FeePayment[];
  expenses?: ExpenseRecord[];
  guardians?: GuardianRecord[];
  subjects?: SubjectRecord[];
  staff: StaffMember[];
  staffAttendance: StaffAttendanceRecord[];
  timetable: TimetableEntry[];
  classes: string[];
  feeStructureColumns: FeeColumn[];
  feeStructures: FeeStructureRow[];
  feeTypes: string[];
  users: UserAccount[];
  notices: Notice[];
  staffTasks: StaffTask[];
  gateLogs: GateLog[];
  restorePoints: RestorePoint[];
  autoSettings: AutoSettings;
  securityConfig: SecurityConfig;
  securityLogs: SecurityEvent[];
  biometricProfiles: BiometricProfile[];
  biometricLogs: BiometricLog[];
  salaryRecords: TeacherSalaryRecord[];
  dmcConfig: DmcTemplateConfig;
  feeCardConfig?: FeeCardTemplateConfig;
  savedDocTemplates?: SavedDocumentTemplate[];
  activeDmcTemplateId?: string;
  activeFeeCardTemplateId?: string;
  acceptedUpdateIds?: string[];
  acceptedUpdateHistory?: AcceptedUpdateRecord[];
  editionConfig?: EditionConfig;
  lastAutoPromotionYear?: string;
  promotionHistory?: PromotionHistoryEntry[];
  homeworkAssignments?: HomeworkAssignment[];
  libraryBooks?: LibraryBook[];
  libraryIssues?: LibraryIssue[];
  behaviorNotes?: BehaviorNote[];
  academicEvents?: AcademicEvent[];
  issuedCertificates?: IssuedCertificate[];
  syllabusUnits?: SyllabusUnit[];
  transportRoutes?: TransportRoute[];
  hostelRooms?: HostelRoom[];
  onlinePaymentLinks?: OnlinePaymentLink[];
  timetablePeriods?: TimetablePeriodDef[];
  customFieldSchemas?: Partial<Record<TableSchemaKey, DynamicFieldDefinition[]>>;
  customListOptions?: Record<string, string[]>;
}

export type DynamicFieldType =
  | 'text'
  | 'number'
  | 'currency'
  | 'date'
  | 'time'
  | 'select'
  | 'checkbox'
  | 'textarea'
  | 'email'
  | 'tel'
  | 'url';

export type DynamicFieldValue = string | number | boolean;

export type CustomFieldsMap = Record<string, DynamicFieldValue>;

export type TableSchemaKey =
  | 'students'
  | 'admissions'
  | 'attendance'
  | 'fees'
  | 'expenses'
  | 'feeStructures'
  | 'exams'
  | 'results'
  | 'staff'
  | 'staffAttendance'
  | 'timetable'
  | 'notices'
  | 'staffTasks'
  | 'gateLogs'
  | 'users'
  | 'salaryRecords'
  | 'homeworkAssignments'
  | 'syllabusUnits'
  | 'libraryBooks'
  | 'libraryIssues'
  | 'behaviorNotes'
  | 'academicEvents'
  | 'issuedCertificates'
  | 'transportRoutes'
  | 'hostelRooms'
  | 'onlinePaymentLinks';

export interface DynamicFieldDefinition {
  key: string;
  label: string;
  type: DynamicFieldType;
  options?: string[];
  required?: boolean;
  defaultValue?: string;
  placeholder?: string;
  showInForm?: boolean;
  showInTable?: boolean;
}

export type EditionMode = 'free' | 'paid';

export interface PaidApiCredentials {
  licenseKey?: string;
  paymentGatewayKey?: string;
  paymentProvider?: 'Stripe' | 'JazzCash' | 'EasyPaisa' | 'Razorpay' | '';
  smsGatewayApiKey?: string;
  whatsappCloudToken?: string;
  customApiEndpoint?: string;
}

export interface EditionConfig {
  mode: EditionMode;
  autoHidePaidInFree: boolean;
  activatedAt?: string;
  apiCredentials?: PaidApiCredentials;
}

export interface PromotionHistoryEntry {
  id: string;
  studentId: string;
  studentName: string;
  fromClass: string;
  toClass: string;
  academicYear: string;
  promotedAt: string;
  mode: 'auto-1year' | 'manual';
  retainedReason?: string;
}

export interface HomeworkAssignment {
  id: string;
  title: string;
  className: string;
  subject: string;
  dueDate: string;
  maxPoints: number;
  description: string;
  status: 'Active' | 'Closed' | (string & {});
  teacherName: string;
  submittedStudentIds: string[];
  createdAt: string;
  customFields?: CustomFieldsMap;
}

export interface LibraryBook {
  id: string;
  isbn: string;
  title: string;
  author: string;
  category: string;
  totalCopies: number;
  availableCopies: number;
  customFields?: CustomFieldsMap;
}

export interface LibraryIssue {
  id: string;
  bookId: string;
  bookTitle: string;
  studentId: string;
  studentName: string;
  className: string;
  issuedDate: string;
  dueDate: string;
  returnedDate?: string;
  status: 'Issued' | 'Returned' | (string & {});
  customFields?: CustomFieldsMap;
}

export interface BehaviorNote {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  date: string;
  kind: 'Merit' | 'Warning' | 'Counseling' | (string & {});
  points: number;
  title: string;
  notes: string;
  recordedBy: string;
  customFields?: CustomFieldsMap;
}

export interface AcademicEvent {
  id: string;
  title: string;
  date: string;
  category: 'Exam' | 'Holiday' | 'PTM' | 'Sports' | 'Ceremony' | (string & {});
  audience: 'All' | 'Teachers' | 'Students' | 'Parents' | (string & {});
  description?: string;
  customFields?: CustomFieldsMap;
}

export interface IssuedCertificate {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  certType:
    | 'Character Certificate'
    | 'Transfer / Leaving Certificate'
    | 'Honor Roll Certificate'
    | 'Bonafide Student Certificate'
    | (string & {});
  issueDate: string;
  serialNo: string;
  remarks: string;
  customFields?: CustomFieldsMap;
}

export interface SyllabusUnit {
  id: string;
  className: string;
  subject: string;
  unitTitle: string;
  chapters: string;
  targetDate: string;
  completedPct: number;
  status: 'Not Started' | 'In Progress' | 'Completed' | (string & {});
  teacherName: string;
  updatedAt: string;
  customFields?: CustomFieldsMap;
}

export interface TransportRoute {
  id: string;
  routeName: string;
  vehicleNo: string;
  driverName: string;
  driverPhone: string;
  stops: string;
  monthlyFee: number;
  assignedStudentIds: string[];
  gpsStatus: 'On Route' | 'At Campus' | 'Maintenance' | (string & {});
  customFields?: CustomFieldsMap;
}

export interface HostelRoom {
  id: string;
  blockName: string;
  roomNo: string;
  capacity: number;
  monthlyFee: number;
  wardenName: string;
  occupantStudentIds: string[];
  customFields?: CustomFieldsMap;
}

export interface OnlinePaymentLink {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  amount: number;
  provider: string;
  referenceCode: string;
  status: 'Pending' | 'Paid' | 'Expired' | (string & {});
  createdAt: string;
  paidAt?: string;
  customFields?: CustomFieldsMap;
}

export interface FeeSummary {
  total: number;
  paid: number;
  due: number;
}

export interface DayStats {
  date: string;
  payments: FeePayment[];
  collected: number;
  pending: number;
  present: number;
  absent: number;
  leave: number;
  examsCount: number;
  resultsCount: number;
  avgScore: number | null;
}

export interface StudentConnectedProfile {
  student: Student;
  admission: Admission | undefined;
  feeSummary: FeeSummary;
  classStructureRow: FeeStructureRow | undefined;
  classTeachers: UserAccount[];
  attendanceRecords: AttendanceRecord[];
  attendancePct: number | null;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  results: ResultRecord[];
  avgExamPct: number | null;
  payments: FeePayment[];
  userAccount: UserAccount | undefined;
}
