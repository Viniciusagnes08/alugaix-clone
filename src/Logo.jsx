import React from 'react';

// Vemora mark: a roof line over an open doorway, drawn as one continuous stroke.
export function Mark({ size = 30 }) {
  return (
    <svg
      className="vh-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="10" fill="var(--brand, #c2502e)" />
      <path
        d="M8 15.5 16 8.5l8 7M11 13.2V23.5h10V13.2M14.2 23.5v-4.6a1.8 1.8 0 0 1 3.6 0v4.6"
        fill="none"
        stroke="#fff8ef"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Logo({ size = 30 }) {
  return (
    <span className="brand-lockup">
      <Mark size={size} />
      <span className="brand-word">
        Vemora <i>Host</i>
      </span>
    </span>
  );
}
