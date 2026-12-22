import { appTile, useAppIcon } from '../appIcon'
import { MARK } from '../../../shared/logo'

export function Logo({ size = 28, className = 'text-accent' }: { size?: number; className?: string }) {
  return (
    <svg data-testid="logo" role="img" aria-label="Panda" width={size} height={size} viewBox="0 0 100 100" className={`shrink-0 ${className}`}>
      <path fill="currentColor" fillRule="evenodd" d={MARK} />
    </svg>
  )
}

export function Wordmark({ height = 32 }: { height?: number }) {
  return (
    <span data-testid="wordmark" role="img" aria-label="Panda" className="inline-flex shrink-0 items-center gap-1.5" style={{ height }}>
      <Logo size={height} />
      <span aria-hidden="true" style={{ fontSize: height * 0.9, lineHeight: 1, fontWeight: 650, letterSpacing: '-0.02em' }}>Panda</span>
    </span>
  )
}

export function AppIcon({ className }: { className: string; onboarding?: boolean }) {
  return <picture className={className}><img src={appTile(useAppIcon(), false)} alt="" className="size-full" /></picture>
}
