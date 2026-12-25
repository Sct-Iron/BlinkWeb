/** Stable for both members, independent of who created or opened the conversation. */
export function createConversationId(firstUid: string, secondUid: string): string {
  return [firstUid, secondUid].sort().join('~')
}
