import React, { useMemo, useState } from 'react';
import { Award, Palette, Printer, Save, Trash2, Upload, X } from 'lucide-react';
import type { AcademyDB, DmcTemplateConfig, InstitutionLevel, ResultRecord, SavedDocumentTemplate } from '../types/academy';
import { buildSwatDmcData, defaultDmcConfig, getEducationLevelFeatures, getEffectiveDmcConfig, uid } from '../utils/academyLogic';
import { SmartInput, SmartSelect } from './SmartFields';

function compressDocumentImage(
  file: File,
  maxWidth: number,
  onReady: (dataUrl: string) => void
): void {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
      onReady(canvas.toDataURL('image/png', 0.85));
    };
    img.src = String(reader.result);
  };
  reader.readAsDataURL(file);
}

/* ===== REUSABLE SWAT BOARD (BISE SWAT) DMC DOCUMENT ===== */
export const SwatDmcDocument: React.FC<{
  db: AcademyDB;
  result: ResultRecord;
  institutionScope?: InstitutionLevel;
}> = ({ db, result, institutionScope }) => {
  const dmc = useMemo(() => buildSwatDmcData(db, result), [db, result]);
  const cfg = dmc.config;
  const isCustom = cfg.styleMode === 'custom-attachment';
  const accent = cfg.accentColor || '#14532d';
  const academy = db.securityConfig?.academyName || 'SmartCampus';
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const features = useMemo(() => getEducationLevelFeatures(effectiveLevel), [effectiveLevel]);
  const isUni = !features.showSwatBoardDmc;
  const displayBoardTitle =
    isUni && /swat|bise/i.test(cfg.boardTitle || '')
      ? `${academy} — Office of the Controller of Examinations`
      : cfg.boardTitle;
  const displaySubTitle =
    isUni && /swat|bise/i.test(cfg.boardSubtitle || '')
      ? 'Official Semester Academic Transcript'
      : cfg.boardSubtitle;

  return (
    <div
      className="dmc-print-sheet relative mx-auto max-w-3xl overflow-hidden rounded-xl border-4 bg-white p-6 text-slate-900 shadow-sm"
      style={{ borderColor: accent }}
      data-testid="swat-dmc-document"
    >
      {/* Optional Uploaded Background Style / Border Frame */}
      {isCustom && cfg.customBackgroundImage && (
        <img
          src={cfg.customBackgroundImage}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
        />
      )}

      {/* Optional Custom Watermark or Board Seal Watermark */}
      {cfg.showWatermark && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.07]">
          {isCustom && cfg.customWatermarkImage ? (
            <img src={cfg.customWatermarkImage} alt="" className="max-h-72 max-w-xs object-contain" />
          ) : (
            <div className="text-center font-serif text-5xl font-extrabold uppercase tracking-widest" style={{ color: accent }}>
              {isUni ? `TRANSCRIPT · ${academy}` : `BISE SWAT · ${academy}`}
            </div>
          )}
        </div>
      )}

      <div className="relative z-10 border-2 bg-white/90 p-4" style={{ borderColor: accent }}>
        {/* Custom Uploaded Letterhead Image OR Official Swat Board Crest Header */}
        {isCustom && cfg.customHeaderImage ? (
          <div className="mb-4 border-b-2 pb-3 text-center" style={{ borderColor: accent }}>
            <img
              src={cfg.customHeaderImage}
              alt="Custom DMC Letterhead"
              className="mx-auto max-h-28 w-full object-contain"
            />
            <div className="mt-2 font-serif text-sm font-bold uppercase tracking-wider" style={{ color: accent }}>
              {displaySubTitle} · {cfg.sessionLabel}
            </div>
          </div>
        ) : (
          <div className="mb-4 flex items-center justify-between gap-4 border-b-2 pb-3" style={{ borderColor: accent }}>
            <div
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 text-white"
              style={{ backgroundColor: accent, borderColor: '#ca8a04' }}
            >
              <Award className="h-8 w-8 text-amber-300" />
            </div>
            <div className="flex-1 text-center">
              <div className="font-serif text-base sm:text-lg font-extrabold uppercase tracking-wide" style={{ color: accent }}>
                {displayBoardTitle}
              </div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 mt-0.5">
                {academy} · {displaySubTitle}
              </div>
              <div
                className="mx-auto mt-1.5 inline-block rounded border px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white"
                style={{ backgroundColor: accent }}
              >
                {isUni ? 'Official Semester Transcript' : 'Detailed Marks Certificate'} — {cfg.sessionLabel}
              </div>
            </div>
            <div className="shrink-0">
              {dmc.student?.photo ? (
                <img
                  src={dmc.student.photo}
                  alt={dmc.student.name}
                  className="h-18 w-16 rounded border-2 object-cover"
                  style={{ borderColor: accent }}
                />
              ) : (
                <div
                  className="flex h-18 w-16 items-center justify-center rounded border-2 bg-slate-50 font-serif text-xl font-bold"
                  style={{ borderColor: accent, color: accent }}
                >
                  {(dmc.student?.name || 'S').charAt(0).toUpperCase()}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Candidate Identification Block */}
        <div className="mb-4 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded border border-slate-300 bg-slate-50/70 p-3 text-xs sm:grid-cols-3">
          <div>
            <span className="text-slate-500">Roll No:</span>{' '}
            <strong className="font-mono-num text-sm" style={{ color: accent }}>
              {dmc.student?.rollNo || '—'}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Registration ID:</span>{' '}
            <strong className="font-mono-num">{dmc.student?.id || dmc.result.studentId}</strong>
          </div>
          <div>
            <span className="text-slate-500">Result Date:</span>{' '}
            <strong className="font-mono-num">{dmc.result.date || dmc.exam?.date || '—'}</strong>
          </div>
          <div>
            <span className="text-slate-500">Candidate Name:</span>{' '}
            <strong className="uppercase">{dmc.student?.name || 'Unknown'}</strong>
          </div>
          <div>
            <span className="text-slate-500">Father&apos;s Name:</span>{' '}
            <strong className="uppercase">{dmc.student?.guardian || '—'}</strong>
          </div>
          <div>
            <span className="text-slate-500">Class / Exam:</span>{' '}
            <strong>{dmc.student?.className || dmc.exam?.className || '—'} ({dmc.exam?.name || 'Exam'})</strong>
          </div>
        </div>

        {/* BISE Swat Subject Marks Table */}
        <table className="w-full border-collapse border border-slate-400 text-xs">
          <thead>
            <tr className="text-white" style={{ backgroundColor: accent }}>
              <th className="border border-slate-400 px-2.5 py-2 text-center w-12">S.No</th>
              <th className="border border-slate-400 px-2.5 py-2 text-left">Subjects</th>
              <th className="border border-slate-400 px-2.5 py-2 text-right">Max Marks</th>
              <th className="border border-slate-400 px-2.5 py-2 text-right">Pass (33%)</th>
              <th className="border border-slate-400 px-2.5 py-2 text-right">Obtained</th>
              <th className="border border-slate-400 px-2.5 py-2 text-right">%</th>
              <th className="border border-slate-400 px-2.5 py-2 text-center">Remarks</th>
            </tr>
          </thead>
          <tbody>
            {dmc.subjects.map((row) => (
              <tr key={row.sno} className="odd:bg-white even:bg-slate-50/60">
                <td className="border border-slate-300 px-2.5 py-1.5 text-center font-mono-num">{row.sno}</td>
                <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{row.subject}</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">{row.maxMarks}</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num text-slate-600">{row.passMarks}</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num font-bold">{row.obtainedMarks}</td>
                <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono-num">{row.pct}%</td>
                <td
                  className={`border border-slate-300 px-2.5 py-1.5 text-center font-bold ${
                    row.status === 'Pass' ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {row.status}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-slate-100 font-bold">
              <td colSpan={2} className="border border-slate-400 px-2.5 py-2 text-right uppercase">
                Grand Total
              </td>
              <td className="border border-slate-400 px-2.5 py-2 text-right font-mono-num">{dmc.totalMax}</td>
              <td className="border border-slate-400 px-2.5 py-2 text-right font-mono-num">—</td>
              <td className="border border-slate-400 px-2.5 py-2 text-right font-mono-num text-sm" style={{ color: accent }}>
                {dmc.totalObtained}
              </td>
              <td className="border border-slate-400 px-2.5 py-2 text-right font-mono-num">{dmc.percentage}%</td>
              <td
                className={`border border-slate-400 px-2.5 py-2 text-center ${
                  dmc.resultDeclared === 'PASSED' ? 'text-emerald-800' : 'text-red-700'
                }`}
              >
                {dmc.resultDeclared}
              </td>
            </tr>
          </tfoot>
        </table>

        {/* Summary & Marks in Words */}
        <div className="mt-4 grid grid-cols-1 gap-2 rounded border border-slate-300 bg-slate-50 p-3 text-xs sm:grid-cols-2">
          <div>
            <span className="text-slate-600">Marks in Words:</span>{' '}
            <strong className="italic text-slate-900">{dmc.marksInWords}</strong>
          </div>
          <div className="sm:text-right font-mono-num">
            Grade: <strong style={{ color: accent }}>{dmc.grade}</strong> · Division:{' '}
            <strong>{dmc.division}</strong> · <span className="font-sans">{dmc.remarks}</span>
          </div>
        </div>

        {cfg.customCssNote && (
          <div className="mt-2 text-[11px] text-slate-600 italic">{cfg.customCssNote}</div>
        )}

        {/* Official Signatures */}
        <div className="mt-10 flex flex-wrap items-end justify-between gap-6 pt-4 text-xs">
          <div className="text-center">
            <div className="min-w-[160px] border-t border-slate-500 pt-1 font-semibold">Prepared &amp; Checked By</div>
          </div>
          <div className="text-center font-mono-num text-[10px] text-slate-500">
            DMC ID: {dmc.result.id} · Official Verification
          </div>
          <div className="text-center">
            {cfg.customSignatureImage && (
              <img
                src={cfg.customSignatureImage}
                alt="Authorized Signature"
                className="mx-auto mb-1 max-h-12 object-contain"
              />
            )}
            <div className="min-w-[180px] border-t border-slate-500 pt-1 font-semibold">{cfg.examControllerTitle}</div>
            <div className="text-[10px] text-slate-500">{cfg.principalTitle}</div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ===== INTERACTIVE SWAT BOARD DMC PREVIEW & CUSTOM ATTACHMENT STUDIO MODAL ===== */
export const SwatDmcModal: React.FC<{
  db: AcademyDB;
  result: ResultRecord;
  institutionScope?: InstitutionLevel;
  canCustomize: boolean;
  onUpdateDmcConfig: (config: DmcTemplateConfig) => void;
  onSaveTemplate?: (tpl: SavedDocumentTemplate) => void;
  onSelectTemplate?: (templateId: string | undefined) => void;
  onDeleteTemplate?: (templateId: string) => void;
  onPrintDmc: (result: ResultRecord) => void;
  onClose: () => void;
}> = ({
  db,
  result,
  institutionScope,
  canCustomize,
  onUpdateDmcConfig,
  onSaveTemplate,
  onSelectTemplate,
  onDeleteTemplate,
  onPrintDmc,
  onClose,
}) => {
  const [cfg, setCfg] = useState<DmcTemplateConfig>(() => getEffectiveDmcConfig(db));
  const [showStudio, setShowStudio] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const effectiveLevel = institutionScope || db.securityConfig?.institutionLevel || 'all';
  const levelFeatures = useMemo(() => getEducationLevelFeatures(effectiveLevel), [effectiveLevel]);

  const savedDmcTemplates = useMemo(
    () => (db.savedDocTemplates || []).filter((t) => t.kind === 'dmc'),
    [db.savedDocTemplates]
  );

  const handleImageAttachment = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'customHeaderImage' | 'customBackgroundImage' | 'customWatermarkImage' | 'customSignatureImage'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const maxW = field === 'customHeaderImage' || field === 'customBackgroundImage' ? 960 : 420;
    compressDocumentImage(file, maxW, (dataUrl) => {
      const next: DmcTemplateConfig = {
        ...cfg,
        styleMode: 'custom-attachment',
        [field]: dataUrl,
      };
      setCfg(next);
      onUpdateDmcConfig(next);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={levelFeatures.dmcTitle}
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">{levelFeatures.dmcTitle}</h2>
              <p className="text-[11px] text-slate-500">Auto-populated from Exam Results &amp; Student Register</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCustomize && (
              <button
                type="button"
                data-testid="dmc-customize-btn"
                onClick={() => setShowStudio((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Palette className="h-3.5 w-3.5" />
                {showStudio ? 'Hide Style Studio' : 'Customize / Attach DMC Style'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onPrintDmc(result)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Swat Board DMC modal"
              className="rounded-lg bg-slate-200 p-1.5 text-slate-700 hover:bg-slate-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showStudio && canCustomize && (
          <div className="border-b border-slate-200 bg-blue-50/50 p-4 text-xs space-y-3" data-testid="dmc-style-studio">
            {/* Saved DMC Templates Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-white p-3">
              <div className="flex items-center gap-2 min-w-[210px] flex-1">
                <label htmlFor="savedDmcSelect" className="font-bold text-slate-800 whitespace-nowrap">
                  Saved Styles:
                </label>
                <SmartSelect
                  id="savedDmcSelect"
                  value={db.activeDmcTemplateId || ''}
                  onChange={(e) => {
                    const tid = e.target.value;
                    if (!tid) {
                      onSelectTemplate?.(undefined);
                      return;
                    }
                    const found = savedDmcTemplates.find((t) => t.id === tid);
                    if (found?.dmcConfig) {
                      setCfg(found.dmcConfig);
                      onUpdateDmcConfig(found.dmcConfig);
                      onSelectTemplate?.(tid);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Active Draft Style ({savedDmcTemplates.length} saved)</option>
                  {savedDmcTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.dmcConfig?.styleMode === 'custom-attachment' ? 'Custom Image' : 'Swat Board'})
                    </option>
                  ))}
                </SmartSelect>
              </div>
              {db.activeDmcTemplateId && onDeleteTemplate && (
                <button
                  type="button"
                  onClick={() => onDeleteTemplate(db.activeDmcTemplateId!)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Saved
                </button>
              )}
              {onSaveTemplate && (
                <div className="flex items-center gap-1.5">
                  <SmartInput
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder="New style name (e.g. Swat Gold Seal)"
                    className="w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    data-testid="save-dmc-template-btn"
                    onClick={() => {
                      const clean = templateName.trim() || `DMC Style ${savedDmcTemplates.length + 1}`;
                      const nowIso = new Date().toISOString();
                      const tpl: SavedDocumentTemplate = {
                        id: uid('TPL'),
                        name: clean,
                        kind: 'dmc',
                        dmcConfig: cfg,
                        createdAt: nowIso,
                        updatedAt: nowIso,
                      };
                      onSaveTemplate(tpl);
                      onUpdateDmcConfig(cfg);
                      setTemplateName('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <Save className="h-3.5 w-3.5" /> Save As Style
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div>
                <label htmlFor="dmcStyleMode" className="mb-1 block font-semibold text-slate-700">DMC Style Mode</label>
                <SmartSelect
                  id="dmcStyleMode"
                  value={cfg.styleMode}
                  onChange={(e) => {
                    const next = { ...cfg, styleMode: e.target.value as DmcTemplateConfig['styleMode'] };
                    setCfg(next);
                    onUpdateDmcConfig(next);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="swat-board">Official BISE Swat Board Style</option>
                  <option value="custom-attachment">Custom Attached Letterhead / Frame</option>
                </SmartSelect>
              </div>
              <div>
                <label htmlFor="dmcBoardTitle" className="mb-1 block font-semibold text-slate-700">Board / Authority Header</label>
                <SmartInput
                  id="dmcBoardTitle"
                  value={cfg.boardTitle}
                  onChange={(e) => setCfg({ ...cfg, boardTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="dmcSession" className="mb-1 block font-semibold text-slate-700">Session Label</label>
                <SmartInput
                  id="dmcSession"
                  value={cfg.sessionLabel}
                  onChange={(e) => setCfg({ ...cfg, sessionLabel: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label htmlFor="dmcNote" className="mb-1 block font-semibold text-slate-700">Footer Note</label>
                <SmartInput
                  id="dmcNote"
                  value={cfg.customCssNote || ''}
                  onChange={(e) => setCfg({ ...cfg, customCssNote: e.target.value })}
                  placeholder="Optional DMC verification note..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 font-semibold text-blue-800 hover:bg-blue-50">
                <Upload className="h-3.5 w-3.5" />
                Header Letterhead
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  data-testid="dmc-upload-header"
                  onChange={(e) => handleImageAttachment(e, 'customHeaderImage')}
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-50">
                <Upload className="h-3.5 w-3.5" />
                Background Design
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  data-testid="dmc-upload-bg"
                  onChange={(e) => handleImageAttachment(e, 'customBackgroundImage')}
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                Watermark / Seal
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => handleImageAttachment(e, 'customWatermarkImage')}
                />
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                Signature Image
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => handleImageAttachment(e, 'customSignatureImage')}
                />
              </label>
              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                Accent:
                <input
                  type="color"
                  aria-label="DMC Accent Color"
                  value={cfg.accentColor}
                  onChange={(e) => setCfg({ ...cfg, accentColor: e.target.value })}
                  className="h-7 w-9 cursor-pointer rounded border border-slate-300"
                />
              </label>
              <button
                type="button"
                onClick={() => onUpdateDmcConfig(cfg)}
                className="ml-auto rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
              >
                Apply &amp; Save Active
              </button>
              <button
                type="button"
                onClick={() => {
                  const def = defaultDmcConfig();
                  setCfg(def);
                  onUpdateDmcConfig(def);
                  onSelectTemplate?.(undefined);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-100"
              >
                Reset Swat Style
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto bg-slate-100 p-5">
          <SwatDmcDocument
            db={{ ...db, dmcConfig: cfg, activeDmcTemplateId: undefined }}
            result={result}
            institutionScope={effectiveLevel}
          />
        </div>
      </div>
    </div>
  );
};

