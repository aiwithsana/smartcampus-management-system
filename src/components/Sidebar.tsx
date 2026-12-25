import React, { memo } from 'react';
import {
  BarChart3,
  BookOpen,
  BookMarked,
  Bot,
  Box,
  Briefcase,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  CreditCard,
  Crown,
  Database,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  GraduationCap,
  Home,
  IdCard,
  KeyRound,
  LogOut,
  MapPin,
  Megaphone,
  MessageCircle,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftClose,
  Percent,
  Printer,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { EditionConfig, InstitutionLevel, SectionId, UserAccount } from '../types/academy';
import {
  canUser,
  getInstitutionAssistantLabel,
  canAccessSection,
  INSTITUTION_LEVEL_META,
  isSectionVisible,
} from '../utils/academyLogic';
import { getRoleTheme } from '../utils/roleThemes';
import { SOUND_THEMES, type SoundThemeId } from '../utils/uiSound';

interface SidebarProps {
  academyName: string;
  user: UserAccount;
  institutionLevel?: InstitutionLevel;
  registeredInstitutionLevel?: InstitutionLevel;
  hideEducationLevels?: boolean;
  activeSection: SectionId;
  hiddenSections?: SectionId[];
  editionConfig?: EditionConfig;
  mobileOpen: boolean;
  collapsed?: boolean;
  footerCollapsed?: boolean;
  autoHideBars?: boolean;
  hoverVisible?: boolean;
  clickSoundEnabled?: boolean;
  soundTheme?: SoundThemeId;
  onToggleAutoHideBars?: () => void;
  onToggleSidebar?: () => void;
  onToggleFooterHidden?: () => void;
  onToggleClickSound?: () => void;
  onSelectSoundTheme?: (theme: SoundThemeId) => void;
  onToggleSectionHidden?: (section: 'campus3d' | 'campusMap') => void;
  onCloseMobile: () => void;
  onNavigate: (sec: SectionId) => void;
  onSelectEducationLevel?: (level: InstitutionLevel) => void;
  onOpenSidebarCustomizer?: () => void;
  pendingUpdatesCount?: number;
  onOpenUpdateCenter?: () => void;
  onOpenWhatsApp: () => void;
  onBackupJSON: () => void;
  onTriggerRestore: () => void;
  onPrintPage: () => void;
  onLogout: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  counts: {
    students: number;
    admissions: number;
    feesOwing: number;
    staff?: number;
  };
}

const SIDEBAR_EDU_LEVELS: { id: InstitutionLevel; label: string; scope: string }[] = [
  { id: 'school', label: 'School', scope: 'K–12' },
  { id: 'college', label: 'College', scope: '11-12' },
  { id: 'university', label: 'University', scope: 'BS-PhD' },
  { id: 'all', label: 'All Levels', scope: 'Combined' },
];

export const Sidebar: React.FC<SidebarProps> = memo(({
  academyName,
  user,
  institutionLevel = 'all',
  registeredInstitutionLevel = 'all',
  hideEducationLevels = false,
  activeSection,
  hiddenSections,
  editionConfig,
  mobileOpen,
  collapsed = false,
  footerCollapsed = false,
  autoHideBars = false,
  hoverVisible = false,
  clickSoundEnabled = false,
  soundTheme = 'tick',
  onToggleAutoHideBars,
  onToggleSidebar,
  onToggleFooterHidden,
  onToggleClickSound,
  onSelectSoundTheme,
  onToggleSectionHidden,
  onCloseMobile,
  onNavigate,
  onSelectEducationLevel,
  onOpenSidebarCustomizer,
  pendingUpdatesCount = 0,
  onOpenUpdateCenter,
  onOpenWhatsApp,
  onBackupJSON,
  onTriggerRestore,
  onPrintPage,
  onLogout,
  onMouseEnter,
  onMouseLeave,
  counts,
}) => {
  const roleTheme = getRoleTheme(user.role);

  const navItems: { id: SectionId; label: string; icon: React.ReactNode; count?: number; warn?: boolean }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <Home className="h-4 w-4" /> },
    { id: 'studentPortal', label: 'My Student Portal', icon: <IdCard className="h-4 w-4" /> },
    { id: 'staffPortal', label: 'Staff & Duty Portal', icon: <Shield className="h-4 w-4" /> },
    { id: 'students', label: 'Students', icon: <Users className="h-4 w-4" />, count: counts.students },
    { id: 'admissions', label: 'Admissions', icon: <BookOpen className="h-4 w-4" />, count: counts.admissions },
    { id: 'attendance', label: 'Attendance', icon: <CheckSquare className="h-4 w-4" /> },
    { id: 'exams', label: 'Exams', icon: <ClipboardList className="h-4 w-4" /> },
    { id: 'results', label: 'Results', icon: <BarChart3 className="h-4 w-4" /> },
    {
      id: 'fees',
      label: 'Fees & Payments',
      icon: <CreditCard className="h-4 w-4" />,
      count: counts.feesOwing,
      warn: counts.feesOwing > 0,
    },
    { id: 'staff', label: 'Staff & Attendance', icon: <Briefcase className="h-4 w-4" />, count: counts.staff },
    { id: 'timetable', label: 'Timetable', icon: <CalendarDays className="h-4 w-4" /> },
    { id: 'notices', label: 'Notice Board', icon: <Megaphone className="h-4 w-4" /> },
    { id: 'academicsHub', label: 'LMS, Library & Certs', icon: <BookMarked className="h-4 w-4" /> },
    { id: 'biometric', label: 'Biometric System', icon: <Fingerprint className="h-4 w-4" /> },
    { id: 'payroll', label: 'Salary & % Tools', icon: <Percent className="h-4 w-4" /> },
    { id: 'campus3d', label: '3D Campus', icon: <Box className="h-4 w-4" /> },
    { id: 'campusMap', label: 'Campus Map', icon: <MapPin className="h-4 w-4" /> },
    {
      id: 'schoolAssistant',
      label: getInstitutionAssistantLabel(academyName, institutionLevel),
      icon: <Bot className="h-4 w-4" />,
    },
    { id: 'paidSuite', label: 'Paid & API Pro Suite', icon: <Crown className="h-4 w-4" /> },
  ];

  const showSystem =
    user.role === 'admin' ||
    user.role === 'director' ||
    user.role === 'operator' ||
    user.role === 'accountant' ||
    user.role === 'receptionist';
  const isAdminOrDir = user.role === 'admin' || user.role === 'director';
  const desktopHidden = autoHideBars ? !hoverVisible : collapsed;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        style={{ background: roleTheme.sidebarGradient }}
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col text-slate-100 shadow-2xl transition-transform duration-150 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${desktopHidden ? 'lg:-translate-x-full' : 'lg:translate-x-0'}`}
        aria-label="Primary Sidebar"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white shadow-md">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">{academyName}</div>
              <div className="truncate text-[11px] text-white/75">
                {user.role === 'director' ? INSTITUTION_LEVEL_META[institutionLevel].label : roleTheme.label}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-slate-300 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {isAdminOrDir && onSelectEducationLevel && !hideEducationLevels && (
            <div
              className="group relative pb-3"
              data-testid="sidebar-edu-level-table"
              title={
                registeredInstitutionLevel !== 'all'
                  ? `Locked to ${INSTITUTION_LEVEL_META[registeredInstitutionLevel].shortLabel}. In Programmer Console, set this Director to All Levels to switch between School, College & University.`
                  : 'Click any level to switch view anytime without signing out.'
              }
            >
              <div className="flex items-center justify-between px-3 pb-1 text-[11px] font-semibold text-white/75">
                <span>
                  {registeredInstitutionLevel === 'all'
                    ? 'Switch Education Level'
                    : 'Education Level Scope'}
                </span>
                <span className="text-[10px] font-medium text-white/55">
                  {registeredInstitutionLevel === 'all' ? '4 Levels' : 'Locked'}
                </span>
              </div>
              <div className="overflow-hidden rounded-xl border border-white/20 bg-black/25">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-white/10 bg-white/5 text-white/60">
                    <tr>
                      <th className="px-2.5 py-1 font-semibold">Level</th>
                      <th className="px-2.5 py-1 font-semibold text-right">Scope</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {(registeredInstitutionLevel !== 'all'
                      ? SIDEBAR_EDU_LEVELS.filter((lvl) => lvl.id === registeredInstitutionLevel)
                      : SIDEBAR_EDU_LEVELS
                    ).map((lvl) => {
                      const active = institutionLevel === lvl.id;
                      return (
                        <tr
                          key={lvl.id}
                          onClick={() => {
                            onSelectEducationLevel(lvl.id);
                            onCloseMobile();
                          }}
                          data-testid={`sidebar-edu-level-${lvl.id}`}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'bg-emerald-500/25 font-bold text-white ring-1 ring-inset ring-emerald-400/40'
                              : 'text-slate-100/90 hover:bg-white/15 hover:text-white'
                          }`}
                        >
                          <td className="px-2.5 py-1.5">
                            <button
                              type="button"
                              aria-pressed={active}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectEducationLevel(lvl.id);
                                onCloseMobile();
                              }}
                              className="flex w-full items-center gap-1.5 text-left"
                            >
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${
                                  active ? 'bg-emerald-400' : 'bg-white/35'
                                }`}
                              />
                              <span className="truncate">{lvl.label}</span>
                            </button>
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono-num text-[10px]">
                            <span className={active ? 'font-bold text-emerald-200' : 'text-white/75'}>
                              {active ? 'Active' : lvl.scope}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {registeredInstitutionLevel !== 'all' && (
                <div
                  role="tooltip"
                  data-testid="sidebar-edu-level-locked-hint"
                  className="pointer-events-none invisible absolute left-0 right-0 top-full z-30 -mt-1.5 rounded-lg border border-amber-300/40 bg-slate-950/95 px-2.5 py-2 text-[10px] leading-snug text-amber-200 shadow-lg opacity-0 transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
                >
                  Locked to {INSTITUTION_LEVEL_META[registeredInstitutionLevel].shortLabel}. In Programmer Console, set this Director to <strong>All Levels</strong> to switch between School, College &amp; University.
                </div>
              )}
            </div>
          )}

          <div className="px-3 pb-1 text-[11px] font-semibold text-white/60">Workspace</div>
          {navItems
            .filter((item) => isSectionVisible(user, item.id, hiddenSections, editionConfig))
            .map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigate(item.id);
                    onCloseMobile();
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? `${roleTheme.accentButtonClass} shadow-md`
                      : 'text-slate-100/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                  {item.count !== undefined && (
                    <span
                      className={`ml-auto font-mono-num text-[11px] font-semibold ${
                        item.warn && !active ? 'text-amber-300' : active ? 'text-white/95' : 'text-white/70'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}

          {showSystem && (
            <div className="pt-4">
              <div className="px-3 pb-1 text-[11px] font-semibold text-white/60">Administration</div>
              {isSectionVisible(user, 'userManagement', hiddenSections, editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('userManagement');
                    onCloseMobile();
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                    activeSection === 'userManagement'
                      ? `${roleTheme.accentButtonClass} shadow-md`
                      : 'text-slate-100/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Users &amp; Access</span>
                </button>
              )}

              {canUser(user, 'whatsapp') && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenWhatsApp();
                    onCloseMobile();
                  }}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-200/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>WhatsApp Center</span>
                </button>
              )}

              {isSectionVisible(user, 'dataSettings', hiddenSections, editionConfig) && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('dataSettings');
                    onCloseMobile();
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                    activeSection === 'dataSettings'
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-500 text-white shadow-md shadow-blue-950/35'
                      : 'text-slate-200/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Database className="h-4 w-4" />
                  <span>Data Settings</span>
                </button>
              )}

              {canUser(user, 'backup') && (
                <button
                  type="button"
                  onClick={onBackupJSON}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-200/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>Backup All Data</span>
                </button>
              )}

              {isAdminOrDir && (
                <button
                  type="button"
                  onClick={onTriggerRestore}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-200/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
                >
                  <Upload className="h-4 w-4" />
                  <span>Restore Data</span>
                </button>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-white/10 mt-4 space-y-1.5">
            <div className="px-3 pb-0.5 text-[11px] font-semibold text-white/60">Display &amp; Sound</div>
            {onToggleAutoHideBars && (
              <button
                type="button"
                data-testid="sidebar-toggle-autohide-btn"
                onClick={onToggleAutoHideBars}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-slate-100/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  {autoHideBars ? <EyeOff className="h-4 w-4 text-amber-300" /> : <Eye className="h-4 w-4 text-emerald-300" />}
                  <span>Header, Sidebar &amp; Footer</span>
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    autoHideBars ? 'bg-amber-500/25 text-amber-200' : 'bg-emerald-500/25 text-emerald-200'
                  }`}
                >
                  {autoHideBars ? 'Auto-Hide' : 'On'}
                </span>
              </button>
            )}
            {!autoHideBars && onToggleSidebar && (
              <button
                type="button"
                data-testid="sidebar-hide-self-btn"
                onClick={onToggleSidebar}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-slate-100/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  <PanelLeftClose className="h-4 w-4" />
                  <span>Collapse Sidebar</span>
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/65">
                  Hide
                </span>
              </button>
            )}
            {!autoHideBars && onToggleFooterHidden && (
              <button
                type="button"
                data-testid="sidebar-toggle-footer-btn"
                onClick={onToggleFooterHidden}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-slate-100/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  {footerCollapsed ? <PanelBottomOpen className="h-4 w-4 text-amber-300" /> : <PanelBottomClose className="h-4 w-4" />}
                  <span>{footerCollapsed ? 'Show Footer' : 'Hide Footer'}</span>
                </span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/65">
                  {footerCollapsed ? 'Hidden' : 'Hide'}
                </span>
              </button>
            )}
            {onToggleSectionHidden && isAdminOrDir && canAccessSection(user, 'campus3d') && (() => {
              const is3dOn = !(hiddenSections || []).includes('campus3d');
              return (
                <button
                  type="button"
                  data-testid="sidebar-toggle-campus3d-btn"
                  onClick={() => onToggleSectionHidden('campus3d')}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-slate-100/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <Box className={`h-4 w-4 ${is3dOn ? 'text-emerald-300' : 'text-white/60'}`} />
                    <span>3D Campus</span>
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      is3dOn ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/10 text-white/65'
                    }`}
                  >
                    {is3dOn ? 'On' : 'Off'}
                  </span>
                </button>
              );
            })()}
            {onToggleSectionHidden && isAdminOrDir && canAccessSection(user, 'campusMap') && (() => {
              const isMapOn = !(hiddenSections || []).includes('campusMap');
              return (
                <button
                  type="button"
                  data-testid="sidebar-toggle-campusmap-btn"
                  onClick={() => onToggleSectionHidden('campusMap')}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-slate-100/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5">
                    <MapPin className={`h-4 w-4 ${isMapOn ? 'text-emerald-300' : 'text-white/60'}`} />
                    <span>Campus Map</span>
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      isMapOn ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/10 text-white/65'
                    }`}
                  >
                    {isMapOn ? 'On' : 'Off'}
                  </span>
                </button>
              );
            })()}
            {onToggleClickSound && (
              <button
                type="button"
                data-testid="sidebar-toggle-sound-btn"
                onClick={onToggleClickSound}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-slate-100/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
              >
                <span className="flex items-center gap-2.5">
                  {clickSoundEnabled ? <Volume2 className="h-4 w-4 text-emerald-300" /> : <VolumeX className="h-4 w-4 text-white/60" />}
                  <span>Click Sound</span>
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    clickSoundEnabled ? 'bg-emerald-500/25 text-emerald-200' : 'bg-white/10 text-white/65'
                  }`}
                >
                  {clickSoundEnabled ? 'On' : 'Off'}
                </span>
              </button>
            )}
            {clickSoundEnabled && onSelectSoundTheme && (
              <div className="px-2 pt-1 pb-0.5" data-testid="sidebar-sound-picker">
                <div className="px-1 pb-1 text-[10px] font-semibold text-white/55">
                  Choose Click Sound
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {SOUND_THEMES.map((t) => {
                    const active = soundTheme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        data-testid={`sound-theme-${t.id}`}
                        onClick={() => onSelectSoundTheme(t.id)}
                        title={t.description}
                        className={`rounded-md px-2 py-1 text-left text-[10px] font-semibold transition-colors truncate ${
                          active
                            ? 'bg-emerald-500/30 text-emerald-100 ring-1 ring-emerald-400/50'
                            : 'bg-white/5 text-white/75 hover:bg-white/15 hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-white/10 mt-3 space-y-1">
            {onOpenUpdateCenter && (
              <button
                type="button"
                data-testid="sidebar-updates-btn"
                onClick={() => {
                  onOpenUpdateCenter();
                  onCloseMobile();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  pendingUpdatesCount > 0
                    ? 'bg-indigo-600/90 text-white shadow-sm hover:bg-indigo-500'
                    : 'text-slate-200/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Sparkles className="h-4 w-4" />
                  <span>Software Updates</span>
                </span>
                {pendingUpdatesCount > 0 && (
                  <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1.5 font-mono-num text-[10px] font-extrabold text-slate-950">
                    {pendingUpdatesCount}
                  </span>
                )}
              </button>
            )}
            {isAdminOrDir && onOpenSidebarCustomizer && (
              <button
                type="button"
                data-testid="sidebar-customizer-btn"
                onClick={() => {
                  onOpenSidebarCustomizer();
                  onCloseMobile();
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-200/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
              >
                <SlidersHorizontal className="h-4 w-4" />
                <span>Customize Tables &amp; Plan</span>
              </button>
            )}
            <button
              type="button"
              onClick={onPrintPage}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-slate-200/90 transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>Print Current View</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-red-200 transition-colors hover:bg-red-950/60 hover:text-white whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>
        </nav>
      </aside>
    </>
  );
});
Sidebar.displayName = 'Sidebar';
