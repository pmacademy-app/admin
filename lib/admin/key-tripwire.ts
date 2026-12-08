/**
 * Decoy keys (honeytokens). Each one is planted somewhere an intruder looks for credentials
 * and is never used by anything legitimate, so any request presenting one means that place
 * leaked. The request gets the same 401 a bad key gets; the admins get an alert naming the
 * decoy, so they know which place was read.
 *
 * Only SHA-256 hashes are stored here, so this file does not reveal the planted values.
 * Add a decoy: generate a value in the planted file's own style, put its hash below with
 * where it was planted, and plant it. Never reuse a value and never give one a real
 * provider's format (GitHub secret scanning and providers act on those).
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { getTrustedClientIp } from '@/lib/security/client-ip'
import { deliverOutOfBandAlert } from '@/lib/monitoring/out-of-band-alert'
import { createServiceRoleClient } from '@/lib/supabase'

export interface DecoyKey {
  id: string
  /** SHA-256 of the planted value, lowercase hex. */
  sha256: string
  /** Where the value is planted, for the alert. */
  plantedIn: string
}

export const DECOY_KEYS: readonly DecoyKey[] = [
  {
    id: 'export-script-2026-12',
    sha256: 'd16757c917238fd7d6bd8ab448fd181f9aaa48cf9118efc66b4a7fc646845b50',
    plantedIn: 'admin repo, scripts/ops/export-learners.sh (ADMIN_EXPORT_KEY)',
  },
]

const DIGESTS = DECOY_KEYS.map((d) => ({ decoy: d, digest: Buffer.from(d.sha256, 'hex') }))

/** The decoy this value is, or null. Constant time per comparison. */
export function matchDecoy(value: string | null | undefined): DecoyKey | null {
  if (!value) return null
  const digest = createHash('sha256').update(value.trim()).digest()
  for (const entry of DIGESTS) {
    if (entry.digest.length === digest.length && timingSafeEqual(entry.digest, digest)) return entry.decoy
  }
  return null
}

/** Every place a caller might put a key: common headers and query parameters. */
export function presentedKeys(request: Request): string[] {
  const keys: string[] = []
  const auth = request.headers.get('authorization')
  if (auth) keys.push(auth.replace(/^(Bearer|Token|Basic)\s+/i, ''))
  for (const name of ['x-admin-key', 'x-api-key', 'api-key']) {
    const v = request.headers.get(name)
    if (v) keys.push(v)
  }
  const url = new URL(request.url)
  for (const name of ['key', 'api_key', 'apikey', 'token']) {
    const v = url.searchParams.get(name)
    if (v) keys.push(v)
  }
  return keys
}

export function findDecoy(request: Request): DecoyKey | null {
  for (const key of presentedKeys(request)) {
    const hit = matchDecoy(key)
    if (hit) return hit
  }
  return null
}

/** One alert per decoy and caller per window, per instance; the log line is always written. */
export const ALERT_WINDOW_MS = 10 * 60 * 1000
const lastAlert = new Map<string, number>()

export function resetTripwireStateForTests(): void {
  lastAlert.clear()
}

export interface DecoyHit {
  decoy: DecoyKey
  ip: string | null
  userAgent: string | null
  method: string
  path: string
}

export function describeHit(request: Request, decoy: DecoyKey): DecoyHit {
  return {
    decoy,
    ip: getTrustedClientIp(request),
    userAgent: request.headers.get('user-agent')?.slice(0, 200) ?? null,
    method: request.method,
    path: new URL(request.url).pathname,
  }
}

async function notifyAdminsInApp(hit: DecoyHit, hourKey: string): Promise<void> {
  const db = createServiceRoleClient()
  const { data } = await db.from('users').select('id').eq('is_admin', true).limit(100)
  if (!Array.isArray(data) || data.length === 0) return
  const { createInAppNotification } = await import('@/lib/notifications/in-app/service')
  await Promise.all(
    (data as Array<{ id: string }>).map((admin) =>
      createInAppNotification({
        userId: admin.id,
        idempotencyKey: `decoy:${hit.decoy.id}:${hourKey}:${admin.id}`,
        category: 'security',
        title: 'A decoy key was used',
        body: `Someone used the decoy key planted in ${hit.decoy.plantedIn}. Treat that place as leaked.`,
        actionUrl: '/admin/security',
      }).catch(() => undefined)
    )
  )
}

/** Logs the hit and alerts the admins. Never throws: the caller still answers 401. */
export async function reportDecoyHit(hit: DecoyHit, now = Date.now()): Promise<'alerted' | 'throttled'> {
  console.error('[tripwire] decoy key used', {
    decoy: hit.decoy.id,
    ip: hit.ip,
    userAgent: hit.userAgent,
    method: hit.method,
    path: hit.path,
  })

  const throttleKey = `${hit.decoy.id}|${hit.ip ?? 'unknown'}`
  const last = lastAlert.get(throttleKey)
  if (last !== undefined && now - last < ALERT_WINDOW_MS) return 'throttled'
  lastAlert.set(throttleKey, now)

  const hourKey = new Date(now).toISOString().slice(0, 13)
  await Promise.allSettled([
    deliverOutOfBandAlert({
      incidentId: `decoy-${hit.decoy.id}-${hourKey}`,
      severity: 'critical',
      kind: 'decoy_key_used',
      domain: 'security',
      operation: 'security.decoy_key',
      message:
        `Decoy key "${hit.decoy.id}" was used (${hit.method} ${hit.path}) from ${hit.ip ?? 'an unknown address'}. ` +
        `It was planted in ${hit.decoy.plantedIn}, so treat that place as read by someone outside.`,
      nextAction: 'Find how that place leaked, rotate any real secret stored near it, then plant a new decoy.',
      fingerprint: `decoy:${hit.decoy.id}`,
    }),
    notifyAdminsInApp(hit, hourKey),
  ])
  return 'alerted'
}
