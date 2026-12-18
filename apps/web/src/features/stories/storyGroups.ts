import type { StoryListItem } from '@blinkweb/shared'

export interface StoryGroup {
  key: string
  owner: StoryListItem['owner']
  isOwner: boolean
  stories: StoryListItem[]
  latestCreatedAt: number
  hasUnviewed: boolean
}

export interface StoryUpdates {
  own: StoryGroup | null
  recent: StoryGroup[]
  viewed: StoryGroup[]
}

export function organizeStoryUpdates(items: StoryListItem[]): StoryUpdates {
  const grouped = new Map<string, StoryListItem[]>()
  for (const item of items) {
    const key = item.owner.username
    const stories = grouped.get(key) ?? []
    stories.push(item)
    grouped.set(key, stories)
  }

  const groups = Array.from(grouped, ([key, stories]) => {
    stories.sort((left, right) => left.createdAt - right.createdAt || left.storyId.localeCompare(right.storyId))
    return {
      key,
      owner: stories[0]!.owner,
      isOwner: stories[0]!.isOwner,
      stories,
      latestCreatedAt: stories[stories.length - 1]!.createdAt,
      hasUnviewed: stories.some((story) => !story.isViewed),
    }
  })

  const own = groups.find((group) => group.isOwner) ?? null
  const friends = groups
    .filter((group) => !group.isOwner)
    .sort((left, right) => right.latestCreatedAt - left.latestCreatedAt || left.key.localeCompare(right.key))

  return {
    own,
    recent: friends.filter((group) => group.hasUnviewed),
    viewed: friends.filter((group) => !group.hasUnviewed),
  }
}

export function timeAgo(timestamp: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
