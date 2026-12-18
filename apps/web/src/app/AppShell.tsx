import { useEffect, useState, type ReactNode } from 'react'
import { WorkspaceIcon, type WorkspaceIconName } from './workspaceIcons'
import { LogoMark } from '../features/landing/BlinkLogo'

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

const titles: Record<WorkspaceTab, string> = {
  camera: 'Send a Blink',
  stories: 'Stories',
  inbox: 'Inbox',
  friends: 'Friends',
  profile: 'You',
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
    <img className="bw-avatar" src={me.avatarUrl} alt="" width={size} height={size} loading="lazy" decoding="async" />
  ) : (
    <span className="bw-avatar bw-avatar-fallback" style={{ width: size, height: size }} aria-hidden="true">
      {me.displayName.trim().charAt(0).toUpperCase() || me.username.charAt(0).toUpperCase()}
    </span>
  )
}

function Count({ value }: { value?: number }) {
  return value && value > 0
    ? <span className="bw-badge-count" aria-label={`${value} unopened`}>{value > 9 ? '9+' : value}</span>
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
    <aside className="bw-side">
      <div className="bw-side-head">
        <div className="bw-badge">
          <LogoMark className="bw-badge-mark" />
          <span className="bw-wordmark"><strong>Blink</strong><span>Web</span></span>
        </div>
      </div>
      <div className="bw-me">
        <button type="button" className="bw-me-btn" onClick={onProfile} aria-label="Open your profile" aria-current={profileActive || undefined}>
          <Avatar me={me} size={44} />
          <span><strong>{me.displayName}</strong><small>@{me.username}</small></span>
        </button>
        <button type="button" className="bw-icon-btn bw-add-friends-button" aria-label="Find friends" title="Find friends" onClick={() => setTab('friends')}>
          <WorkspaceIcon name="userPlus" size={20} />
        </button>
      </div>
      <div className="bw-side-scroll">
        {stories}
        <div className="bw-tabs" role="tablist" aria-label="Messages and friends">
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
      className="bw-app bw-desktop"
      data-immersive={props.immersive || undefined}
      data-story-immersive={storyImmersive || undefined}
    >
      <div className="bw-dots" aria-hidden="true" />
      <Sidebar
        me={props.me}
        tab={side}
        setTab={setSide}
        unreadCount={props.unreadCount}
        stories={<div className="bw-feature-slot bw-stories-row">{props.stories('row')}</div>}
        inbox={props.inbox}
        friends={props.friends}
        onProfile={() => setPickedView('profile')}
        profileActive={view === 'profile'}
      />
      <main className="bw-stage">
        <div className="bw-slab" aria-hidden="true" />
        <div className="bw-stage-inner">
          {view === 'profile' ? (
            <>
              <button type="button" className="bw-back" onClick={() => setPickedView('camera')}>
                <WorkspaceIcon name="back" size={18} />Back to camera
              </button>
              {props.profile}
            </>
          ) : (
            <>
              <h1 className="bw-stage-title">Send a Blink</h1>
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
    <div className="bw-app bw-mobile" data-tab={tab} data-immersive={props.immersive || props.storyImmersive || undefined}>
      <div className="bw-dots" aria-hidden="true" />
      {!props.immersive && !props.storyImmersive && (
        <header className="bw-topbar">
          <div className="bw-badge"><LogoMark className="bw-badge-mark" /></div>
          <h1 className="bw-title">{titles[tab]}</h1>
          <button type="button" className="bw-icon-btn bw-add-friends-button" aria-label="Find friends" title="Find friends" onClick={() => setTab('friends')}>
            <WorkspaceIcon name="userPlus" size={20} />
          </button>
        </header>
      )}
      <main className="bw-pane">
        <div hidden={tab !== 'inbox' || props.immersive || props.storyImmersive}>{props.inbox}</div>
        {tab !== 'inbox' || props.immersive || props.storyImmersive ? content : null}
      </main>
      {!props.immersive && !props.storyImmersive && (
        <nav className="bw-nav" aria-label="Main">
          {navigation.map((item) => (
            <button
              type="button"
              key={item.id}
              className={item.id === 'camera' ? 'bw-nav-btn bw-nav-cam' : 'bw-nav-btn'}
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
