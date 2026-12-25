import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Lock, ShieldAlert, Sparkles, X } from 'lucide-react';
import type { AcceptedUpdateRecord, SoftwareUpdateRelease } from '../types/academy';
import { programmerApiFetch } from '../utils/programmerClientFallback';
import { buildConsolidatedUpdateNotifications } from '../utils/programmerGovernance';
import { SecretPasswordInput } from './SecretPasswordInput';

interface UpdateCenterModalProps {
  open: boolean;
  workspaceId: string;
  updates: SoftwareUpdateRelease[];
  acceptedHistory: AcceptedUpdateRecord[];
  updatesAllowed?: boolean;
  initialExpandedId?: string | null;
  onClose: () => void;
  onAccepted: (payload: {
    acceptedIds: string[];
    acceptedHistory: AcceptedUpdateRecord[];
    enabledFeatureKeys: string[];
    acceptedBy?: 'programmer-password' | 'updates-allowed' | 'director-password';
  }) => void;
}

export const UpdateCenterModal: React.FC<UpdateCenterModalProps> = ({
  open,
  workspaceId,
  updates,
  acceptedHistory,
  updatesAllowed = false,
  initialExpandedId = null,
  onClose,
  onAccepted,
}) => {
  const [tab, setTab] = useState<'available' | 'accepted'>('available');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(initialExpandedId);
  const [directorPassword, setDirectorPassword] = useState('');
  const [progPassword, setProgPassword] = useState('');
  const [showProgOverride, setShowProgOverride] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const wasOpenRef = useRef(false);

  const acceptedIdSet = useMemo(
    () => new Set((acceptedHistory || []).map((h) => h.updateId)),
    [acceptedHistory]
  );

  const consolidated = useMemo(
    () =>
      buildConsolidatedUpdateNotifications({
        allUpdates: updates || [],
        acceptedIds: acceptedIdSet,
      }),
    [updates, acceptedIdSet]
  );

  const pendingItems = consolidated.items;
  const pendingUpdates = useMemo(() => pendingItems.map((i) => i.release), [pendingItems]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const targetId =
      initialExpandedId && pendingUpdates.some((u) => u.id === initialExpandedId)
        ? initialExpandedId
        : pendingUpdates[0]?.id || null;
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setTab('available');
      setError('');
      setInfo('');
      setShowProgOverride(false);
      setDirectorPassword('');
      setProgPassword('');
      setExpandedId(targetId);
      setSelectedIds(pendingUpdates.map((u) => u.id));
    } else if (initialExpandedId && pendingUpdates.some((u) => u.id === initialExpandedId)) {
      setExpandedId(initialExpandedId);
    }
  }, [open, initialExpandedId, pendingUpdates]);

  if (!open) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleApplySelected = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (selectedIds.length === 0) {
      setError('Select one or more updates above to install.');
      return;
    }

    if (showProgOverride) {
      if (!progPassword) {
        setError('Enter the Programmer Password to authorize updates.');
        return;
      }
    } else if (!updatesAllowed) {
      setError(
        'Permission required: Please get permission from the Programmer to allow your institution for updation before entering your Director password.'
      );
      return;
    } else if (!directorPassword) {
      setError('Enter your own Director Master Password to verify and install the allowed updates.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await programmerApiFetch<{
        ok?: boolean;
        error?: string;
        acceptedIds?: string[];
        acceptedHistory?: AcceptedUpdateRecord[];
        enabledFeatureKeys?: string[];
        acceptedBy?: 'programmer-password' | 'updates-allowed' | 'director-password';
      }>('/api/updates/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          directorPassword: updatesAllowed && !showProgOverride ? directorPassword : '',
          programmerPassword: showProgOverride ? progPassword : '',
          selectedUpdateIds: selectedIds,
        }),
      });
      if (!res.ok || !res.data.ok || !res.data.acceptedIds || !res.data.acceptedHistory) {
        setError(res.data.error || 'Could not apply updates.');
        return;
      }
      onAccepted({
        acceptedIds: res.data.acceptedIds,
        acceptedHistory: res.data.acceptedHistory,
        enabledFeatureKeys: res.data.enabledFeatureKeys || [],
        acceptedBy: res.data.acceptedBy,
      });
      setInfo(
        res.data.acceptedBy === 'director-password'
          ? `Verified with your Director Password! Installed ${selectedIds.length} update(s).`
          : `Applied ${selectedIds.length} update(s). They are now recorded under Accepted Updates.`
      );
      setSelectedIds([]);
      setDirectorPassword('');
      setProgPassword('');
      setShowProgOverride(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply updates.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-center-title"
      data-testid="update-center-modal"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 id="update-center-title" className="text-base font-bold text-slate-900">
                Software Updates &amp; Change Notifications
              </h2>
              <p className="text-xs text-slate-500">
                {updatesAllowed
                  ? 'Programmer Permission Active — verify with your own Director Password to install updates.'
                  : 'Notification Only — Get permission from the Programmer to allow your institution before installing updates.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close update center"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-slate-200 bg-slate-50 px-5 pt-2">
          <button
            type="button"
            onClick={() => setTab('available')}
            data-testid="tab-available-updates"
            className={`border-b-2 px-4 py-2 text-xs font-bold transition-colors ${
              tab === 'available'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Available Updates ({pendingUpdates.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('accepted')}
            data-testid="tab-accepted-updates"
            className={`border-b-2 px-4 py-2 text-xs font-bold transition-colors ${
              tab === 'accepted'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Accepted Updates ({acceptedHistory.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div
            data-testid="update-access-status-banner"
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              updatesAllowed
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            {updatesAllowed ? (
              <span>
                <strong>Permission Granted by Programmer:</strong> You are allowed to install updates. Select any updates below and enter your own <strong>Director Master Password</strong> to get updated.
              </span>
            ) : (
              <span>
                <strong>Permission Required from Programmer:</strong> You can inspect the new update details and any missed previous update notifications below, but update installation is locked until the Programmer allows your institution for updation.
              </span>
            )}
          </div>

          {consolidated.replacedStalePreviousNotification && (
            <div
              data-testid="consolidated-previous-notice"
              className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-950"
            >
              <strong>Combined Update Notification:</strong> Since {consolidated.previousMissed.length} previous update(s) had not been installed yet, your old notification was replaced automatically so you can clearly see both the{' '}
              <strong>New Update</strong> and any <strong>Previous Update (Not Installed)</strong> below. Click any notification to see exact changes included.
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}
          {info && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              {info}
            </div>
          )}

          {tab === 'available' ? (
            pendingUpdates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Your device is up to date. Each new release published by the Programmer will appear here as a notification with its full list of changes.
              </div>
            ) : (
              <form onSubmit={handleApplySelected} className="space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">
                    {pendingUpdates.length} update notification(s) — click any notification to inspect included changes
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.length === pendingUpdates.length ? [] : pendingUpdates.map((u) => u.id)
                      )
                    }
                    className="font-semibold text-indigo-700 hover:underline"
                  >
                    {selectedIds.length === pendingUpdates.length ? 'Clear Selection' : 'Select All'}
                  </button>
                </div>

                <div className="space-y-2.5">
                  {pendingItems.map(({ release: upd, category, badgeLabel }) => {
                    const checked = selectedIds.includes(upd.id);
                    const expanded = expandedId === upd.id;
                    return (
                      <div
                        key={upd.id}
                        data-testid={`available-update-${upd.id}`}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          checked
                            ? 'border-indigo-400 bg-indigo-50/40'
                            : category === 'new'
                            ? 'border-indigo-200 bg-white'
                            : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <label className="flex cursor-pointer items-start gap-2.5 pt-0.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelect(upd.id)}
                              data-testid={`select-update-${upd.id}`}
                              aria-label={`Select ${upd.title}`}
                              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                            <span className="sr-only">Select {upd.title}</span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : upd.id)}
                            data-testid={`inspect-update-${upd.id}`}
                            className="flex flex-1 items-start justify-between gap-3 text-left"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900">
                                <span>{upd.title}</span>
                                <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-indigo-800">
                                  v{upd.version}
                                </span>
                                <span
                                  data-testid={category === 'new' ? 'badge-new-update' : 'badge-previous-update'}
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                    category === 'new'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-amber-100 text-amber-900'
                                  }`}
                                >
                                  {badgeLabel}
                                </span>
                              </div>
                              <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                                Released {upd.date} · {upd.details?.length || 1} change(s)
                              </div>
                              <p className="mt-1 text-xs text-slate-700">{upd.summary}</p>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 whitespace-nowrap shrink-0 pt-0.5">
                              {expanded ? (
                                <>
                                  Hide Changes <ChevronDown className="h-3.5 w-3.5" />
                                </>
                              ) : (
                                <>
                                  View Changes <ChevronRight className="h-3.5 w-3.5" />
                                </>
                              )}
                            </span>
                          </button>
                        </div>

                        {expanded && (
                          <div
                            data-testid={`update-details-${upd.id}`}
                            className="mt-2.5 border-t border-slate-200/80 pl-7 pt-2.5 space-y-1.5"
                          >
                            <div className="text-[11px] font-bold text-slate-700">
                              What This Update Includes:
                            </div>
                            <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600">
                              {(upd.details?.length ? upd.details : [upd.summary]).map((d, i) => (
                                <li key={i}>{d}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Permission-Gated Password Area */}
                {!updatesAllowed && !showProgOverride ? (
                  <div
                    data-testid="director-permission-required-box"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-700 shrink-0" />
                      <div className="space-y-1 text-xs">
                        <div className="font-bold text-amber-950">
                          Permission Required — Ask Programmer to Allow Updation
                        </div>
                        <p className="text-amber-900">
                          You are currently viewing this update notification in read-only mode. Please contact the Programmer to get permission for your institution. Once the Programmer enables updates for your account, you will be able to enter your own <strong>Director Password</strong> here to get updated.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
                      >
                        Keep Using Current Version
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowProgOverride(true)}
                        data-testid="toggle-programmer-override-btn"
                        className="text-[11px] font-semibold text-indigo-700 hover:underline"
                      >
                        Programmer Key Override
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                      <span>
                        {showProgOverride
                          ? `Authorize Selected Updates with Programmer Key (${selectedIds.length} chosen)`
                          : `Enter Your Director Password to Install (${selectedIds.length} chosen)`}
                      </span>
                      {!updatesAllowed && showProgOverride ? (
                        <button
                          type="button"
                          onClick={() => {
                            setShowProgOverride(false);
                            setProgPassword('');
                          }}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
                        >
                          Cancel Override
                        </button>
                      ) : (
                        <span className="font-normal text-emerald-700">Director permission granted</span>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      {showProgOverride ? (
                        <SecretPasswordInput
                          value={progPassword}
                          onChange={(e) => setProgPassword(e.target.value)}
                          placeholder="Enter Programmer Password to install checked updates"
                          aria-label="Programmer Password to apply updates"
                          toggleLabelPrefix="Programmer password"
                          data-testid="update-programmer-password"
                          containerClassName="flex-1"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                        />
                      ) : (
                        <SecretPasswordInput
                          value={directorPassword}
                          onChange={(e) => setDirectorPassword(e.target.value)}
                          placeholder="Enter your Director Master Password to get updated"
                          aria-label="Director Password to apply updates"
                          toggleLabelPrefix="Director password"
                          data-testid="update-director-password"
                          containerClassName="flex-1"
                          className="w-full rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs"
                        />
                      )}
                      <button
                        type="submit"
                        disabled={submitting || selectedIds.length === 0}
                        data-testid="apply-selected-updates-btn"
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white disabled:bg-slate-300 whitespace-nowrap ${
                          showProgOverride
                            ? 'bg-indigo-600 hover:bg-indigo-700'
                            : 'bg-emerald-600 hover:bg-emerald-700'
                        }`}
                      >
                        {showProgOverride ? <Lock className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {submitting
                          ? 'Installing...'
                          : showProgOverride
                          ? 'Unlock & Apply Updates'
                          : 'Verify Director Password & Install Updates'}
                      </button>
                    </div>
                  </div>
                )}
              </form>
            )
          ) : acceptedHistory.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No updates accepted on this device yet. Accepted updates stay listed here permanently for audit &amp; review.
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="accepted-updates-list">
              {acceptedHistory.map((rec) => (
                <div
                  key={rec.updateId}
                  className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/40 px-4 py-3 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
                    <div>
                      <div className="font-bold text-slate-900">
                        {rec.title} <span className="font-mono-num font-normal text-slate-500">v{rec.version}</span>
                      </div>
                      <div className="mt-0.5 font-mono-num text-[11px] text-slate-500">
                        Released {rec.date} · Accepted {new Date(rec.acceptedAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <span className="block font-mono-num text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                      ACTIVE
                    </span>
                    <span className="block text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                      {rec.acceptedBy === 'director-password'
                        ? 'Director Password'
                        : rec.acceptedBy === 'updates-allowed'
                        ? 'Allowed'
                        : 'Programmer Key'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
