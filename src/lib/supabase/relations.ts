// TODO: kandidat för delat paket
/**
 * PostgREST returnerar en inbäddad relation som array även när den bara kan ge
 * en rad. Den här hjälparen plattar ut den, så att anropsplatsen slipper
 * hantera en array som aldrig har mer än ett element.
 */
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null
  return Array.isArray(value) ? (value[0] ?? null) : value
}
