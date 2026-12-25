import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';
import { useDynamicSchemaOptional } from '../context/DynamicSchemaContext';

export interface ParsedSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
  isCustom?: boolean;
}

const CUSTOM_SELECT_PREFIX = 'bfaSmartSelectCustom_';
const CUSTOM_INPUT_PREFIX = 'bfaSmartInputCustom_';

function readStoredList(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function writeStoredList(key: string, items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(items.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

function parseSelectChildren(children: React.ReactNode, group?: string): ParsedSelectOption[] {
  const out: ParsedSelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!child) return;
    if (Array.isArray(child)) {
      out.push(...parseSelectChildren(child, group));
      return;
    }
    if (!React.isValidElement<{ children?: React.ReactNode; value?: string | number; label?: string; disabled?: boolean }>(child)) {
      return;
    }
    if (child.type === React.Fragment) {
      out.push(...parseSelectChildren(child.props.children, group));
      return;
    }
    if (child.type === 'optgroup') {
      const grp = child.props.label || group;
      out.push(...parseSelectChildren(child.props.children, grp));
      return;
    }
    if (child.type === 'option') {
      const text = extractNodeText(child.props.children).trim();
      const val =
        child.props.value !== undefined && child.props.value !== null
          ? String(child.props.value)
          : text;
      out.push({
        value: val,
        label: text || val || 'Select',
        disabled: Boolean(child.props.disabled),
        group,
      });
    }
  });
  return out;
}

function splitLayoutClasses(className = ''): { wrapper: string; control: string } {
  const tokens = className.split(/\s+/).filter(Boolean);
  const wrapperTokens: string[] = [];
  const controlTokens: string[] = [];

  for (const tk of tokens) {
    const bare = tk.replace(/^(?:sm|md|lg|xl|2xl):/, '');
    if (
      /^w-/.test(bare) ||
      /^min-w-/.test(bare) ||
      /^max-w-/.test(bare) ||
      /^flex-/.test(bare) ||
      /^grow/.test(bare) ||
      /^shrink/.test(bare) ||
      /^col-span-/.test(bare) ||
      /^basis-/.test(bare)
    ) {
      wrapperTokens.push(tk);
    } else {
      controlTokens.push(tk);
    }
  }

  const hasWidth = wrapperTokens.some((t) => /^(?:sm:|md:|lg:|xl:)?(?:w-|flex-)/.test(t));
  if (!hasWidth) {
    wrapperTokens.push('w-auto');
  }

  return {
    wrapper: wrapperTokens.join(' '),
    control: controlTokens.join(' '),
  };
}

function computePopoverRect(anchor: HTMLElement, minWidth = 240, maxHeight = 290): {
  top: number;
  left: number;
  width: number;
} {
  const rect = anchor.getBoundingClientRect();
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const width = Math.min(vw - 16, Math.max(rect.width, minWidth));
  let left = rect.left;
  if (left + width > vw - 8) {
    left = Math.max(8, vw - width - 8);
  }
  const spaceBelow = vh - rect.bottom - 8;
  const top =
    spaceBelow >= Math.min(220, maxHeight) || rect.top < 220
      ? Math.min(vh - 80, rect.bottom + 4)
      : Math.max(8, rect.top - maxHeight - 4);
  return { top, left, width };
}

export interface SmartSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  listKey?: string;
  customStorageKey?: string;
  allowSearch?: boolean;
  allowCustom?: boolean;
  onCustomOptionAdded?: (newValue: string) => void;
}

