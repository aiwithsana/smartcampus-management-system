import React, { memo } from 'react';
import { Eye, EyeOff, PanelBottomClose, PanelBottomOpen } from 'lucide-react';
import type { UserAccount } from '../types/academy';
import { getRoleTheme } from '../utils/roleThemes';
import { SmartCampusLogo } from './SmartCampusLogo';

interface FooterProps {
  user: UserAccount;
  autoHideBars?: boolean;
  hoverVisible?: boolean;
  footerHidden?: boolean;
  sidebarOffset?: boolean;
  onToggleAutoHideBars?: () => void;
  onToggleFooterHidden?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export const Footer: React.FC<FooterProps> = memo(({
  user,
  autoHideBars = false,
  hoverVisible = false,
  footerHidden = false,
  sidebarOffset = false,
  onToggleAutoHideBars,
  onToggleFooterHidden,
  onMouseEnter,
  onMouseLeave,
}) => {
  const roleTheme = getRoleTheme(user.role);
  const hiddenByAutoHide = autoHideBars && !hoverVisible;
  const hiddenManually = !autoHideBars && footerHidden && !hoverVisible;
  const isSlideHidden = hiddenByAutoHide || hiddenManually;
  const useOverlayPosition = autoHideBars || footerHidden;
  const leftOffsetClass = sidebarOffset ? 'left-0 lg:left-64' : 'left-0';

  return (
    <>
      {!autoHideBars && footerHidden && !hoverVisible && onToggleFooterHidden && (
        <div
          className={`fixed bottom-2 right-0 ${leftOffsetClass} z-30 flex justify-center pointer-events-none print:hidden transition-[left] duration-150`}
        >
          <button
            type="button"
            onClick={onToggleFooterHidden}
            data-testid="footer-show-btn"
            aria-label="Show footer"
            title="Show footer"
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-300/80 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-md backdrop-blur hover:bg-white hover:text-slate-900"
          >
            <PanelBottomOpen className="h-3.5 w-3.5 text-blue-700" />
            <span>Show Footer</span>
          </button>
        </div>
      )}
      <footer
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        data-testid="app-footer"
        className={`print:hidden fixed bottom-0 right-0 ${leftOffsetClass} ${
          useOverlayPosition
            ? `z-40 transition-[transform,left] duration-150 ${
                isSlideHidden ? 'translate-y-full pointer-events-none' : 'translate-y-0'
              }`
            : 'z-20 transition-[left] duration-150'
        } grid h-12 grid-cols-[1fr_auto_1fr] items-center gap-2 border-t px-3 lg:px-4 shadow-xs ${roleTheme.topbarClass}`}
      >
        {/* Left: Auto-Hide / Pin Bars control matching Topbar */}
        <div className="flex items-center gap-1.5 justify-self-start min-w-0">
          {onToggleAutoHideBars && (
            <button
              type="button"
              onClick={onToggleAutoHideBars}
              data-testid="footer-autohide-btn"
              title={autoHideBars ? 'Keep Header, Sidebar & Footer Pinned' : 'Auto-Hide Header, Sidebar & Footer'}
              className={`hidden sm:inline-flex h-7 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                autoHideBars
                  ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {autoHideBars ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              <span>{autoHideBars ? 'Pin Bars' : 'Auto-Hide'}</span>
            </button>
          )}
        </div>

        {/* Center: Software Name + Professional Logo */}
        <div
          className="flex items-center justify-center gap-2.5 justify-self-center select-none min-w-0"
          data-testid="footer-brand-center"
        >
          <SmartCampusLogo size={26} />
          <span className="truncate text-xs sm:text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
            SmartCampus Management System
          </span>
        </div>

        {/* Right: Hide Footer control (mirrors Sidebar collapse) */}
        <div className="flex items-center gap-1.5 justify-self-end shrink-0">
          {onToggleFooterHidden && !autoHideBars && (
            <button
              type="button"
              onClick={onToggleFooterHidden}
              data-testid="footer-hide-btn"
              aria-label={footerHidden ? 'Pin footer' : 'Hide footer'}
              title={footerHidden ? 'Pin footer' : 'Hide footer'}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <PanelBottomClose className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Hide Footer</span>
            </button>
          )}
        </div>
      </footer>
    </>
  );
});
Footer.displayName = 'Footer';
