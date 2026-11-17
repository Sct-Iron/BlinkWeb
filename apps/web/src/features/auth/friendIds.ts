export function friendRequestId(fromUid: string, toUid: string): string {
  return `${fromUid}_${toUid}`
}