export const SmartSelect: React.FC<SmartSelectProps> = ({
  id,
  name,
  value,
  defaultValue,
  onChange,
  children,
  className = '',
  disabled = false,
  required = false,
  listKey,
  customStorageKey,
  allowSearch = true,
  allowCustom = true,
  onCustomOptionAdded,
  title,
  'aria-label': ariaLabel,
  ...rest
}) => {
  const reactId = useId();
  const dynamicCtx = useDynamicSchemaOptional();
  const staticOptions = useMemo(() => parseSelectChildren(children), [children]);

  const effectiveListKey = useMemo(() => {
    const raw = listKey || customStorageKey;
    return raw ? String(raw).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) : '';
  }, [listKey, customStorageKey]);

  const storageKey = useMemo(() => {
    const rawKey =
      effectiveListKey ||
      id ||
      name ||
      ariaLabel ||
      staticOptions.find((o) => o.value)?.value ||
      reactId;
    return `${CUSTOM_SELECT_PREFIX}${String(rawKey).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`;
  }, [effectiveListKey, id, name, ariaLabel, staticOptions, reactId]);

  const [customOptions, setCustomOptions] = useState<string[]>(() => readStoredList(storageKey));
  useEffect(() => {
    setCustomOptions(readStoredList(storageKey));
  }, [storageKey]);

  const dbCustomOptions = useMemo(() => {
    if (!dynamicCtx || !effectiveListKey) return [];
    return dynamicCtx.listOptions[effectiveListKey] || [];
  }, [dynamicCtx, effectiveListKey]);

  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [newCustomText, setNewCustomText] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 240,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const currentVal = value !== undefined ? String(value) : defaultValue !== undefined ? String(defaultValue) : '';

  const mergedCustomOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of [...dbCustomOptions, ...customOptions]) {
      const clean = String(item || '').trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
    return out;
  }, [dbCustomOptions, customOptions]);

  const allOptions = useMemo(() => {
    const seen = new Set(staticOptions.map((o) => o.value.toLowerCase()));
    const customMapped: ParsedSelectOption[] = mergedCustomOptions
      .filter((c) => !seen.has(c.toLowerCase()))
      .map((c) => ({ value: c, label: c, isCustom: true }));
    if (
      currentVal &&
      !seen.has(currentVal.toLowerCase()) &&
      !mergedCustomOptions.some((c) => c.toLowerCase() === currentVal.toLowerCase())
    ) {
      customMapped.unshift({ value: currentVal, label: currentVal, isCustom: true });
    }
    return [...staticOptions, ...customMapped];
  }, [staticOptions, mergedCustomOptions, currentVal]);

  const selectedOption = allOptions.find((o) => o.value === currentVal) || allOptions[0];

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.group && o.group.toLowerCase().includes(q))
    );
  }, [allOptions, searchQuery]);

  const updatePos = () => {
    if (!triggerRef.current) return;
    setPos(computePopoverRect(triggerRef.current, 250, 305));
  };

  useEffect(() => {
    if (!open) return;
    updatePos();
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 20);
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open]);

  const emitChange = (nextValue: string) => {
    if (!onChange) return;
    const synthetic = {
      target: { value: nextValue, id: id || '', name: name || '' },
      currentTarget: { value: nextValue, id: id || '', name: name || '' },
    } as unknown as React.ChangeEvent<HTMLSelectElement>;
    onChange(synthetic);
  };

  const handleSelectOption = (opt: ParsedSelectOption) => {
    if (opt.disabled) return;
    emitChange(opt.value);
    setOpen(false);
    setSearchQuery('');
  };

  const handleAddCustom = () => {
    const clean = newCustomText.trim();
    if (!clean) return;
    if (
      !customOptions.some((x) => x.toLowerCase() === clean.toLowerCase()) &&
      !staticOptions.some((s) => s.value.toLowerCase() === clean.toLowerCase())
    ) {
      const updated = [clean, ...customOptions];
      setCustomOptions(updated);
      writeStoredList(storageKey, updated);
    }
    if (dynamicCtx && effectiveListKey && !staticOptions.some((s) => s.value.toLowerCase() === clean.toLowerCase())) {
      dynamicCtx.addListOption(effectiveListKey, clean);
    }
    onCustomOptionAdded?.(clean);
    emitChange(clean);
    setNewCustomText('');
    setSearchQuery('');
    setOpen(false);
  };

  const handleRemoveCustom = (val: string, ev: React.MouseEvent) => {
    ev.stopPropagation();
    const updated = customOptions.filter((x) => x !== val);
    setCustomOptions(updated);
    writeStoredList(storageKey, updated);
    if (dynamicCtx && effectiveListKey) {
      dynamicCtx.removeListOption(effectiveListKey, val);
    }
  };

  const triggerClasses =
    className || 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
  const { wrapper: selWrapper, control: selControl } = splitLayoutClasses(triggerClasses);

  return (
    <>
      <div className={`relative inline-flex min-w-0 max-w-full items-center ${selWrapper}`}>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          disabled={disabled}
          title={title || 'Click to search or add custom option'}
          onClick={() => {
            if (disabled) return;
            setOpen((v) => !v);
          }}
          data-smart-select="true"
          className={`w-full min-w-0 overflow-hidden ${selControl} inline-flex items-center justify-between gap-1.5 text-left ${
            disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
          }`}
          {...(rest as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        >
          <span className="min-w-0 flex-1 truncate">{selectedOption ? selectedOption.label : 'Select'}</span>
          <span className="ml-1 inline-flex shrink-0 items-center gap-0.5 text-slate-400">
            <Search className="h-3 w-3" />
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
        </button>
        {required && (
          <input
            tabIndex={-1}
            aria-hidden="true"
            required
            value={currentVal}
            onChange={() => {}}
            className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
          />
        )}
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            className="fixed z-[120] overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl"
          >
            {allowSearch && (
              <div className="border-b border-slate-100 bg-slate-50/90 p-2">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dropdown options..."
                    aria-label="Search dropdown options"
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear option search"
                      className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div role="listbox" className="max-h-52 overflow-y-auto p-1 text-xs">
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-3 text-center text-[11px] text-slate-500">
                  No matching options. Create a custom option below.
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const selected = opt.value === currentVal;
                  return (
                    <div
                      key={`${opt.value}-${idx}`}
                      role="option"
                      aria-selected={selected}
                      onClick={() => handleSelectOption(opt)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                        opt.disabled
                          ? 'cursor-not-allowed text-slate-400'
                          : selected
                          ? 'bg-blue-50 font-semibold text-blue-800'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="truncate">
                        {opt.label}
                        {opt.isCustom && (
                          <span className="ml-1.5 rounded bg-indigo-50 px-1 py-0.5 text-[9px] font-semibold text-indigo-700">
                            Custom
                          </span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {selected && <Check className="h-3.5 w-3.5 text-blue-600" />}
                        {opt.isCustom && mergedCustomOptions.includes(opt.value) && (
                          <button
                            type="button"
                            onClick={(ev) => handleRemoveCustom(opt.value, ev)}
                            title="Remove custom option"
                            aria-label={`Remove ${opt.label}`}
                            className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {allowCustom && (
              <div className="border-t border-slate-100 bg-slate-50/90 p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newCustomText}
                    onChange={(e) => setNewCustomText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustom();
                      }
                    }}
                    placeholder="Add new item to list..."
                    aria-label="Add new item to list"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustom}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3 w-3" />
                    Add to List
                  </button>
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};

export interface SmartInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  customStorageKey?: string;
  quickOptions?: string[];
  disableFieldHelper?: boolean;
}

const SKIPPED_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'file',
  'hidden',
  'password',
  'range',
  'color',
  'submit',
  'button',
  'reset',
]);

export const SmartInput: React.FC<SmartInputProps> = ({
  id,
  name,
  type = 'text',
  value,
  defaultValue,
  onChange,
  className = '',
  customStorageKey,
  quickOptions = [],
  disableFieldHelper = false,
  placeholder,
  'aria-label': ariaLabel,
  disabled,
  ...rest
}) => {
  const reactId = useId();
  const shouldSkip = disableFieldHelper || SKIPPED_INPUT_TYPES.has(type);

  const storageKey = useMemo(() => {
    const rawKey = customStorageKey || id || name || ariaLabel || placeholder || reactId;
    return `${CUSTOM_INPUT_PREFIX}${String(rawKey).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`;
  }, [customStorageKey, id, name, ariaLabel, placeholder, reactId]);

  const [savedPresets, setSavedPresets] = useState<string[]>(() => readStoredList(storageKey));
  useEffect(() => {
    if (!shouldSkip) {
      setSavedPresets(readStoredList(storageKey));
    }
  }, [storageKey, shouldSkip]);

  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [customVal, setCustomVal] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 240,
  });

  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const allPresets = useMemo(() => {
    const seen = new Set<string>();
    const list: { value: string; isCustom: boolean }[] = [];
    for (const s of savedPresets) {
      if (!seen.has(s)) {
        seen.add(s);
        list.push({ value: s, isCustom: true });
      }
    }
    for (const q of quickOptions) {
      if (!seen.has(q)) {
        seen.add(q);
        list.push({ value: q, isCustom: false });
      }
    }
    return list;
  }, [savedPresets, quickOptions]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return allPresets;
    return allPresets.filter((p) => p.value.toLowerCase().includes(q));
  }, [allPresets, searchText]);

  useEffect(() => {
    if (!open || !wrapRef.current) return;
    const update = () => {
      if (!wrapRef.current) return;
      setPos(computePopoverRect(wrapRef.current, 240, 260));
    };
    update();
    const timer = window.setTimeout(() => searchRef.current?.focus(), 20);
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  if (shouldSkip) {
    return (
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        className={className}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        {...rest}
      />
    );
  }

  const emitFill = (nextVal: string) => {
    if (onChange) {
      const synthetic = {
        target: { value: nextVal, id: id || '', name: name || '' },
        currentTarget: { value: nextVal, id: id || '', name: name || '' },
      } as unknown as React.ChangeEvent<HTMLInputElement>;
      onChange(synthetic);
    }
  };

  const handleSaveCustom = () => {
    const clean = (customVal || searchText || String(value ?? '')).trim();
    if (!clean) return;
    if (!savedPresets.includes(clean)) {
      const next = [clean, ...savedPresets];
      setSavedPresets(next);
      writeStoredList(storageKey, next);
    }
    emitFill(clean);
    setCustomVal('');
    setSearchText('');
    setOpen(false);
  };

  const handleRemovePreset = (val: string, ev: React.MouseEvent) => {
    ev.stopPropagation();
    const next = savedPresets.filter((x) => x !== val);
    setSavedPresets(next);
    writeStoredList(storageKey, next);
  };

  const { wrapper, control } = splitLayoutClasses(className);
  const isPickerType = type === 'date' || type === 'time' || type === 'datetime-local';

  return (
    <>
      <div ref={wrapRef} className={`relative inline-flex min-w-0 max-w-full items-center ${wrapper}`}>
        <input
          id={id}
          name={name}
          type={type}
          value={value}
          defaultValue={defaultValue}
          onChange={onChange}
          placeholder={placeholder}
          aria-label={ariaLabel}
          disabled={disabled}
          className={`w-full min-w-0 ${control} ${isPickerType ? 'pr-11' : 'pr-6'}`}
          {...rest}
        />
        {!disabled && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setOpen((v) => !v)}
            title="Search or add custom option for this field"
            aria-label={`Search or add custom option for ${ariaLabel || placeholder || id || 'field'}`}
            data-smart-input-btn="true"
            className={`absolute ${
              isPickerType ? 'right-6' : 'right-1'
            } top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-blue-600`}
          >
            <Search className="h-3 w-3" />
          </button>
        )}
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            className="fixed z-[120] overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl"
          >
            <div className="border-b border-slate-100 bg-slate-50/90 p-2">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  ref={searchRef}
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filtered.length > 0) {
                        emitFill(filtered[0].value);
                        setOpen(false);
                      } else if (searchText.trim()) {
                        emitFill(searchText.trim());
                        setOpen(false);
                      }
                    }
                  }}
                  placeholder="Search saved values..."
                  aria-label="Search saved field values"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto p-1 text-xs">
              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-center text-[11px] text-slate-500">
                  No saved options yet — save a custom option below.
                </div>
              ) : (
                filtered.map((item) => (
                  <div
                    key={item.value}
                    onClick={() => {
                      emitFill(item.value);
                      setOpen(false);
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-blue-50 hover:text-blue-800"
                  >
                    <span className="truncate">{item.value}</span>
                    {item.isCustom && (
                      <button
                        type="button"
                        onClick={(ev) => handleRemovePreset(item.value, ev)}
                        title="Remove saved option"
                        className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-slate-100 bg-slate-50/90 p-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customVal}
                  onChange={(e) => setCustomVal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveCustom();
                    }
                  }}
                  placeholder="Save own custom option..."
                  aria-label="Save custom field option"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveCustom}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3 w-3" />
                  Save
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export interface SmartTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  customStorageKey?: string;
  quickOptions?: string[];
  disableFieldHelper?: boolean;
}

export const SmartTextarea: React.FC<SmartTextareaProps> = ({
  id,
  name,
  value,
  defaultValue,
  onChange,
  className = '',
  customStorageKey,
  quickOptions = [],
  disableFieldHelper = false,
  placeholder,
  'aria-label': ariaLabel,
  disabled,
  ...rest
}) => {
  const reactId = useId();
  const storageKey = useMemo(() => {
    const rawKey = customStorageKey || id || name || ariaLabel || placeholder || reactId;
    return `${CUSTOM_INPUT_PREFIX}ta_${String(rawKey).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)}`;
  }, [customStorageKey, id, name, ariaLabel, placeholder, reactId]);

  const [savedPresets, setSavedPresets] = useState<string[]>(() => readStoredList(storageKey));
  useEffect(() => {
    if (!disableFieldHelper) {
      setSavedPresets(readStoredList(storageKey));
    }
  }, [storageKey, disableFieldHelper]);

  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [customVal, setCustomVal] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 260,
  });

  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const allPresets = useMemo(() => {
    const seen = new Set<string>();
    const list: { value: string; isCustom: boolean }[] = [];
    for (const s of savedPresets) {
      if (!seen.has(s)) {
        seen.add(s);
        list.push({ value: s, isCustom: true });
      }
    }
    for (const q of quickOptions) {
      if (!seen.has(q)) {
        seen.add(q);
        list.push({ value: q, isCustom: false });
      }
    }
    return list;
  }, [savedPresets, quickOptions]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return allPresets;
    return allPresets.filter((p) => p.value.toLowerCase().includes(q));
  }, [allPresets, searchText]);

  useEffect(() => {
    if (!open || !wrapRef.current) return;
    const update = () => {
      if (!wrapRef.current) return;
      setPos(computePopoverRect(wrapRef.current, 260, 260));
    };
    update();
    const timer = window.setTimeout(() => searchRef.current?.focus(), 20);
    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  if (disableFieldHelper) {
    return (
      <textarea
        id={id}
        name={name}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        className={className}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        {...rest}
      />
    );
  }

  const emitFill = (nextVal: string) => {
    if (onChange) {
      const synthetic = {
        target: { value: nextVal, id: id || '', name: name || '' },
        currentTarget: { value: nextVal, id: id || '', name: name || '' },
      } as unknown as React.ChangeEvent<HTMLTextAreaElement>;
      onChange(synthetic);
    }
  };

  const handleSaveCustom = () => {
    const clean = (customVal || searchText || String(value ?? '')).trim();
    if (!clean) return;
    if (!savedPresets.includes(clean)) {
      const next = [clean, ...savedPresets];
      setSavedPresets(next);
      writeStoredList(storageKey, next);
    }
    emitFill(clean);
    setCustomVal('');
    setSearchText('');
    setOpen(false);
  };

  const handleRemovePreset = (val: string, ev: React.MouseEvent) => {
    ev.stopPropagation();
    const next = savedPresets.filter((x) => x !== val);
    setSavedPresets(next);
    writeStoredList(storageKey, next);
  };

  const { wrapper, control } = splitLayoutClasses(className);

  return (
    <>
      <div ref={wrapRef} className={`relative w-full min-w-0 max-w-full ${wrapper}`}>
        <textarea
          id={id}
          name={name}
          value={value}
          defaultValue={defaultValue}
          onChange={onChange}
          placeholder={placeholder}
          aria-label={ariaLabel}
          disabled={disabled}
          className={`w-full min-w-0 ${control} pr-7`}
          {...rest}
        />
        {!disabled && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setOpen((v) => !v)}
            title="Search or add custom option for this field"
            aria-label={`Search or add custom option for ${ariaLabel || placeholder || id || 'text field'}`}
            data-smart-input-btn="true"
            className="absolute right-1.5 top-2 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-blue-600"
          >
            <Search className="h-3 w-3" />
          </button>
        )}
      </div>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            className="fixed z-[120] overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl"
          >
            <div className="border-b border-slate-100 bg-slate-50/90 p-2">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  ref={searchRef}
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filtered.length > 0) {
                        emitFill(filtered[0].value);
                        setOpen(false);
                      } else if (searchText.trim()) {
                        emitFill(searchText.trim());
                        setOpen(false);
                      }
                    }
                  }}
                  placeholder="Search saved snippets..."
                  aria-label="Search saved snippets"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-40 overflow-y-auto p-1 text-xs">
              {filtered.length === 0 ? (
                <div className="px-3 py-2 text-center text-[11px] text-slate-500">
                  No saved snippets yet — save a custom option below.
                </div>
              ) : (
                filtered.map((item) => (
                  <div
                    key={item.value}
                    onClick={() => {
                      emitFill(item.value);
                      setOpen(false);
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-slate-700 hover:bg-blue-50 hover:text-blue-800"
                  >
                    <span className="truncate">{item.value}</span>
                    {item.isCustom && (
                      <button
                        type="button"
                        onClick={(ev) => handleRemovePreset(item.value, ev)}
                        title="Remove saved snippet"
                        className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-slate-100 bg-slate-50/90 p-2">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customVal}
                  onChange={(e) => setCustomVal(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveCustom();
                    }
                  }}
                  placeholder="Save own custom option..."
                  aria-label="Save custom text option"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveCustom}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3 w-3" />
                  Save
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
