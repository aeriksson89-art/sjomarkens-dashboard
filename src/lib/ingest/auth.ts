// TODO: kandidat för delat paket
import { timingSafeEqual } from 'node:crypto'

/**
 * Validering av avsändare. Delad hemlighet i header, jämförd i konstant tid.
 * Roteras genom miljövariabeln, utan omdeploy av koden.
 */
export function verifySecret(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
