import { useId } from 'react'

const SWOOSH = 'M18 50C0 64-2 80 20 82C60 84 105 60 128 31C100 54 60 70 36 71C20 71 10 62 18 50Z'

export function LogoMark({ className = 'public-logo-mark' }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  const gradientId = `sw-${id}`
  const maskId = `cut-${id}`

  return <svg className={className} viewBox="0 0 150 90" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={gradientId} x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" stopColor="#8CF3F7" />
        <stop offset="1" stopColor="var(--logo-cyan, #12C4D6)" />
      </linearGradient>
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="150" height="90">
        <rect width="150" height="90" fill="#fff" />
        <path d={SWOOSH} fill="#000" stroke="#000" strokeWidth="5" strokeLinejoin="round" />
      </mask>
    </defs>
    <g fill="none" stroke="var(--logo-cyan, #12C4D6)" strokeWidth="6.5" strokeLinecap="round">
      <path d="M18 13l9 8" />
      <path d="M35 3l5 13" />
    </g>
    <g mask={`url(#${maskId})`}>
      <g fill="none" stroke="var(--logo-navy, #0A5E7A)" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M26 66V40Q26 28 38 28H46Q49 28 51 25Q56 17 66 17H76Q86 17 91 25Q93 28 97 28H99Q111 28 111 40V44" />
        <path d="M66 79H99Q111 79 111 67V58" />
      </g>
      <ellipse cx="70" cy="46" rx="19" ry="17" fill="var(--logo-navy, #0A5E7A)" />
      <ellipse cx="63" cy="41.5" rx="3.6" ry="3" transform="rotate(-35 63 41.5)" fill="#fff" />
    </g>
    <path d={SWOOSH} fill={`url(#${gradientId})`} />
    <path d="M149 5L112 15L124 22L137 37Z" fill="#06C4D8" />
    <path d="M124 22L149 5L128 28L122 31Z" fill="#8FF2F5" />
  </svg>
}

export function BlinkLogo() {
  return <a className="public-logo" href="/" aria-label="BlinkWeb home"><LogoMark /><span className="public-wordmark"><strong>Blink</strong><span>Web</span></span></a>
}
