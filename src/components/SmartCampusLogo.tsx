import React from 'react';

interface SmartCampusLogoProps {
  size?: number;
  className?: string;
}

/**
 * Custom geometric SmartCampus crest emblem:
 * sapphire-indigo institutional shield with open book/arch geometry and precision keystone accent.
 */
export const SmartCampusLogo: React.FC<SmartCampusLogoProps> = ({ size = 28, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <defs>
        <linearGradient id="scCrestBg" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1d4ed8" />
          <stop offset="55%" stopColor="#3730a3" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id="scHorizon" x1="10" y1="10" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93c5fd" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="10" fill="url(#scCrestBg)" />
      <rect x="2.75" y="2.75" width="34.5" height="34.5" rx="9.25" stroke="white" strokeOpacity="0.22" strokeWidth="1.5" />
      {/* Architectural campus roof / academic chevron */}
      <path
        d="M20 9L30.5 14.5L20 20L9.5 14.5L20 9Z"
        fill="url(#scHorizon)"
      />
      {/* Open campus book / twin pillars */}
      <path
        d="M12 18.8V26.2C12 27.1 12.6 27.9 13.5 28.2L18.8 30V21.9L12 18.8Z"
        fill="white"
        fillOpacity="0.92"
      />
      <path
        d="M28 18.8V26.2C28 27.1 27.4 27.9 26.5 28.2L21.2 30V21.9L28 18.8Z"
        fill="#bfdbfe"
      />
      {/* Keystone diamond accent */}
      <circle cx="20" cy="14.5" r="1.7" fill="#1e3a8a" />
      <path
        d="M29 21.5V26.5"
        stroke="#60a5fa"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
};
