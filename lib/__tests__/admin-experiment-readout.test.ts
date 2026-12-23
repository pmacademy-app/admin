import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CappedDb, type FakeRow } from './helpers/capped-db-fake'
import { installDataCacheFake } from './helpers/data-cache-fake'

let db: CappedDb
vi.mock('@/lib/supabase', () => ({ createServiceRoleClient: () => db }))

const { ExperimentReadoutService } = await import('@/lib/admin/experiment-readout-service')
const { REVALIDATABLE_ADMIN_TAGS } = await import('@/lib/admin/cache-tags')

const seed = (flags: Record<string, unknown> | null, users: FakeRow[] = []) => {
  db = new CappedDb({
    system_settings: flags ? [{ key: 'feature_flags', value: flags }] : [],
    users,
    user_lesson_progress: [],
    capstone_submissions: [],
  })
}
const learners = (n: number): FakeRow[] =>
  Array.from({ length: n }, (_, i) => ({ id: `user-${i}`, created_at: '2026-12-01T09:00:00Z' }))

beforeEach(() => seed(null))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the experiment readout', () => {
  it('says unknown when the database holds no value, whatever this server has in its environment', async () => {
    vi.stubEnv('CAPSTONE_THRESHOLD_EXPERIMENT_ENABLED', 'true')
    vi.stubEnv('RECUT_EXPERIMENT_TREATMENT_PCT', '50')
    seed({ EMAIL_ENABLED: true }, learners(10))

    const readout = await ExperimentReadoutService.getReadout()
    expect(readout.status).toEqual({
      recut: { running: false, state: 'unknown' },
      moduleEntry: { running: false, state: 'unknown' },
      capstoneThreshold: { running: false, state: 'unknown' },
      anyRunning: false,
    })
  })

  it('shows no groups for an experiment that is not running, and does not read learners for it', async () => {
    seed({ CAPSTONE_THRESHOLD_EXPERIMENT_ENABLED: false, RECUT_EXPERIMENT_ENABLED: true }, learners(568))

    const readout = await ExperimentReadoutService.getReadout()
    expect(readout.status.capstoneThreshold.state).toBe('off')
    expect(readout.status.recut.state).toBe('rolled_out')
    expect(readout.capstoneThreshold).toBeNull()
    expect(readout.recut).toBeNull()
    expect(readout.populationSize).toBeNull()
    expect(db.queriesFor('users')).toEqual([])
  })

  it('compares both groups for an experiment that is running', async () => {
    seed({ CAPSTONE_THRESHOLD_EXPERIMENT_ENABLED: true, CAPSTONE_THRESHOLD_TREATMENT_PCT: 50 }, learners(1_200))

    const readout = await ExperimentReadoutService.getReadout()
    expect(readout.status.capstoneThreshold).toEqual({ running: true, state: 'running' })
    expect(readout.populationSize).toBe(1_200)
    const { control, treatment } = readout.capstoneThreshold!
    expect(control.n + treatment.n).toBe(1_200)
    expect(control.n).toBeGreaterThan(400)
    expect(treatment.n).toBeGreaterThan(400)
    expect(readout.recut).toBeNull()
  })

  it('does not keep a failed read, and can be refreshed by an admin', async () => {
    const { entries, calls } = await installDataCacheFake()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    db.failing.set('system_settings', { message: 'timeout' })
    const failed = await ExperimentReadoutService.getReadout()
    expect(failed.failed).toBe(true)
    expect(failed.status.recut.state).toBe('unknown')
    expect(entries.size).toBe(0)

    db.failing.clear()
    expect((await ExperimentReadoutService.getReadout()).failed).toBeUndefined()
    expect(calls[0].options.tags?.every((tag) => (REVALIDATABLE_ADMIN_TAGS as readonly string[]).includes(tag))).toBe(true)
  })
})
