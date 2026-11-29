export function formatDuration(seconds?: number): string {
  if (!seconds) return '—'
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return minutes > 0
    ? `${minutes}m ${remainingSeconds}s`
    : `${remainingSeconds}s`
}

export function formatDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString()
}
