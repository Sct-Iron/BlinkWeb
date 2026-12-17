import { useId } from 'react'
import './loading.css'

export interface LoadingScreenProps {
  label?: string
  fullScreen?: boolean
}

const SWOOSH = 'M18 50C0 64-2 80 20 82C60 84 105 60 128 31C100 54 60 70 36 71C20 71 10 62 18 50Z'

function LoaderMark() {
  const id = useId().replace(/:/g, '')

  return (
    <svg className="ld-mark" viewBox="0 0 150 90" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#8CF3F7" />
          <stop offset="1" stopColor="#12C4D6" />
        </linearGradient>
        <mask id={`m${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="150" height="90">
          <rect width="150" height="90" fill="#fff" />
          <path d={SWOOSH} fill="#000" stroke="#000" strokeWidth="5" strokeLinejoin="round" />
        </mask>
      </defs>

      <g className="ld-sparks" fill="none" stroke="#12C4D6" strokeWidth="6.5" strokeLinecap="round">
        <path d="M18 13l9 8" />
        <path d="M35 3l5 13" />
      </g>
      <g mask={`url(#m${id})`}>
        <g fill="none" stroke="#0A5E7A" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M26 66V40Q26 28 38 28H46Q49 28 51 25Q56 17 66 17H76Q86 17 91 25Q93 28 97 28H99Q111 28 111 40V44" />
          <path d="M66 79H99Q111 79 111 67V58" />
        </g>
        <g className="ld-lens">
          <ellipse cx="70" cy="46" rx="19" ry="17" fill="#0A5E7A" />
          <ellipse cx="63" cy="41.5" rx="3.6" ry="3" transform="rotate(-35 63 41.5)" fill="#fff" />
        </g>
      </g>
      <path className="ld-swoosh" d={SWOOSH} fill={`url(#g${id})`} />
      <g className="ld-plane">
        <path d="M149 5L112 15L124 22L137 37Z" fill="#06C4D8" />
        <path d="M124 22L149 5L128 28L122 31Z" fill="#8FF2F5" />
      </g>
    </svg>
  )
}

export function LoadingScreen({ label = 'Getting things ready', fullScreen = true }: LoadingScreenProps) {
  return (
    <div className={fullScreen ? 'ld ld-full' : 'ld'} role="status" aria-live="polite" aria-busy="true">
      <span className="ld-sr">{`Loading. ${label}.`}</span>
      <div className="ld-dots" aria-hidden="true" />
      <div className="ld-band ld-band-bright" aria-hidden="true" />
      <div className="ld-band ld-band-deep" aria-hidden="true" />
      <svg className="ld-star" viewBox="0 0 100 100" aria-hidden="true">
        <path d="M50 0L61 39L100 50L61 61L50 100L39 61L0 50L39 39Z" />
      </svg>

      <div className="ld-center" aria-hidden="true">
        <div className="ld-card"><LoaderMark /></div>
        <p className="ld-word">
          {[...'Loading'].map((character, index) => (
            <span key={`${character}-${index}`} style={{ animationDelay: `${index * 0.09}s` }}>{character}</span>
          ))}
        </p>
        <div className="ld-bar"><i /></div>
        <p className="ld-label">{label}</p>
      </div>
    </div>
  )
}
