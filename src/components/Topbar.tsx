import React, { memo, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  Cloud,
  CloudOff,
  Home,
  Menu,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Copy,
  X,
} from 'lucide-react';
import type { InstitutionLevel, SectionId, UserAccount } from '../types/academy';
import type { CloudSyncState } from '../context/FirebaseContext';
import { canUser, formatTime12h, getInstitutionAssistantLabel } from '../utils/academyLogic';
import { CANVAS_PRESETS, type CanvasBackdropId, getRoleTheme } from '../utils/roleThemes';
import { PWAInstallButton } from './PWAInstallButton';

interface TopbarProps {
  academyName?: string;
  user: UserAccount;
  institutionLevel?: InstitutionLevel;
  activeSection: SectionId;
  alertCount: number;
  autoHideBars?: boolean;
  hoverVisible?: boolean;
  sidebarCollapsed?: boolean;
  backdropId?: CanvasBackdropId;
  cloudActive?: boolean;
  cloudSyncState?: CloudSyncState;
  cloudQuotaNearLimit?: boolean;
  cloudQuotaMaxPct?: number;
  onSelectBackdrop?: (id: CanvasBackdropId) => void;
  onToggleSidebar?: () => void;
  onToggleAutoHideBars?: () => void;
  onNavigateDashboard?: () => void;
  onOpenMobile: () => void;
  onOpenPalette: () => void;
  onToggleBell: () => void;
  pendingUpdatesCount?: number;
  onOpenUpdateCenter?: () => void;
  onNewStudent: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

const SECTION_TITLES: Record<SectionId, string> = {
  dashboard: 'Dashboard',
  studentPortal: 'My Student Portal',
  staffPortal: 'Staff & Duty Portal',
  students: 'Students',
  admissions: 'Admissions',
  attendance: 'Attendance',
  exams: 'Exams',
  results: 'Results',
  fees: 'Fees & Payments',
  staff: 'Staff & Attendance',
  timetable: 'Weekly Timetable',
  notices: 'Notice Board',
  academicsHub: 'LMS, Library & Certificates',
  biometric: 'Biometric System',
  payroll: 'Salary & % Tools',
  campus3d: '3D Campus Explorer',
  campusMap: 'Campus & Bus Map',
  schoolAssistant: 'School Assistant',
  paidSuite: 'Paid & API Pro Suite',
  userManagement: 'Users & Access',
  dataSettings: 'Data Settings',
  programmer: 'Programmer Console',
};

/**
 * Isolated memoized clock so 1s ticks never re-render the rest of Topbar.
 */
const LiveClock = memo(() => {
  const [clock, setClock] = useState(() => formatTime12h(new Date()));
  useEffect(() => {
    const id = window.setInterval(() => setClock(formatTime12h(new Date())), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div
      className="hidden md:block font-mono-num text-xs text-slate-600 px-2 border-l border-r border-slate-200 whitespace-nowrap"
      data-testid="live-clock-12h"
    >
      {clock}
    </div>
  );
});
LiveClock.displayName = 'LiveClock';

export const Topbar: React.FC<TopbarProps> = memo(({
  academyName = 'SmartCampus',
  user,
  institutionLevel = 'all',
  activeSection,
  alertCount,
  autoHideBars = false,
  hoverVisible = false,
  sidebarCollapsed = false,
  backdropId = 'role-default',
  cloudActive = false,
  cloudSyncState = 'idle',
  cloudQuotaNearLimit = false,
  cloudQuotaMaxPct = 0,
  onSelectBackdrop,
  onToggleSidebar,
  onToggleAutoHideBars,
  onNavigateDashboard,
  onOpenMobile,
  onOpenPalette,
  onToggleBell,
  pendingUpdatesCount = 0,
  onOpenUpdateCenter,
  onNewStudent,
  onMouseEnter,
  onMouseLeave,
}) => {
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const isDesktop = typeof window !== 'undefined' && Boolean(window.bfaDesktop?.isDesktop);
  const roleTheme = getRoleTheme(user.role);
  const resolvedSectionTitle =
    activeSection === 'schoolAssistant'
      ? getInstitutionAssistantLabel(academyName, institutionLevel)
      : SECTION_TITLES[activeSection];

  useEffect(() => {
    if (!isDesktop || !window.bfaDesktop?.isWindowMaximized) return;
    void window.bfaDesktop.isWindowMaximized().then((m) => setIsMaximized(Boolean(m)));
  }, [isDesktop]);

  const showSearch = user.role !== 'class4' && user.role !== 'bodyguard';
  const hiddenByAutoHide = autoHideBars && !hoverVisible && !themeMenuOpen;

  return (
    <header
      onMouseEnter={onMouseEnter}
      onMouseLeave={() => {
        if (!themeMenuOpen) onMouseLeave?.();
      }}
      data-testid="app-topbar"
      className={`${
        autoHideBars
          ? `fixed inset-x-0 top-0 z-40 transition-transform duration-150 ${
              hiddenByAutoHide ? '-translate-y-full pointer-events-none' : 'translate-y-0'
            }`
          : 'sticky top-0 z-20'
      } ${isDesktop ? 'bfa-drag-region' : ''} relative flex h-14 items-center justify-center gap-3 border-b px-3 lg:px-4 shadow-xs ${roleTheme.topbarClass}`}
    >
      {/* Mobile Menu Trigger (only on small screens) */}
      <div className="absolute left-3 flex items-center lg:hidden bfa-no-drag">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
        >
          <Menu className="h-4 w-4" />
        </button>
      </div>

      {/* Centered Header Group: Active Section Title + Action Toolbar */}
      <div className="flex max-w-full items-center justify-center gap-2 sm:gap-3 px-10 lg:px-2 min-w-0 bfa-no-drag">
        <h2
          className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base leading-tight select-none shrink-0"
          data-testid="topbar-center-title"
        >
          {resolvedSectionTitle}
        </h2>

        <span className="hidden md:block h-4 w-px bg-slate-300/80 shrink-0" aria-hidden="true" />

        {/* Centered Controls */}
        <div className="flex items-center justify-center gap-1.5 shrink-0">
        {onNavigateDashboard && (
          <button
            type="button"
            onClick={onNavigateDashboard}
            data-testid="topbar-dashboard-btn"
            aria-label="Go to Dashboard"
            title="Dashboard"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'dashboard'
                ? 'border-blue-300 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Dashboard</span>
          </button>
        )}

        {onToggleAutoHideBars && (
          <button
            type="button"
            onClick={onToggleAutoHideBars}
            data-testid="topbar-autohide-btn"
            title={autoHideBars ? 'Keep Top Bar & Sidebar Shown' : 'Auto-Hide Top Bar & Sidebar'}
            className={`hidden xl:inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              autoHideBars
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>{autoHideBars ? 'Pin Bars' : 'Auto-Hide'}</span>
          </button>
        )}

        <LiveClock />

        {cloudActive && (
          <div
            data-testid="cloud-sync-indicator"
            title={
              cloudQuotaNearLimit
                ? `Free Spark daily usage at ${cloudQuotaMaxPct}% — check Data Settings`
                : cloudSyncState === 'offline'
                ? 'Offline mode — queued writes sync automatically when reconnected'
                : 'Connected to Central Firestore Cloud Database ($0 Spark Free Tier)'
            }
            className={`hidden md:inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
              cloudQuotaNearLimit
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : cloudSyncState === 'offline'
                ? 'border-slate-300 bg-slate-100 text-slate-700'
                : cloudSyncState === 'error'
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {cloudQuotaNearLimit ? (
              <>
                <AlertTriangle className="h-3 w-3 text-amber-600" />
                <span>{cloudQuotaMaxPct}%</span>
              </>
            ) : cloudSyncState === 'offline' ? (
              <>
                <CloudOff className="h-3 w-3" />
                <span>Offline</span>
              </>
            ) : cloudSyncState === 'syncing' ? (
              <>
                <RefreshCw className="h-3 w-3 animate-spin" />
                <span>Sync</span>
              </>
            ) : (
              <>
                <Cloud className="h-3 w-3 text-emerald-600" />
                <span>Cloud</span>
              </>
            )}
          </div>
        )}

        <PWAInstallButton compact />

        {onSelectBackdrop && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((v) => !v)}
              aria-label="Campus Background Atmosphere"
              title="Campus Background Atmosphere"
              data-testid="backdrop-switcher-btn"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <Palette className="h-4 w-4" />
            </button>
            {themeMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  aria-hidden="true"
                  onClick={() => setThemeMenuOpen(false)}
                />
                <div
                  data-testid="backdrop-switcher-menu"
                  className="absolute right-0 top-10 z-40 w-72 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-2xl text-slate-900"
                >
                  <div className="border-b border-slate-100 px-2 pb-2 mb-1.5">
                    <div className="text-xs font-bold text-slate-900">Campus Atmosphere</div>
                    <div className="text-[11px] text-slate-500">Choose your background canvas mood</div>
                  </div>
                  <div className="space-y-1">
                    {CANVAS_PRESETS.map((preset) => {
                      const active = backdropId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-testid={`backdrop-opt-${preset.id}`}
                          onClick={() => {
                            onSelectBackdrop(preset.id);
                            setThemeMenuOpen(false);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                            active ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <span
                            className="h-7 w-7 shrink-0 rounded-lg border border-slate-300/70 shadow-xs"
                            style={{ background: preset.swatch }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-bold">{preset.label}</div>
                            <div className="truncate text-[10px] text-slate-500">{preset.subtitle}</div>
                          </div>
                          {active && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {showSearch && (
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Quick search (Ctrl+K)"
            title="Quick search (Ctrl+K)"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <Search className="h-4 w-4" />
          </button>
        )}

        {showSearch && (
          <button
            type="button"
            onClick={onToggleBell}
            aria-label={`Alerts (${alertCount})`}
            title="Alerts"
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <Bell className="h-4 w-4" />
            {alertCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 font-mono-num text-[10px] font-bold text-white">
                {alertCount}
              </span>
            )}
          </button>
        )}

        {onOpenUpdateCenter && (
          <button
            type="button"
            data-testid="topbar-updates-btn"
            onClick={onOpenUpdateCenter}
            aria-label={`Software Updates (${pendingUpdatesCount} pending)`}
            title="Software Updates"
            className={`relative inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              pendingUpdatesCount > 0
                ? 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {pendingUpdatesCount > 0 && (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 font-mono-num text-[10px] font-bold text-white">
                {pendingUpdatesCount}
              </span>
            )}
          </button>
        )}

        {canUser(user, 'editStudents') && (
          <button
            type="button"
            onClick={onNewStudent}
            className={`hidden sm:inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 ${roleTheme.accentButtonClass}`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">New Student</span>
          </button>
        )}

        </div>
      </div>

      {isDesktop && (
        <div
          className="absolute right-3 flex items-center pl-1.5 border-l border-slate-300/70 gap-0.5 bfa-no-drag"
          data-testid="desktop-window-controls"
        >
          <button
            type="button"
            onClick={() => void window.bfaDesktop?.minimizeWindow?.()}
            aria-label="Minimize window"
            title="Minimize"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200/80 transition-colors"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await window.bfaDesktop?.toggleMaximizeWindow?.();
              if (res && typeof res.maximized === 'boolean') setIsMaximized(res.maximized);
            }}
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
            title={isMaximized ? 'Restore' : 'Maximize'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-slate-200/80 transition-colors"
          >
            {isMaximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => void window.bfaDesktop?.closeWindow?.()}
            aria-label="Close window"
            title="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-red-600 hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </header>
  );
});
Topbar.displayName = 'Topbar';
