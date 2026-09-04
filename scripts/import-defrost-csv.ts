/**
 * Import av avfrostningsscheman vid driftsättning.
 *
 * Kolumner: unit_code,cron,duration_min[,recovery_min]
 *
 *   FR-01,"0 2,14 * * *",25,30
 *
 * En enhet utan schema sätts inte live. Skriptet skriver ut vilka enheter som
 * fortfarande saknar schema efter importen — det är listan som avgör om
 * butiken kan driftsättas.
 *
 *   npm run import:defrost -- <site_id> <fil.csv>
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { parseCron } from '../src/lib/alarm/cron'

const [siteId, file] = process.argv.slice(2)
if (!siteId || !file) {
  console.error('Användning: npm run import:defrost -- <site_id> <fil.csv>')
  process.exit(1)
}

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

/** Minimal CSV: citattecken runt fält som innehåller komma. */
function splitCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
      else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { out.push(cur.trim()); cur = '' }
    else cur += ch
  }
  out.push(cur.trim())
  return out
}

async function main() {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '')
  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase())
  const idx = {
    code: header.indexOf('unit_code'),
    cron: header.indexOf('cron'),
    duration: header.indexOf('duration_min'),
    recovery: header.indexOf('recovery_min'),
  }
  if (idx.code < 0 || idx.cron < 0 || idx.duration < 0) {
    throw new Error('CSV måste ha kolumnerna unit_code, cron, duration_min')
  }

  const { data: units, error } = await db
    .from('units')
    .select('id, code')
    .eq('site_id', siteId)
  if (error) throw error
  const byCode = new Map((units ?? []).map((u) => [u.code, u.id]))

  const rows: Record<string, unknown>[] = []
  const problems: string[] = []

  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line)
    const code = cells[idx.code]
    const unitId = byCode.get(code)
    if (!unitId) { problems.push(`Okänd enhetskod: ${code}`); continue }

    const cron = cells[idx.cron]
    try {
      parseCron(cron)
    } catch (err) {
      // Ett schema som inte går att tolka undertrycker ingenting, och ska
      // därför aldrig importeras tyst.
      problems.push(`${code}: ${(err as Error).message}`)
      continue
    }

    rows.push({
      unit_id: unitId,
      cron,
      duration_min: Number(cells[idx.duration]),
      recovery_min: idx.recovery >= 0 && cells[idx.recovery] ? Number(cells[idx.recovery]) : 30,
      source: 'manual',
    })
  }

  if (rows.length > 0) {
    const { error: insertErr } = await db.from('defrost_windows').insert(rows)
    if (insertErr) throw insertErr
  }

  const { data: withWindows } = await db
    .from('defrost_windows')
    .select('unit_id, units!inner(site_id)')
    .eq('units.site_id', siteId)
  const covered = new Set((withWindows ?? []).map((w) => w.unit_id))
  const missing = (units ?? []).filter((u) => !covered.has(u.id))

  console.log(`Importerade ${rows.length} scheman.`)
  if (problems.length > 0) {
    console.log('\nProblem:')
    for (const p of problems) console.log('  ' + p)
  }
  if (missing.length > 0) {
    console.log('\nEnheter utan avfrostningsschema — kan inte sättas live:')
    for (const u of missing) console.log('  ' + u.code)
    process.exitCode = 1
  } else {
    console.log('\nAlla enheter har schema. Butiken kan driftsättas.')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
