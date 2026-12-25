import type { UserRole } from '../types/academy';

export interface RoleThemeProfile {
  role: UserRole;
  themeKey: string;
  label: string;
  atmosphereTitle: string;
  welcomeSubtitle: string;
  /** CSS background applied to the authenticated app canvas */
  canvasBackground: string;
  /** CSS gradient for the left sidebar */
  sidebarGradient: string;
  /** Accent gradient classes for topbar primary buttons and active nav items */
  accentButtonClass: string;
  /** Subtle topbar border & glass surface classes */
  topbarClass: string;
  /** Decorative hero banner surface for the user's personalized landing */
  bannerGradient: string;
  /** Primary accent hex for 3D scene default selection & SVG graphics */
  accentHex: string;
  /** Default 3D world preset best suited for this user's age/role */
  default3dWorld: 'campus' | 'observatory' | 'pavilion';
}

export type CanvasBackdropId =
  | 'role-default'
  | 'aurora-mesh'
  | 'emerald-botanical'
  | 'warm-scholar'
  | 'obsidian-indigo';

export interface CanvasBackdropPreset {
  id: CanvasBackdropId;
  label: string;
  subtitle: string;
  swatch: string;
  canvasBackground: string;
  isDark: boolean;
}

export const CANVAS_BACKDROP_STORAGE_KEY = 'bfaCanvasBackdrop_v1';

export const CANVAS_PRESETS: CanvasBackdropPreset[] = [
  {
    id: 'role-default',
    label: 'Smart Role Atmosphere',
    subtitle: 'Crisp classic campus white & indigo tint',
    swatch: 'linear-gradient(135deg, #e0e7ff 0%, #f8fafc 55%, #dbeafe 100%)',
    canvasBackground: '',
    isDark: false,
  },
  {
    id: 'aurora-mesh',
    label: 'Aurora Academic Mesh',
    subtitle: 'Luminous sky sapphire, violet & mint glow',
    swatch: 'linear-gradient(135deg, #38bdf8 0%, #818cf8 52%, #34d399 100%)',
    canvasBackground:
      'radial-gradient(960px 560px at 8% -4%, rgba(56, 189, 248, 0.42) 0%, transparent 60%), radial-gradient(920px 560px at 94% 6%, rgba(129, 140, 248, 0.42) 0%, transparent 62%), radial-gradient(880px 540px at 14% 98%, rgba(52, 211, 153, 0.38) 0%, transparent 60%), radial-gradient(760px 460px at 85% 92%, rgba(192, 132, 252, 0.32) 0%, transparent 58%), linear-gradient(135deg, #e0f2fe 0%, #e0e7ff 48%, #d1fae5 100%)',
    isDark: false,
  },
  {
    id: 'emerald-botanical',
    label: 'Botanical Sage Studio',
    subtitle: 'Fresh emerald sage, teal mist & soft leaf tones',
    swatch: 'linear-gradient(135deg, #10b981 0%, #2dd4bf 55%, #a7f3d0 100%)',
    canvasBackground:
      'radial-gradient(1040px 560px at 94% -4%, rgba(16, 185, 129, 0.38) 0%, transparent 60%), radial-gradient(900px 520px at 6% 96%, rgba(45, 212, 191, 0.36) 0%, transparent 58%), radial-gradient(700px 420px at 50% 45%, rgba(187, 247, 208, 0.5) 0%, transparent 65%), linear-gradient(160deg, #dcfce7 0%, #ccfbf1 52%, #ecfdf5 100%)',
    isDark: false,
  },
  {
    id: 'warm-scholar',
    label: 'Warm Ivory & Parchment',
    subtitle: 'Golden amber parchment for comfortable reading',
    swatch: 'linear-gradient(135deg, #f59e0b 0%, #fb923c 52%, #fef3c7 100%)',
    canvasBackground:
      'radial-gradient(980px 560px at 92% -6%, rgba(251, 191, 36, 0.42) 0%, transparent 60%), radial-gradient(880px 520px at 4% 96%, rgba(251, 146, 60, 0.32) 0%, transparent 58%), radial-gradient(720px 440px at 48% 50%, rgba(254, 243, 199, 0.65) 0%, transparent 65%), linear-gradient(155deg, #fef3c7 0%, #ffedd5 52%, #fefce8 100%)',
    isDark: false,
  },
  {
    id: 'obsidian-indigo',
    label: 'Midnight Studio Dark',
    subtitle: 'Deep obsidian canvas for evening & low-glare work',
    swatch: 'linear-gradient(135deg, #090e1a 0%, #1e1b4b 58%, #0f766e 100%)',
    canvasBackground:
      'radial-gradient(1100px 580px at 92% -4%, rgba(79, 70, 229, 0.34) 0%, transparent 58%), radial-gradient(900px 520px at 6% 98%, rgba(13, 148, 136, 0.28) 0%, transparent 56%), linear-gradient(180deg, #070b14 0%, #0f172a 100%)',
    isDark: true,
  },
];

