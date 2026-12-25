import React, { useEffect, useState } from 'react';
import { Copy, GraduationCap, Minus, Square, X } from 'lucide-react';

interface DesktopWindowBarProps {
  title: string;
}

/**
 * Slim custom frameless window bar shown only inside the Electron desktop app
 * on Sign-In and standalone Programmer Console screens so Minimize/Maximize/Close
 * buttons stay accessible everywhere.
 */
export const DesktopWindowBar: React.FC<DesktopWindowBarProps> = ({ title }) => {
  const isDesktop = typeof window !== 'undefined' && Boolean(window.bfaDesktop?.isDesktop);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktop || !window.bfaDesktop?.isWindowMaximized) return;
    void window.bfaDesktop.isWindowMaximized().then((m) => setIsMaximized(Boolean(m)));
  }, [isDesktop]);

  if (!isDesktop) return null;

  return (
    <div
      data-testid="desktop-titlebar"
      className="bfa-drag-region sticky top-0 z-50 grid h-10 grid-cols-[auto_1fr_auto] items-center border-b border-slate-200/80 bg-white/95 px-3 text-slate-900 shadow-xs print:hidden"
    >
      <div className="flex items-center gap-2 justify-self-start">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-blue-700 to-indigo-700 text-white">
          <GraduationCap className="h-3.5 w-3.5" />
        </div>
      </div>
      <div className="truncate text-center text-xs font-bold tracking-tight text-slate-800 px-2 select-none">
        {title}
      </div>
      <div className="flex items-center gap-0.5 justify-self-end bfa-no-drag">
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
    </div>
  );
};
