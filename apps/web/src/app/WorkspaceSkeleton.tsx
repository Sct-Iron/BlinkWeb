import type { ReactNode } from 'react'

export type WorkspaceSection = 'camera' | 'stories' | 'inbox' | 'friends' | 'profile'

interface WorkspaceSkeletonProps {
  section: WorkspaceSection
  compact?: boolean
}

function SkeletonLine({ className = '' }: { className?: string }) {
  return <span className={`workspace-skeleton-line ${className}`} />
}

function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="workspace-skeleton-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="workspace-skeleton-row" key={index}>
          <span className="workspace-skeleton-avatar" />
          <span className="workspace-skeleton-row-copy">
            <SkeletonLine className="workspace-skeleton-line-medium" />
            <SkeletonLine className="workspace-skeleton-line-short" />
          </span>
          <SkeletonLine className="workspace-skeleton-line-tag" />
        </div>
      ))}
    </div>
  )
}

function SectionShape({ section }: { section: WorkspaceSection }): ReactNode {
  if (section === 'camera') {
    return (
      <>
        <div className="workspace-skeleton-camera" aria-hidden="true" />
        <div className="workspace-skeleton-camera-controls" aria-hidden="true">
          <SkeletonLine className="workspace-skeleton-control" />
          <SkeletonLine className="workspace-skeleton-control workspace-skeleton-control-round" />
          <SkeletonLine className="workspace-skeleton-control" />
        </div>
      </>
    )
  }

  if (section === 'stories') {
    return (
      <div className="workspace-skeleton-stories" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <span className="workspace-skeleton-story" key={index}>
            <span />
            <SkeletonLine className="workspace-skeleton-story-label" />
          </span>
        ))}
      </div>
    )
  }

  if (section === 'inbox') return <SkeletonRows count={5} />

  if (section === 'friends') {
    return (
      <>
        <SkeletonLine className="workspace-skeleton-search" />
        <SkeletonRows />
      </>
    )
  }

  return (
    <div className="workspace-skeleton-profile" aria-hidden="true">
      <span className="workspace-skeleton-profile-avatar" />
      <SkeletonLine className="workspace-skeleton-line-medium" />
      <SkeletonLine className="workspace-skeleton-search" />
      <SkeletonLine className="workspace-skeleton-search" />
    </div>
  )
}

export function WorkspaceSkeleton({ section, compact = false }: WorkspaceSkeletonProps) {
  const label = section === 'profile' ? 'profile' : section

  return (
    <div
      className={`workspace-skeleton workspace-skeleton-${section}${compact ? ' workspace-skeleton-compact' : ''}`}
      role="status"
      aria-label={`Loading ${label}`}
      aria-busy="true"
    >
      <span className="workspace-screen-reader-only">Loading {label}</span>
      {!compact && section !== 'camera' && section !== 'stories' && (
        <div className="workspace-skeleton-heading" aria-hidden="true">
          <SkeletonLine className="workspace-skeleton-heading-title" />
          <SkeletonLine className="workspace-skeleton-heading-action" />
        </div>
      )}
      <SectionShape section={section} />
    </div>
  )
}
