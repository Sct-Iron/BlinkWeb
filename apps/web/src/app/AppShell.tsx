import { useEffect, useState, type ReactNode } from 'react'
import { WorkspaceIcon, type WorkspaceIconName } from './workspaceIcons'
import { BlinkLogo, LogoMark } from '../features/landing/BlinkLogo'

export type WorkspaceTab = 'inbox' | 'friends' | 'camera' | 'stories' | 'profile'

export interface WorkspaceMe {
  username: string
  displayName: string
  avatarUrl?: string | null
}

interface AppShellProps {
  me: WorkspaceMe
  camera: ReactNode
  stories: (layout: 'row' | 'grid') => ReactNode
  inbox: ReactNode
  friends: ReactNode
  profile: ReactNode
  unreadCount?: number
  immersive?: boolean
  storyImmersive?: boolean
  initialTab?: WorkspaceTab
}

const navigation: Array<{ id: WorkspaceTab; label: string; icon: WorkspaceIconName }> = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox' },
  { id: 'friends', label: 'Friends', icon: 'users' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'stories', label: 'Stories', icon: 'stories' },
  { id: 'profile', label: 'You', icon: 'user' },
]

const mobileTitles: Record<WorkspaceTab, string> = {
  camera: 'Send a Blink',
  stories: 'Stories',
  inbox: 'Your inbox',
  friends: 'Friends',
  profile: 'User profile',
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false)

  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])

  return matches
}

function Avatar({ me, size = 44 }: { me: WorkspaceMe; size?: number }) {
  return me.avatarUrl ? (
    <img className="workspace-avatar" src={me.avatarUrl} alt="" width={size} height={size} loading="lazy" decoding="async" />
  ) : (
    <span className="workspace-avatar workspace-avatar-fallback" style={{ width: size, height: size }} aria-hidden="true">
      {me.displayName.trim().charAt(0).toUpperCase() || me.username.charAt(0).toUpperCase()}
    </span>
  )
}

function Count({ value }: { value?: number }) {
  return value && value > 0
    ? <span className="workspace-badge-count" aria-label={`${value} unopened`}>{value > 9 ? '9+' : value}</span>
    : null
}

function Sidebar({
  me,
  tab,
  setTab,
  unreadCount,
  stories,
  inbox,
  friends,
  onProfile,
  profileActive,
}: {
  me: WorkspaceMe
  tab: 'inbox' | 'friends'
  setTab: (tab: 'inbox' | 'friends') => void
  unreadCount?: number
  stories: ReactNode
  inbox: ReactNode
  friends: ReactNode
  onProfile: () => void
  profileActive: boolean
}) {
  return (
    <aside className="workspace-sidebar">
      <div className="workspace-sidebar-header">
        <div className="workspace-badge">
          <LogoMark className="workspace-badge-mark" />
          <span className="workspace-wordmark"><strong>Blink</strong><span>Web</span></span>
        </div>
      </div>
      <div className="workspace-current-user">
        <button type="button" className="workspace-current-user-button" onClick={onProfile} aria-label="Open your profile" aria-current={profileActive || undefined}>
          <Avatar me={me} size={44} />
          <span><strong>{me.displayName}</strong><small>@{me.username}</small></span>
        </button>
        <button type="button" className="workspace-icon-button workspace-add-friends-button" aria-label="Find friends" title="Find friends" onClick={() => setTab('friends')}>
          <WorkspaceIcon name="userPlus" size={20} />
        </button>
      </div>
      <div className="workspace-sidebar-scroll">
        {stories}
        <div className="workspace-tabs" role="tablist" aria-label="Messages and friends">
          <button type="button" role="tab" aria-selected={tab === 'inbox'} onClick={() => setTab('inbox')}>
            <WorkspaceIcon name="inbox" size={18} />Inbox<Count value={unreadCount} />
          </button>
          <button type="button" role="tab" aria-selected={tab === 'friends'} onClick={() => setTab('friends')}>
            <WorkspaceIcon name="users" size={18} />Friends
          </button>
        </div>
        <div role="tabpanel">
          <div hidden={tab !== 'inbox'}>{inbox}</div>
          <div hidden={tab !== 'friends'}>{friends}</div>
        </div>
      </div>
    </aside>
  )
}

