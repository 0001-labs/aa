/** Markdown stays lossless; only web, email and telephone destinations become links. */
export function navigationUrl(value: string): string | null {
  if (/[\u0000-\u001f\u007f]/.test(value)) return null
  try {
    const url = new URL(value, 'https://aa.invalid/')
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ? value : null
  } catch { return null }
}
