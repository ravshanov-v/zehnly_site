import { useId } from 'react'

const SIZES = {
  sm: { mark: 'h-7 w-7', text: 'text-[15px]' },
  md: { mark: 'h-9 w-9', text: 'text-lg' },
  lg: { mark: 'h-11 w-11', text: 'text-2xl' },
}

export default function Logo({ size = 'md', className = '' }) {
  const { mark, text } = SIZES[size] ?? SIZES.md
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const baseId = `kredorium-base-${uid}`
  const rimId = `kredorium-rim-${uid}`
  const haloId = `kredorium-halo-${uid}`
  const facetId = `kredorium-facet-${uid}`
  const clipId = `kredorium-clip-${uid}`

  return (
    <div
      role="img"
      aria-label="Kredorium"
      className={`inline-flex select-none items-center gap-2.5 ${className}`}
    >
      <svg
        viewBox="0 0 36 36"
        aria-hidden="true"
        className={`shrink-0 ${mark}`}
        style={{ filter: 'drop-shadow(0 5px 14px rgba(56,189,248,0.22))' }}
      >
        <defs>
          <linearGradient id={baseId} x1="4" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
            <stop stopColor="#14284a" />
            <stop offset="1" stopColor="#0a1428" />
          </linearGradient>
          <linearGradient id={rimId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
            <stop stopColor="#7dd3fc" />
            <stop offset="0.5" stopColor="#38bdf8" />
            <stop offset="1" stopColor="#818cf8" />
          </linearGradient>
          <radialGradient id={haloId} cx="0.2" cy="0.02" r="0.9">
            <stop stopColor="#38bdf8" stopOpacity="0.34" />
            <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={facetId} x1="2" y1="32" x2="34" y2="4" gradientUnits="userSpaceOnUse">
            <stop stopColor="#38bdf8" stopOpacity="0.18" />
            <stop offset="1" stopColor="#818cf8" stopOpacity="0.03" />
          </linearGradient>
          <clipPath id={clipId}>
            <rect x="1" y="1" width="34" height="34" rx="11" />
          </clipPath>
        </defs>

        <rect x="1" y="1" width="34" height="34" rx="11" fill={`url(#${baseId})`} />
        <rect x="1" y="1" width="34" height="34" rx="11" fill={`url(#${haloId})`} />
        <g clipPath={`url(#${clipId})`}>
          <path d="M-2 29 38 7v11L-2 41Z" fill={`url(#${facetId})`} />
        </g>
        <rect
          x="1"
          y="1"
          width="34"
          height="34"
          rx="11"
          fill="none"
          stroke={`url(#${rimId})`}
          strokeWidth="1.6"
        />
        <rect
          x="3.1"
          y="3.1"
          width="29.8"
          height="29.8"
          rx="8.9"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.08"
        />

        <path
          d="M11 9.2v17.6M11 18l5.8-8.8M11 18l5.8 8.8"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20.4 9.2v17.6"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.45"
          strokeLinecap="round"
        />
        <path
          d="M20.4 9.2h3.1c1.8 0 2.9 1.1 2.9 2.8v1.8c0 1.7-1.1 2.8-2.9 2.8h-3.1"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M23.4 17.2 26.9 26.8"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.45"
          strokeLinecap="round"
        />

        <path
          d="m29.1 6.1.4 1.1 1.1.4-1.1.4-.4 1.1-.4-1.1-1.1-.4 1.1-.4.4-1.1Z"
          fill={`url(#${rimId})`}
        />
      </svg>

      <span
        aria-hidden="true"
        className={`font-display font-semibold leading-none tracking-[-0.05em] text-ink ${text}`}
      >
        kredorium
      </span>
    </div>
  )
}
