// TODO: kandidat för delat paket
/**
 * Minimal cron-matchning för avfrostningsscheman.
 *
 * Fem fält: minut timme dag-i-månad månad veckodag. Stöder *, listor, intervall
 * och steg. Ingen sekundupplösning — avfrostning schemaläggs i minuter.
 *
 * Schemat tolkas i butikens tidszon. En butik i Aten och en i Thessaloniki
 * ligger i samma zon idag, men schemat får inte bli fel den dagen kedjan växer
 * över en gräns.
 */

type Field = { min: number; max: number }

const FIELDS: Field[] = [
  { min: 0, max: 59 }, // minut
  { min: 0, max: 23 }, // timme
  { min: 1, max: 31 }, // dag i månad
  { min: 1, max: 12 }, // månad
  { min: 0, max: 6 },  // veckodag, 0 = söndag
]

function parseField(spec: string, field: Field): Set<number> {
  const out = new Set<number>()
  for (const part of spec.split(',')) {
    const [rangePart, stepPart] = part.split('/')
    const step = stepPart ? Number(stepPart) : 1
    if (!Number.isInteger(step) || step < 1) {
      throw new Error(`Ogiltigt steg i cron-fältet: ${part}`)
    }

    let from: number
    let to: number
    if (rangePart === '*') {
      from = field.min
      to = field.max
    } else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-').map(Number)
      from = a
      to = b
    } else {
      from = Number(rangePart)
      to = from
    }

    if (!Number.isInteger(from) || !Number.isInteger(to) || from < field.min || to > field.max) {
      throw new Error(`Ogiltigt cron-fält: ${part}`)
    }
    for (let v = from; v <= to; v += step) out.add(v)
  }
  return out
}

export type ParsedCron = Set<number>[]

export function parseCron(expr: string): ParsedCron {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) {
    throw new Error(`Cron måste ha fem fält, fick ${parts.length}: "${expr}"`)
  }
  return parts.map((p, i) => parseField(p, FIELDS[i]))
}

export type ZonedParts = {
  minute: number
  hour: number
  day: number
  month: number
  weekday: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    })
    formatters.set(timeZone, f)
  }
  return f
}

const WEEKDAYS: Record<string, number> = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
}

export function zonedParts(ts: number, timeZone: string): ZonedParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(ts))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0'
  const hour = Number(get('hour'))
  return {
    minute: Number(get('minute')),
    // Intl kan ge 24 för midnatt i vissa körtider.
    hour: hour === 24 ? 0 : hour,
    day: Number(get('day')),
    month: Number(get('month')),
    weekday: WEEKDAYS[get('weekday')] ?? 0,
  }
}

export function cronMatches(cron: ParsedCron, ts: number, timeZone: string): boolean {
  const p = zonedParts(ts, timeZone)
  const [minute, hour, dom, month, dow] = cron
  if (!minute.has(p.minute)) return false
  if (!hour.has(p.hour)) return false
  if (!month.has(p.month)) return false
  // Standard-cron: är både dag-i-månad och veckodag begränsade räcker det att
  // en av dem stämmer.
  const domRestricted = dom.size < 31
  const dowRestricted = dow.size < 7
  if (domRestricted && dowRestricted) return dom.has(p.day) || dow.has(p.weekday)
  if (domRestricted) return dom.has(p.day)
  if (dowRestricted) return dow.has(p.weekday)
  return true
}
