import { mirrorOutboxEntrySchema, type BlinkRecord, type InboxItem, type MirrorOutboxEntry } from '@blinkweb/shared'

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

export class UnconfiguredBlinkMirrorStore implements BlinkMirrorStore, BlinkAuthorizationReader {
  async upsertBlink(): Promise<void> {
    throw new Error('Firestore mirror is not configured.')
  }

  async listInbox(): Promise<InboxItem[]> {
    throw new Error('Firestore mirror is not configured.')
  }

  async authorizeBlinkRecipient(): Promise<string | null> {
    throw new Error('Firestore relationship authorization is not configured.')
  }
}
