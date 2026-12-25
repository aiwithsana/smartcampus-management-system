import React, { useState } from 'react';
import {
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { AcademyDB, EditionConfig, PaidApiCredentials, SectionId, UserAccount } from '../types/academy';
import { canAccessSection, SIDEBAR_SECTION_META } from '../utils/academyLogic';
import {
  applyEditionChangeToDB,
  defaultEditionConfig,
  hasActivePaidApiCredentials,
  isPaidEditionActive,
} from '../utils/promotionEdition';
import { SmartInput, SmartSelect } from './SmartFields';

interface SidebarEditionCustomizerModalProps {
  db: AcademyDB;
  currentUser: UserAccount;
  academyName: string;
  onUpdateDb: (updater: (prev: AcademyDB) => AcademyDB) => void;
  onClose: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SidebarEditionCustomizerModal: React.FC<SidebarEditionCustomizerModalProps> = ({
  db,
  currentUser,
  academyName,
  onUpdateDb,
  onClose,
  onToast,
}) => {
  const edition: EditionConfig = db.editionConfig || defaultEditionConfig();
  const paidActive = isPaidEditionActive(edition);
  const hiddenSections = db.securityConfig?.hiddenSections || [];

  const [apiDraft, setApiDraft] = useState<PaidApiCredentials>(() => ({
    licenseKey: edition.apiCredentials?.licenseKey || '',
    paymentProvider: edition.apiCredentials?.paymentProvider || 'JazzCash',
    paymentGatewayKey: edition.apiCredentials?.paymentGatewayKey || '',
    smsGatewayApiKey: edition.apiCredentials?.smsGatewayApiKey || '',
    whatsappCloudToken: edition.apiCredentials?.whatsappCloudToken || '',
    customApiEndpoint: edition.apiCredentials?.customApiEndpoint || '',
  }));

  const handleSetEditionMode = (mode: 'free' | 'paid') => {
    const nextEdition: EditionConfig =
      mode === 'free'
        ? {
            mode: 'free',
            autoHidePaidInFree: true,
            apiCredentials: defaultEditionConfig().apiCredentials,
          }
        : {
            ...edition,
            mode: 'paid',
            autoHidePaidInFree: true,
            apiCredentials: apiDraft,
          };

    if (mode === 'free') {
      setApiDraft({
        licenseKey: '',
        paymentProvider: 'JazzCash',
        paymentGatewayKey: '',
        smsGatewayApiKey: '',
        whatsappCloudToken: '',
        customApiEndpoint: '',
      });
    }

    onUpdateDb((prev) => applyEditionChangeToDB(prev, nextEdition));
    onToast(
      mode === 'paid'
        ? 'Paid & API Pro features unlocked and unhidden automatically.'
        : 'Switched to Free ($0 Forever) Edition — all Paid features hidden automatically.'
    );
  };

  const handleApplyApiKeys = (e: React.FormEvent) => {
    e.preventDefault();
    const hasKeys = hasActivePaidApiCredentials(apiDraft);
    const nextEdition: EditionConfig = {
      ...edition,
      mode: hasKeys ? 'paid' : 'free',
      autoHidePaidInFree: true,
      apiCredentials: apiDraft,
    };
    onUpdateDb((prev) => applyEditionChangeToDB(prev, nextEdition));
    onToast(
      hasKeys
        ? 'Paid API key verified — Paid & API Pro modules automatically unhidden.'
        : 'No paid API keys active — switched to Free Edition (paid modules hidden).'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Customize Tables and Edition Plan"
      onClick={onClose}
    >
      <div
        data-testid="sidebar-customizer-modal"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Customize Tables, Modules &amp; Edition Mode
              </h2>
              <p className="text-xs text-slate-500">
                Hide/unhide tables for <strong>{academyName}</strong>. Free Edition hides paid tables automatically; Paid/API keys unhide them automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar customizer"
            className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Edition Auto-Gate Control */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Software Edition &amp; Paid Auto-Visibility
                </div>
                <div className="text-[11px] text-slate-500">
                  Current Status:{' '}
                  <strong className={paidActive ? 'text-indigo-700' : 'text-emerald-700'} data-testid="edition-status-label">
                    {paidActive ? 'Paid / API Pro Unlocked' : '$0 Free Forever Edition (Paid Hidden)'}
                  </strong>
                </div>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
                <button
                  type="button"
                  data-testid="edition-free-btn"
                  onClick={() => handleSetEditionMode('free')}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    !paidActive
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Free ($0)
                </button>
                <button
                  type="button"
                  data-testid="edition-paid-btn"
                  onClick={() => handleSetEditionMode('paid')}
                  className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    paidActive
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Crown className="h-3 w-3" /> Paid / Pro
                </button>
              </div>
            </div>

            <form onSubmit={handleApplyApiKeys} className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-3 sm:grid-cols-2">
              <div>
                <label htmlFor="apiLicenseKey" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Pro License Key (Auto-Unhides Paid Modules)
                </label>
                <SmartInput
                  id="apiLicenseKey"
                  value={apiDraft.licenseKey || ''}
                  onChange={(e) => setApiDraft((p) => ({ ...p, licenseKey: e.target.value }))}
                  placeholder="Optional Pro License Key"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="apiWaToken" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  WhatsApp Cloud / SMS Gateway API Key
                </label>
                <SmartInput
                  id="apiWaToken"
                  value={apiDraft.whatsappCloudToken || ''}
                  onChange={(e) => setApiDraft((p) => ({ ...p, whatsappCloudToken: e.target.value }))}
                  placeholder="Optional Paid API Token"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div>
                <label htmlFor="apiPayProvider" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Online Payment Gateway Provider
                </label>
                <SmartSelect
                  id="apiPayProvider"
                  value={apiDraft.paymentProvider || 'JazzCash'}
                  onChange={(e) =>
                    setApiDraft((p) => ({
                      ...p,
                      paymentProvider: e.target.value as PaidApiCredentials['paymentProvider'],
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="JazzCash">JazzCash Merchant</option>
                  <option value="EasyPaisa">EasyPaisa Merchant</option>
                  <option value="Stripe">Stripe Checkout</option>
                  <option value="Razorpay">Razorpay</option>
                </SmartSelect>
              </div>
              <div>
                <label htmlFor="apiPayKey" className="mb-1 block text-[11px] font-semibold text-slate-700">
                  Payment Merchant API Key
                </label>
                <SmartInput
                  id="apiPayKey"
                  value={apiDraft.paymentGatewayKey || ''}
                  onChange={(e) => setApiDraft((p) => ({ ...p, paymentGatewayKey: e.target.value }))}
                  placeholder="Optional Merchant Key"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-num"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end pt-1">
                <button
                  type="submit"
                  data-testid="save-paid-api-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <KeyRound className="h-3.5 w-3.5" /> Apply API Keys &amp; Auto-Update Visibility
                </button>
              </div>
            </form>
          </div>

          {/* Sidebar Education Level Table Toggle */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Sidebar Display Controls
            </div>
            <label
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                !db.securityConfig?.hideEducationLevels
                  ? 'border-blue-200 bg-blue-50/70 text-slate-900'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <input
                  type="checkbox"
                  data-testid="customizer-toggle-edu-levels"
                  checked={!db.securityConfig?.hideEducationLevels}
                  onChange={() =>
                    onUpdateDb((prev) => ({
                      ...prev,
                      securityConfig: {
                        ...prev.securityConfig,
                        hideEducationLevels: !prev.securityConfig?.hideEducationLevels,
                      },
                    }))
                  }
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="truncate">Education Level Table (School / College / University)</span>
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                  !db.securityConfig?.hideEducationLevels
                    ? 'bg-blue-100 text-blue-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {!db.securityConfig?.hideEducationLevels ? (
                  <>
                    <Eye className="h-3 w-3" /> Shown
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3 w-3" /> Hidden
                  </>
                )}
              </span>
            </label>
          </div>

          {/* Individual Table / Section Toggles */}
          {(['Workspace', 'Administration'] as const).map((group) => (
            <div key={group} className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {group} Tables &amp; Modules
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SIDEBAR_SECTION_META.filter((m) => m.group === group).map((item) => {
                  const lockedInFree = Boolean(item.paidOnly) && !paidActive;
                  const visible = !lockedInFree && !hiddenSections.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                        lockedInFree
                          ? 'cursor-not-allowed border-slate-200 bg-slate-100/80 text-slate-400'
                          : visible
                          ? 'cursor-pointer border-blue-200 bg-blue-50/70 text-slate-900'
                          : 'cursor-pointer border-slate-200 bg-slate-50 text-slate-500'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={lockedInFree}
                          checked={visible}
                          onChange={() => {
                            if (lockedInFree) return;
                            const visibleCount = SIDEBAR_SECTION_META.filter(
                              (m) => canAccessSection(currentUser, m.id) && !hiddenSections.includes(m.id)
                            ).length;
                            if (visible && visibleCount <= 1 && canAccessSection(currentUser, item.id)) {
                              onToast('At least one Director sidebar section must remain visible.', 'error');
                              return;
                            }
                            onUpdateDb((prev) => {
                              const curr = prev.securityConfig?.hiddenSections || [];
                              const nextHidden: SectionId[] = curr.includes(item.id)
                                ? curr.filter((s) => s !== item.id)
                                : [...curr, item.id];
                              return {
                                ...prev,
                                securityConfig: {
                                  ...prev.securityConfig,
                                  hiddenSections: nextHidden,
                                },
                              };
                            });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                          lockedInFree
                            ? 'bg-slate-200 text-slate-500'
                            : item.paidOnly
                            ? 'bg-indigo-100 text-indigo-800'
                            : visible
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {lockedInFree ? (
                          <>
                            <Lock className="h-3 w-3" /> Paid Only
                          </>
                        ) : visible ? (
                          <>
                            <Eye className="h-3 w-3" /> Shown
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3 w-3" /> Hidden
                          </>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            onClick={() => {
              onUpdateDb((prev) => ({
                ...prev,
                securityConfig: {
                  ...prev.securityConfig,
                  hideEducationLevels: false,
                  hiddenSections: paidActive ? [] : ['paidSuite'],
                },
              }));
              onToast(
                paidActive
                  ? 'All sidebar tables are now shown.'
                  : 'All free tables are now shown (Paid modules remain hidden in Free mode).'
              );
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {paidActive ? 'Show All Options' : 'Show All Free Tables'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
