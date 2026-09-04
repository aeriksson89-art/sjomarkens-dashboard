import { z } from 'zod'

/**
 * Avkodning av uppling från The Things Stack och ChirpStack.
 *
 * Båda formaten stöds eftersom valet av nätverksserver görs per installation
 * och inte ska tvinga fram en kodändring. Rådatan sparas orörd i raw_payload
 * oavsett vilket format den kom i.
 */

export type DecodedUplink = {
  hwId: string
  /**
   * Sensorns egen tid. Vid datalogg efter nätbortfall ligger den långt före
   * mottagningstiden. Den skrivs som ts_device; ts_server sätter servern.
   */
  tsDevice: Date
  valueC: number
  batteryPct: number | null
}

const ttsSchema = z.object({
  end_device_ids: z.object({ dev_eui: z.string() }),
  received_at: z.string().optional(),
  uplink_message: z.object({
    frm_payload: z.string().optional(),
    decoded_payload: z.record(z.string(), z.unknown()).optional(),
    received_at: z.string().optional(),
    // Sensorns egen tidsstämpel när dataloggen levereras i efterhand.
    settings: z.object({ time: z.string().optional() }).optional(),
  }),
})

const chirpSchema = z.object({
  deviceInfo: z.object({ devEui: z.string() }),
  time: z.string().optional(),
  data: z.string().optional(),
  object: z.record(z.string(), z.unknown()).optional(),
})

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Fallback när nätverksservern inte har någon payload-formatterare:
 * int16 big-endian i tiondels grader, följt av batteriprocent.
 */
export function decodeRawBytes(base64: string): { valueC: number; batteryPct: number | null } {
  const buf = Buffer.from(base64, 'base64')
  if (buf.length < 2) throw new Error('Payload för kort')
  const raw = buf.readInt16BE(0)
  return {
    valueC: raw / 10,
    batteryPct: buf.length >= 3 ? buf.readUInt8(2) : null,
  }
}

function fromObject(obj: Record<string, unknown>): { valueC: number; batteryPct: number | null } | null {
  const valueC =
    num(obj.temperature) ?? num(obj.temperatureC) ?? num(obj.temp) ?? num(obj.tempC)
  if (valueC === null) return null
  return {
    valueC,
    batteryPct: num(obj.battery) ?? num(obj.batteryPct) ?? num(obj.battery_level),
  }
}

export function decodeUplink(body: unknown): DecodedUplink {
  const tts = ttsSchema.safeParse(body)
  if (tts.success) {
    const m = tts.data.uplink_message
    const decoded = m.decoded_payload ? fromObject(m.decoded_payload) : null
    const values = decoded ?? (m.frm_payload ? decodeRawBytes(m.frm_payload) : null)
    if (!values) throw new Error('Ingen temperatur i uppling')
    // Sensorns tid först, mottagningstid som sista utväg.
    const iso = m.settings?.time ?? m.received_at ?? tts.data.received_at
    return {
      hwId: tts.data.end_device_ids.dev_eui.toLowerCase(),
      tsDevice: iso ? new Date(iso) : new Date(),
      ...values,
    }
  }

  const chirp = chirpSchema.safeParse(body)
  if (chirp.success) {
    const decoded = chirp.data.object ? fromObject(chirp.data.object) : null
    const values = decoded ?? (chirp.data.data ? decodeRawBytes(chirp.data.data) : null)
    if (!values) throw new Error('Ingen temperatur i uppling')
    return {
      hwId: chirp.data.deviceInfo.devEui.toLowerCase(),
      tsDevice: chirp.data.time ? new Date(chirp.data.time) : new Date(),
      ...values,
    }
  }

  throw new Error('Okänt uplinkformat')
}