export function resolveCanvasBackdrop(
  backdropId: CanvasBackdropId | string | null | undefined,
  role?: UserRole | null
): CanvasBackdropPreset & { resolvedBackground: string } {
  const preset = CANVAS_PRESETS.find((p) => p.id === backdropId) || CANVAS_PRESETS[0];
  const roleTheme = getRoleTheme(role);
  return {
    ...preset,
    resolvedBackground: preset.canvasBackground || roleTheme.canvasBackground,
  };
}

export const ROLE_THEMES: Record<UserRole, RoleThemeProfile> = {
  admin: {
    role: 'admin',
    themeKey: 'sovereign-admin',
    label: 'Cloud System Administrator',
    atmosphereTitle: 'Central System Administration',
    welcomeSubtitle: 'Full system governance, multi-user cloud accounts, backups, and security rules management.',
    canvasBackground:
      'radial-gradient(1200px 580px at 94% -4%, rgba(199, 210, 254, 0.72) 0%, transparent 60%), radial-gradient(900px 520px at 2% 100%, rgba(167, 243, 208, 0.45) 0%, transparent 55%), linear-gradient(180deg, #f8fafc 0%, #eef2ff 100%)',
    sidebarGradient: 'linear-gradient(192deg, #090e20 0%, #172554 56%, #1e3a8a 100%)',
    accentButtonClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white',
    topbarClass: 'border-indigo-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #0f172a 0%, #1e3a8a 58%, #312e81 100%)',
    accentHex: '#2563eb',
    default3dWorld: 'campus',
  },
  director: {
    role: 'director',
    themeKey: 'royal-executive',
    label: 'Royal Executive Command',
    atmosphereTitle: 'Executive Campus Suite',
    welcomeSubtitle: 'Full institutional oversight, encrypted credential vault, and live campus intelligence.',
    canvasBackground:
      'radial-gradient(1200px 580px at 94% -4%, rgba(199, 210, 254, 0.72) 0%, transparent 60%), radial-gradient(900px 520px at 2% 100%, rgba(254, 243, 199, 0.55) 0%, transparent 55%), linear-gradient(180deg, #f8fafc 0%, #eef2ff 100%)',
    sidebarGradient: 'linear-gradient(192deg, #090e20 0%, #15255f 56%, #1e3a8a 100%)',
    accentButtonClass: 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white',
    topbarClass: 'border-indigo-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #0f172a 0%, #1e3a8a 58%, #312e81 100%)',
    accentHex: '#3730a3',
    default3dWorld: 'campus',
  },
  accountant: {
    role: 'accountant',
    themeKey: 'treasury-emerald',
    label: 'Accounts & Finance Desk',
    atmosphereTitle: 'Campus Treasury & Fee Ledger',
    welcomeSubtitle: 'Dedicated fee collections, operational expenses, salary tools, and financial audit reports.',
    canvasBackground:
      'radial-gradient(1080px 560px at 92% -4%, rgba(167, 243, 208, 0.5) 0%, transparent 58%), radial-gradient(860px 500px at 4% 98%, rgba(191, 219, 254, 0.42) 0%, transparent 55%), linear-gradient(180deg, #f8fafc 0%, #ecfdf5 100%)',
    sidebarGradient: 'linear-gradient(192deg, #022c22 0%, #065f46 56%, #047857 100%)',
    accentButtonClass: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white',
    topbarClass: 'border-emerald-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #064e3b 0%, #047857 58%, #0f766e 100%)',
    accentHex: '#047857',
    default3dWorld: 'campus',
  },
  receptionist: {
    role: 'receptionist',
    themeKey: 'welcome-frontdesk',
    label: 'Front Desk & Admissions',
    atmosphereTitle: 'Admissions & Parent Reception',
    welcomeSubtitle: 'Streamlined student registration, guardian records, attendance desk, and campus notices.',
    canvasBackground:
      'radial-gradient(1050px 520px at 92% -2%, rgba(253, 230, 138, 0.42) 0%, transparent 58%), radial-gradient(820px 480px at 4% 100%, rgba(186, 230, 253, 0.48) 0%, transparent 56%), linear-gradient(180deg, #fffdf7 0%, #f0f9ff 100%)',
    sidebarGradient: 'linear-gradient(192deg, #1e1b4b 0%, #0369a1 58%, #0284c7 100%)',
    accentButtonClass: 'bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white',
    topbarClass: 'border-sky-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #0c4a6e 0%, #0369a1 56%, #4338ca 100%)',
    accentHex: '#0369a1',
    default3dWorld: 'campus',
  },
  student: {
    role: 'student',
    themeKey: 'cosmic-storybook',
    label: 'Cosmic Explorer Studio',
    welcomeSubtitle: 'Colorful sky canvas with 3D Space Observatory, Voice Study Buddy, and instant DMC results.',
    atmosphereTitle: 'Student Explorer World',
    canvasBackground:
      'radial-gradient(960px 540px at 92% 4%, rgba(125, 211, 252, 0.58) 0%, transparent 58%), radial-gradient(840px 520px at 6% 96%, rgba(253, 230, 138, 0.58) 0%, transparent 56%), radial-gradient(640px 420px at 52% 42%, rgba(233, 213, 255, 0.42) 0%, transparent 60%), linear-gradient(180deg, #f0f9ff 0%, #fefce8 100%)',
    sidebarGradient: 'linear-gradient(192deg, #0c4a6e 0%, #0284c7 52%, #7c3aed 100%)',
    accentButtonClass: 'bg-gradient-to-r from-sky-500 to-violet-600 hover:from-sky-600 hover:to-violet-700 text-white',
    topbarClass: 'border-sky-200/90 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #0369a1 0%, #0284c7 48%, #7c3aed 100%)',
    accentHex: '#0284c7',
    default3dWorld: 'observatory',
  },
  teacher: {
    role: 'teacher',
    themeKey: 'scholarly-sage',
    label: 'Scholarly Academic Studio',
    welcomeSubtitle: 'Warm parchment-emerald studio tailored for classes, lesson plans, attendance, and DMC grading.',
    atmosphereTitle: 'Faculty Academic Studio',
    canvasBackground:
      'radial-gradient(1080px 560px at 92% -4%, rgba(167, 243, 208, 0.52) 0%, transparent 58%), radial-gradient(880px 500px at 4% 98%, rgba(254, 240, 138, 0.45) 0%, transparent 55%), linear-gradient(180deg, #f6fbf8 0%, #ecfdf5 100%)',
    sidebarGradient: 'linear-gradient(192deg, #052e2b 0%, #065f46 56%, #0f766e 100%)',
    accentButtonClass: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white',
    topbarClass: 'border-emerald-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #064e3b 0%, #047857 58%, #0f766e 100%)',
    accentHex: '#059669',
    default3dWorld: 'pavilion',
  },
  operator: {
    role: 'operator',
    themeKey: 'precision-cyan',
    label: 'Precision Operations Desk',
    welcomeSubtitle: 'High-clarity slate & cyan workspace designed for rapid admissions, receipts, and roll-number entry.',
    atmosphereTitle: 'Operations Control Desk',
    canvasBackground:
      'radial-gradient(1050px 520px at 92% -2%, rgba(165, 243, 252, 0.55) 0%, transparent 58%), radial-gradient(820px 480px at 4% 100%, rgba(191, 219, 254, 0.45) 0%, transparent 56%), linear-gradient(180deg, #f8fafc 0%, #f0f9ff 100%)',
    sidebarGradient: 'linear-gradient(192deg, #0f172a 0%, #164e63 58%, #0e7490 100%)',
    accentButtonClass: 'bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-700 hover:to-blue-700 text-white',
    topbarClass: 'border-cyan-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #0f172a 0%, #155e75 56%, #0369a1 100%)',
    accentHex: '#0891b2',
    default3dWorld: 'campus',
  },
  class4: {
    role: 'class4',
    themeKey: 'campus-amber',
    label: 'Campus Support Duty',
    welcomeSubtitle: 'Warm amber-slate duty board highlighting assigned campus blocks, checklists, and notices.',
    atmosphereTitle: 'Campus Facilities Board',
    canvasBackground:
      'radial-gradient(1020px 520px at 92% 0%, rgba(253, 230, 138, 0.52) 0%, transparent 58%), radial-gradient(840px 500px at 4% 98%, rgba(254, 215, 170, 0.44) 0%, transparent 55%), linear-gradient(180deg, #fffbeb 0%, #f8fafc 100%)',
    sidebarGradient: 'linear-gradient(192deg, #1c1917 0%, #78350f 58%, #b45309 100%)',
    accentButtonClass: 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white',
    topbarClass: 'border-amber-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #292524 0%, #92400e 58%, #b45309 100%)',
    accentHex: '#d97706',
    default3dWorld: 'campus',
  },
  bodyguard: {
    role: 'bodyguard',
    themeKey: 'security-sentinel',
    label: 'Gate Security Post',
    welcomeSubtitle: 'High-contrast tactical sentinel view for visitor logs, gate alerts, and campus perimeter map.',
    atmosphereTitle: 'Campus Security Command',
    canvasBackground:
      'radial-gradient(1020px 520px at 92% 0%, rgba(167, 243, 208, 0.42) 0%, transparent 58%), radial-gradient(820px 480px at 4% 100%, rgba(203, 213, 225, 0.5) 0%, transparent 56%), linear-gradient(180deg, #f8fafc 0%, #ecfdf5 100%)',
    sidebarGradient: 'linear-gradient(192deg, #022c22 0%, #064e3b 58%, #1e293b 100%)',
    accentButtonClass: 'bg-gradient-to-r from-emerald-700 to-slate-800 hover:from-emerald-800 hover:to-slate-900 text-white',
    topbarClass: 'border-emerald-200/80 bg-white/90',
    bannerGradient: 'linear-gradient(120deg, #022c22 0%, #065f46 55%, #1e293b 100%)',
    accentHex: '#047857',
    default3dWorld: 'campus',
  },
};

export function getRoleTheme(role?: UserRole | null): RoleThemeProfile {
  if (!role || !ROLE_THEMES[role]) return ROLE_THEMES.director;
  return ROLE_THEMES[role];
}
