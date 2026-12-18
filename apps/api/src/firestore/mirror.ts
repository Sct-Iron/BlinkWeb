import { mirrorOutboxEntrySchema, type BlinkRecord, type InboxItem, type MirrorOutboxEntry, type Story, type UserProfile } from '@blinkweb/shared'

export interface BlinkMirror {
  blinkId: string
  senderId: string
  recipientId: string
  status: BlinkRecord['status']
  durationSeconds: number
  createdAt: number
  updatedAt: number
  version: number
}

export interface BlinkMirrorWriter {
  upsertBlink(mirror: BlinkMirror): Promise<void>
}

export interface BlinkInboxReader {
  listInbox(recipientId: string): Promise<InboxItem[]>
}

export interface BlinkAuthorizationReader {
  authorizeBlinkRecipient(senderId: string, recipientInput: string): Promise<string | null>
}

export interface StoryStore {
  getStory(storyId: string): Promise<Story | null>
  createStory(story: Story): Promise<boolean>
  listStories(limit: number, status?: Story['status'], expiresAtBefore?: number): Promise<Story[]>
  canViewerAccessStory(viewerId: string, ownerId: string): Promise<boolean>
  getPublicProfile(uid: string): Promise<{ username: string; displayName: string; photoURL: string | null } | null>
  updateStoryIfVersion(story: Story, expectedVersion: number): Promise<boolean>
  hasViewerViewedStory(viewerId: string, storyId: string): Promise<boolean>
  recordStoryView(viewerId: string, storyId: string, viewedAt: number): Promise<void>
}

export interface ProfileStore {
  getProfile(uid: string): Promise<UserProfile | null>
  initializeProfile(uid: string, displayName: string, avatarPath?: string | null): Promise<UserProfile>
  isUsernameAvailable(username: string, uid: string): Promise<boolean>
  updateUsername(uid: string, username: string): Promise<UserProfile>
  updateAvatarPath(uid: string, avatarPath: string | null): Promise<UserProfile>
  getPublicProfile(uid: string): Promise<{ username: string; displayName: string; photoURL: string | null } | null>
  findPublicProfile(username: string): Promise<{ uid: string; username: string; displayName: string; photoURL: string | null } | null>
}

export interface BlinkMirrorStore extends BlinkMirrorWriter, BlinkInboxReader {}

export function mirrorFromOutbox(entry: MirrorOutboxEntry, record: BlinkRecord): BlinkMirror {
  const parsed = mirrorOutboxEntrySchema.parse(entry)
  return {
    blinkId: parsed.blinkId,
    senderId: record.senderId,
    recipientId: record.recipientId,
    status: parsed.state,
    durationSeconds: record.durationSeconds,
    createdAt: record.createdAt,
    updatedAt: parsed.createdAt,
    version: parsed.version,
  }
}

export class UnconfiguredBlinkMirrorStore implements BlinkMirrorStore, BlinkAuthorizationReader, StoryStore, ProfileStore {
  async upsertBlink(): Promise<void> {
    throw new Error('Firestore mirror is not configured.')
  }

  async listInbox(): Promise<InboxItem[]> {
    throw new Error('Firestore mirror is not configured.')
  }

  async authorizeBlinkRecipient(): Promise<string | null> {
    throw new Error('Firestore relationship authorization is not configured.')
  }

  async getStory(): Promise<Story | null> {
    throw new Error('Firestore Story storage is not configured.')
  }

  async createStory(): Promise<boolean> {
    throw new Error('Firestore Story storage is not configured.')
  }

  async listStories(): Promise<Story[]> {
    throw new Error('Firestore Story storage is not configured.')
  }

  async canViewerAccessStory(): Promise<boolean> {
    throw new Error('Firestore relationship authorization is not configured.')
  }

  async getProfile(): Promise<UserProfile | null> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async initializeProfile(): Promise<UserProfile> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async isUsernameAvailable(): Promise<boolean> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async updateUsername(): Promise<UserProfile> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async updateAvatarPath(): Promise<UserProfile> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async getPublicProfile(): Promise<{ username: string; displayName: string; photoURL: string | null } | null> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async findPublicProfile(): Promise<{ uid: string; username: string; displayName: string; photoURL: string | null } | null> {
    throw new Error('Firestore profile storage is not configured.')
  }

  async updateStoryIfVersion(): Promise<boolean> {
    throw new Error('Firestore Story storage is not configured.')
  }

  async hasViewerViewedStory(): Promise<boolean> {
    throw new Error('Firestore Story view storage is not configured.')
  }

  async recordStoryView(): Promise<void> {
    throw new Error('Firestore Story view storage is not configured.')
  }
}
