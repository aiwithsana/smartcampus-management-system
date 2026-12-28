import React, { useMemo } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Lock,
  RefreshCw,
  Search,
  ShieldBan,
  Users,
  X,
} from 'lucide-react';
import type { WorkspaceSummary } from '../types/academy';
import { INSTITUTION_LEVEL_META } from '../utils/academyLogic';
import {
  type DirectorAccountMode,
  filterWorkspacesByAccountMode,
} from '../utils/directorSync';

interface DirectorPickerModalProps {
  open: boolean;
  onClose: () => void;
  workspaces: WorkspaceSummary[];
  selectedWorkspaceId: string;
  onSelect: (workspaceId: string) => void;
  accountModeFilter: DirectorAccountMode;
  onChangeModeFilter: (mode: DirectorAccountMode) => void;
  query: string;
  onChangeQuery: (q: string) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
}

export const DirectorPickerModal: React.FC<DirectorPickerModalProps> = ({
  open,
  onClose,
  workspaces,
  selectedWorkspaceId,
  onSelect,
  accountModeFilter,
  onChangeModeFilter,
  query,
  onChangeQuery,
  onRefresh,
  refreshing = false,
}) => {
  const modeCounts = useMemo(() => {
    let online = 0;
    let offline = 0;
    for (const w of workspaces) {
      if (w.accountMode === 'online' || w.hasOnlineAccount) online += 1;
      else offline += 1;
    }
    return { all: workspaces.length, online, offline };
  }, [workspaces]);

  const filtered = useMemo(() => {
    const byMode = filterWorkspacesByAccountMode(workspaces, accountModeFilter);
    const q = query.trim().toLowerCase();
    if (!q) return byMode;
    return byMode.filter((ws) => {
      const hay = `${ws.academyName || ''} ${ws.directorName || ''} ${ws.id || ''} ${ws.directorUsername || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [workspaces, accountModeFilter, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="director-picker-title"
      data-testid="director-picker-modal"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2
              id="director-picker-title"
              className="text-base font-bold text-slate-900"
            >
              Allowed Directors &amp; Campuses ({filtered.length}/{workspaces.length})
            </h2>
            <p className="text-xs text-slate-500">
              Full director name and school name in landscape view — tap any campus to select.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Refresh director directory"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close director picker"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-col gap-2.5 border-b border-slate-100 bg-white px-4 py-3 sm:flex-row sm:items-center sm:px-6">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder="Search full director name, school name, or campus ID..."
              aria-label="Filter directors and schools"
              data-testid="director-picker-search"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div
            className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 shrink-0"
            role="radiogroup"
            aria-label="Filter picker by Online or Offline"
          >
            {(
              [
                { id: 'online', label: 'Online', count: modeCounts.online },
                { id: 'offline', label: 'Offline', count: modeCounts.offline },
                { id: 'all', label: 'All', count: modeCounts.all },
              ] as const
            ).map((opt) => {
              const selected = accountModeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChangeModeFilter(opt.id)}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    selected
                      ? opt.id === 'online'
                        ? 'bg-emerald-600 text-white'
                        : opt.id === 'offline'
                        ? 'bg-slate-800 text-white'
                        : 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label} ({opt.count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Landscape Director Grid */}
        <div className="flex-1 overflow-y-auto bg-slate-50/70 p-4 sm:p-6">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
              <div className="text-sm font-bold text-slate-800">
                {accountModeFilter === 'online'
                  ? 'No Online Directors found yet'
                  : accountModeFilter === 'offline'
                  ? 'No Offline Directors found'
                  : 'No matching Director or School found'}
              </div>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                {accountModeFilter === 'online'
                  ? 'No Online Directors have been published to Cloud yet. Open your verified Director Email account online once to publish it, then tap Refresh.'
                  : 'No Offline Director accounts are saved on this device yet. Try switching to Online or All above.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filtered.map((ws) => {
                const isSelected = ws.id === selectedWorkspaceId;
                const isOnline = ws.accountMode === 'online' || ws.hasOnlineAccount === true;
                const statusLabel = ws.disabled
                  ? 'Blocked'
                  : ws.locked
                  ? 'Locked'
                  : 'Allowed';
                const lvlLabel = INSTITUTION_LEVEL_META[ws.institutionLevel || 'all']?.shortLabel || 'All Levels';

                return (
                  <button
                    key={ws.id}
                    type="button"
                    data-testid={`director-picker-card-${ws.id}`}
                    onClick={() => {
                      onSelect(ws.id);
                      onClose();
                    }}
                    className={`flex w-full flex-col gap-2 rounded-xl border p-4 text-left transition-all ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/80 ring-2 ring-blue-600/20'
                        : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-bold leading-snug text-slate-900 break-words">
                          {ws.academyName}
                        </div>
                        <div className="mt-0.5 text-xs font-semibold text-slate-700 break-words">
                          Director: <span className="text-slate-900">{ws.directorName}</span>
                        </div>
                      </div>
                      {isSelected && (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-blue-600" />
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-100 pt-2 text-[11px] font-semibold">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          isOnline ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {isOnline ? <Cloud className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
                        {isOnline ? 'Online' : 'Offline'}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 ${
                          ws.disabled
                            ? 'text-red-700'
                            : ws.locked
                            ? 'text-amber-700'
                            : 'text-blue-700'
                        }`}
                      >
                        {ws.disabled ? (
                          <ShieldBan className="h-3.5 w-3.5" />
                        ) : ws.locked ? (
                          <Lock className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {statusLabel}
                      </span>

                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Users className="h-3.5 w-3.5" />
                        {ws.studentCount} students
                      </span>

                      <span className="text-slate-500">{lvlLabel}</span>
                      <span className="font-mono-num text-[10px] text-slate-400">
                        {ws.id}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