function DesktopShell({ props }: { props: AppShellProps }) {
  const [side, setSide] = useState<'inbox' | 'friends'>(props.initialTab === 'friends' ? 'friends' : 'inbox')
  const [pickedView, setPickedView] = useState<'camera' | 'profile'>(props.initialTab === 'profile' ? 'profile' : 'camera')
  const view = props.immersive ? 'camera' : pickedView
  const storyImmersive = props.storyImmersive === true

  return (
    <div
      className="workspace-app workspace-desktop"
      data-immersive={props.immersive || undefined}
      data-story-immersive={storyImmersive || undefined}
    >
      <div className="workspace-dots" aria-hidden="true" />
      <Sidebar
        me={props.me}
        tab={side}
        setTab={setSide}
        unreadCount={props.unreadCount}
        stories={<div className="workspace-feature-slot workspace-stories-row">{props.stories('row')}</div>}
        inbox={props.inbox}
        friends={props.friends}
        onProfile={() => setPickedView('profile')}
        profileActive={view === 'profile'}
      />
      <main className="workspace-stage">
        <div className="workspace-slab" aria-hidden="true" />
        <div className="workspace-stage-inner">
          {view === 'profile' ? (
            <>
              <button type="button" className="workspace-back" onClick={() => setPickedView('camera')}>
                <WorkspaceIcon name="back" size={18} />Back to camera
              </button>
              {props.profile}
            </>
          ) : (
            <>
              <h1 className="workspace-stage-title">Send a Blink</h1>
              {props.camera}
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function MobileShell({ props }: { props: AppShellProps }) {
  const [tab, setTab] = useState<WorkspaceTab>(props.initialTab ?? 'camera')
  const content = props.storyImmersive
    ? props.stories('grid')
    : props.immersive || tab === 'camera'
      ? props.camera
      : tab === 'stories'
        ? props.stories('grid')
        : tab === 'inbox'
          ? props.inbox
          : tab === 'friends'
            ? props.friends
            : props.profile

  return (
    <div className="workspace-app workspace-mobile" data-tab={tab} data-immersive={props.immersive || props.storyImmersive || undefined}>
      <div className="workspace-dots" aria-hidden="true" />
      {!props.immersive && !props.storyImmersive && (
        <header className="workspace-topbar">
          <div className="workspace-badge"><BlinkLogo /></div>
          <button type="button" className="workspace-icon-button workspace-add-friends-button" aria-label="Find friends" title="Find friends" onClick={() => setTab('friends')}>
            <WorkspaceIcon name="userPlus" size={20} />
          </button>
        </header>
      )}
      <main className="workspace-pane">
        {!props.immersive && !props.storyImmersive && (
          <h1 className="workspace-mobile-section-title">{mobileTitles[tab]}</h1>
        )}
        <div hidden={tab !== 'inbox' || props.immersive || props.storyImmersive}>{props.inbox}</div>
        {tab !== 'inbox' || props.immersive || props.storyImmersive ? content : null}
      </main>
      {!props.immersive && !props.storyImmersive && (
        <nav className="workspace-navigation" aria-label="Main">
          {navigation.map((item) => (
            <button
              type="button"
              key={item.id}
              className={item.id === 'camera' ? 'workspace-navigation-button workspace-navigation-camera-button' : 'workspace-navigation-button'}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
              aria-label={item.id === 'inbox' && props.unreadCount
                ? `Inbox, ${props.unreadCount} unopened`
                : item.label}
            >
              {item.id === 'profile'
                ? <Avatar me={props.me} size={24} />
                : <WorkspaceIcon name={item.icon} size={item.id === 'camera' ? 26 : 22} />}
              <span>{item.label}</span>
              {item.id === 'inbox' && <Count value={props.unreadCount} />}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

export function AppShell(props: AppShellProps) {
  const desktop = useMediaQuery('(min-width: 900px)')
  return desktop ? <DesktopShell props={props} /> : <MobileShell props={props} />
}
