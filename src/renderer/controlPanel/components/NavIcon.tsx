/**
 * NavIcon — small monochrome line icons for the control panel nav bar.
 * Icons inherit the button text color via `currentColor`.
 */
import React from 'react'

export type NavIconName = 'lock' | 'tv' | 'stats' | 'back' | 'logout' | 'sport' | 'legend'

const PATHS: Record<NavIconName, React.ReactNode> = {
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      <path d="M12 15v2" />
    </>
  ),
  tv: (
    <>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  stats: (
    <>
      <rect x="3" y="13" width="4" height="8" rx="1" />
      <rect x="10" y="8" width="4" height="13" rx="1" />
      <rect x="17" y="3" width="4" height="18" rx="1" />
    </>
  ),
  legend: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path d="M7 8h2M7 12h2M7 16h2M12 8h5M12 12h5M12 16h5" />
    </>
  ),
  back: <path d="M19 12H5M11 18l-6-6 6-6" />,
  logout: (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5M21 12H9" />
    </>
  ),
  sport: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3v18" />
      <path d="M5.7 5.7a12 12 0 0 1 0 12.6M18.3 5.7a12 12 0 0 0 0 12.6" />
    </>
  ),
}

export function NavIcon({ name, size = 16 }: { name: NavIconName; size?: number }): React.ReactElement {
  return (
    <svg
      className="cp-tabs__icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}

export default NavIcon
