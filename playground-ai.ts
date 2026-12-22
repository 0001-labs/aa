import type { Corrector } from './src/index'

export const correct: Corrector = async (text, { before, after, signal }) => {
  const response = await fetch('https://first-impala-987.convex.cloud/api/action', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ path: 'aiCorrection:playground', args: { text, before, after }, format: 'json' }),
  })
  const result = await response.json() as { status?: string; value?: unknown }
  if (result.status !== 'success' || typeof result.value !== 'string') throw new Error('Not corrected')
  return result.value
}
