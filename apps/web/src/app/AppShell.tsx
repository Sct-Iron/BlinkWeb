import { useEffect, useState, type ReactNode } from 'react'
import { WorkspaceIcon, type WorkspaceIconName } from './workspaceIcons'
import { BlinkLogo, LogoMark } from '../features/landing/BlinkLogo'

export type WorkspaceTab = 'inbox' | 'friends' | 'camera' | 'stories' | 'profile'

export interface WorkspaceMe {
  username: string
}

interface AppShellProps {
  me: WorkspaceMe
  camera: ReactNode
  stories: (layout: 'row' | 'grid', onStoryPublished: () => void) => ReactNode
  onStoryPublished: () => void
  inbox: ReactNode
  friends: ReactNode
  profile: ReactNode
  unreadCount?: number
  immersive?: boolean
  storyImmersive?: boolean
  inboxConversationOpen?: boolean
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
  const initial = me.username.trim().charAt(0).toUpperCase() || '?'
  return <span className="workspace-avatar workspace-avatar-fallback" style={{ width: size, height: size }} aria-label={`${me.username}'s avatar`}>{initial}</span>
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
  friends,
  onProfile,
  profileActive,
}: {
  me: WorkspaceMe
  tab: 'inbox' | 'friends' | 'camera'
  setTab: (tab: 'inbox' | 'friends' | 'camera') => void
  unreadCount?: number
  stories: ReactNode
  friends: ReactNode
  onProfile: () => void
  profileActive: boolean
}) {
  return (
    <aside className="workspace-sidebar">
      <div className="workspace-sidebar-header">
        <a className="workspace-badge" href="/" aria-label="BlinkWeb home">
          <LogoMark className="workspace-badge-mark" />
          <span className="workspace-wordmark"><strong>Blink</strong><span>Web</span></span>
        </a>
      </div>
      <div className="workspace-current-user">
        <button type="button" className="workspace-current-user-button" onClick={onProfile} aria-label="Open your profile" aria-current={profileActive || undefined}>
          <Avatar me={me} size={44} />
          <span><strong>{me.username}</strong><small>@{me.username}</small></span>
        </button>
        <button type="button" className="workspace-icon-button workspace-add-friends-button" aria-label="Find friends" title="Find friends" onClick={() => setTab('friends')}>
          <WorkspaceIcon name="userPlus" size={20} />
        </button>
      </div>
      <div className="workspace-sidebar-scroll">
        {stories}
        <div className="workspace-tabs" role="tablist" aria-label="Inbox, friends, and camera">
          <button type="button" id="workspace-inbox-tab" role="tab" aria-controls="workspace-inbox-panel" aria-selected={tab === 'inbox'} onClick={() => setTab('inbox')}>
            <WorkspaceIcon name="inbox" size={18} />Inbox<Count value={unreadCount} />
          </button>
          <button type="button" id="workspace-friends-tab" role="tab" aria-controls="workspace-friends-panel" aria-selected={tab === 'friends'} onClick={() => setTab('friends')}>
            <WorkspaceIcon name="users" size={18} />Friends
          </button>
          <button type="button" role="tab" aria-selected={tab === 'camera'} onClick={() => setTab('camera')}>
            <WorkspaceIcon name="camera" size={18} />Camera
          </button>
        </div>
        <div id="workspace-friends-panel" role="tabpanel" aria-labelledby="workspace-friends-tab" hidden={tab !== 'friends'}>{friends}</div>
      </div>
    </aside>
  )
}

function DesktopShell({ props }: { props: AppShellProps }) {
  const [side, setSide] = useState<'inbox' | 'friends' | 'camera'>(props.initialTab === 'friends' ? 'friends' : props.initialTab === 'inbox' ? 'inbox' : 'camera')
  const [pickedView, setPickedView] = useState<'camera' | 'profile'>(props.initialTab === 'profile' ? 'profile' : 'camera')
  const view = props.immersive ? 'camera' : pickedView
  const storyImmersive = props.storyImmersive === true
  const inboxActive = side === 'inbox' && view === 'camera' && !props.immersive && !storyImmersive

  return (
    <div
      className="workspace-app workspace-desktop"
      data-immersive={props.immersive || undefined}
      data-story-immersive={storyImmersive || undefined}
    >
      <Sidebar
        me={props.me}
        tab={side}
        setTab={(tab) => { setSide(tab); setPickedView('camera') }}
        unreadCount={props.unreadCount}
        stories={<div className="workspace-feature-slot workspace-stories-row">{props.stories('row', props.onStoryPublished)}</div>}
        friends={side === 'friends' ? props.friends : null}
        onProfile={() => setPickedView('profile')}
        profileActive={view === 'profile'}
      />
      <main
        id="workspace-inbox-panel"
        className="workspace-stage"
        data-view={inboxActive ? 'inbox' : undefined}
        role={inboxActive ? 'tabpanel' : undefined}
        aria-labelledby={inboxActive ? 'workspace-inbox-tab' : undefined}
      >
        <div
          className={`workspace-stage-inner${inboxActive ? ' workspace-stage-inner-inbox' : ''}`}
        >
          {inboxActive ? props.inbox : view === 'profile' ? (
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
  const [visitedInbox, setVisitedInbox] = useState(tab === 'inbox')
  const showMobileChrome = !props.immersive
    && !props.storyImmersive
    && !(tab === 'inbox' && props.inboxConversationOpen)
  const storyContent = props.stories('grid', () => {
    setTab('camera')
    props.onStoryPublished()
  })
  const content = props.storyImmersive
    ? storyContent
    : props.immersive || tab === 'camera'
      ? props.camera
      : tab === 'stories'
        ? storyContent
        : tab === 'inbox'
          ? props.inbox
          : tab === 'friends'
            ? props.friends
            : props.profile

  return (
    <div className="workspace-app workspace-mobile" data-tab={tab} data-immersive={props.immersive || props.storyImmersive || undefined}>
      {showMobileChrome && (
        <header className="workspace-topbar">
          <div className="workspace-badge"><BlinkLogo /></div>
          <button type="button" className="workspace-icon-button workspace-add-friends-button" aria-label="Find friends" title="Find friends" onClick={() => setTab('friends')}>
            <WorkspaceIcon name="userPlus" size={20} />
          </button>
        </header>
      )}
      <main className="workspace-pane">
        {showMobileChrome && (
          <h1 className="workspace-mobile-section-title">{mobileTitles[tab]}</h1>
        )}
        {visitedInbox && (
          <div hidden={tab !== 'inbox' || props.immersive || props.storyImmersive}>{props.inbox}</div>
        )}
        {tab !== 'inbox' || props.immersive || props.storyImmersive ? content : null}
      </main>
      {showMobileChrome && (
        <nav className="workspace-navigation" aria-label="Main">
          {navigation.map((item) => (
            <button
              type="button"
              key={item.id}
              className={item.id === 'camera' ? 'workspace-navigation-button workspace-navigation-camera-button' : 'workspace-navigation-button'}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => {
                if (item.id === 'inbox') setVisitedInbox(true)
                setTab(item.id)
              }}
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
