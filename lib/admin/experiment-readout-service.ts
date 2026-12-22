import { createServiceRoleClient } from '../supabase'
import { fetchAllRows } from '@/lib/db/pagination'
import { cacheWithMaxAge } from './bounded-cache'
import { ADMIN_CACHE_TAGS } from './cache-tags'
import { getLessonIdsForModule, getModuleSlugForLessonId } from '@/lib/curriculum-registry'
import {
  computeRecutExperimentSummary,
  type RecutExperimentSummary,
  type RecutExperimentUserRow,
} from './recut-experiment'
import {
  computeModuleEntryExperimentSummary,
  type ModuleEntryExperimentSummary,
  type ModuleEntryExperimentUserRow,
} from './module-entry-experiment'
import {
  computeCapstoneThresholdExperimentSummary,
  type CapstoneThresholdExperimentSummary,
  type CapstoneThresholdExperimentUserRow,
} from './capstone-threshold-experiment'
import { getRecutExperimentConfig, type RecutExperimentConfig } from '@/lib/academy/experiment'
import { getModuleEntryUnlockConfig, type ModuleEntryUnlockConfig } from '@/lib/academy/module-entry-unlock'
import { getCapstoneThresholdConfig, type CapstoneThresholdConfig } from '@/lib/capstone-threshold-experiment'

/**
 * Phase 8.1 — experiment readout service (server-side, Phase 2 funnel layer).
 *
 * The Phase 4 recut, Phase 6 module-entry unlock and Phase 7 capstone-threshold experiments each
 * shipped a *pure* aggregator (recut's was added in Phase 8.1) but were wired to nothing, so none of
 * them could be concluded. This service is the row-assembly counterpart to `FunnelService`: it reads
 * the authoritative, server-side rows the app already writes (`users`, `user_lesson_progress`,
 * `capstone_submissions`), assembles ONE row per learner in a small number of grouped fetches, and
 * calls the three existing aggregators. It invents no metric and duplicates no experiment arithmetic
 * — every number comes back out of the aggregators.
 *
 * No GA4, no new event stream, no schema change: assignment for all three experiments is a
 * deterministic function of `users.id` (+ `created_at` for cohort-gated ones), so the arms are
 * reconstructed here without any persisted assignment.
 *
 * The switches themselves are environment variables of the learner site, which this server cannot
 * see (its own environment says nothing about them). An experiment therefore only has a known state
 * when `system_settings.feature_flags` holds its switch, under the same name as the environment
 * variable. Otherwise its state is `unknown`. Only an experiment that is running is compared.
 *
 * Cost: aggregate reads over `user_lesson_progress` can be sizeable, so they only happen while an
 * experiment is running, and the result is cached for 5 minutes. Access is
 * admin-only by construction: the only caller is an RSC inside the `(console)` route group, which
 * `AdminConsoleLayout` gates before it runs. There is deliberately no API route, so no learner-facing
 * surface can reach this data.
 */

/** Label the admin view shows for any experiment with no live arm comparison. */
export const NOT_RUNNING_LABEL = 'Not running'

const READOUT_CACHE_SECONDS = 300

/**
 * Whether an experiment has a live control-vs-treatment comparison.
 *
 * - `running`: enabled with a split strictly between 0% and 100%, so both arms receive learners.
 * - `rolled_out`: enabled at 100%, so every learner is treated. Per owner decision D5 this is the
 *   permanent state of the Phase 4 recut and the Phase 6 module-entry unlock: they are features
 *   behind a kill switch, not experiments.
 * - `off`: kill switch set (or a 0% split), so every learner is control.
 * - `unknown`: the switch is not stored in the database, so the admin cannot tell.
 */
export type ExperimentRunState = 'running' | 'rolled_out' | 'off' | 'unknown'

export interface ExperimentStatus {
  running: boolean
  state: ExperimentRunState
}

export interface ExperimentStatuses {
  recut: ExperimentStatus
  moduleEntry: ExperimentStatus
  capstoneThreshold: ExperimentStatus
  /** True when at least one of the three has a live arm comparison. */
  anyRunning: boolean
}

/**
 * Pure: classifies one flag config. A cohort start date at 100% still leaves a live comparison
 * (learners created before it stay control), so it counts as running.
 */
export function getExperimentStatus(config: {
  enabled: boolean
  treatmentPercent: number
  cohortStartMs?: number | null
}): ExperimentStatus {
  if (!config.enabled) return { running: false, state: 'off' }
  const pct = Math.max(0, Math.min(100, config.treatmentPercent))
  if (pct <= 0) return { running: false, state: 'off' }
  if (pct >= 100 && (config.cohortStartMs ?? null) === null) {
    return { running: false, state: 'rolled_out' }
  }
  return { running: true, state: 'running' }
}

/** What the database holds for each experiment. Null: its switch is not stored. */
interface StoredConfigs {
  recut: RecutExperimentConfig | null
  moduleEntry: ModuleEntryUnlockConfig | null
  capstoneThreshold: CapstoneThresholdConfig | null
}

const NOTHING_STORED: StoredConfigs = { recut: null, moduleEntry: null, capstoneThreshold: null }

/** Reads the experiment switches from the database. Throws when the read fails. */
async function fetchStoredConfigs(): Promise<StoredConfigs> {
  const { data, error } = await createServiceRoleClient()
    .from('system_settings')
    .select('value')
    .eq('key', 'feature_flags')
    .maybeSingle()
  if (error) throw new Error(`feature_flags: ${error.message}`)

  const flags = data?.value && typeof data.value === 'object' && !Array.isArray(data.value) ? data.value : {}
  // The experiment modules parse environment variables, so the stored values are handed over as one.
  const stored = {
    NODE_ENV: process.env.NODE_ENV,
    ...Object.fromEntries(Object.entries(flags).map(([key, value]) => [key, String(value)])),
  }
  return {
    recut: 'RECUT_EXPERIMENT_ENABLED' in flags ? getRecutExperimentConfig(stored) : null,
    moduleEntry: 'MODULE_ENTRY_UNLOCK_ENABLED' in flags ? getModuleEntryUnlockConfig(stored) : null,
    capstoneThreshold: 'CAPSTONE_THRESHOLD_EXPERIMENT_ENABLED' in flags ? getCapstoneThresholdConfig(stored) : null,
  }
}

function statusesOf(configs: StoredConfigs): ExperimentStatuses {
  const statusOf = (config: StoredConfigs[keyof StoredConfigs]): ExperimentStatus =>
    config ? getExperimentStatus(config) : { running: false, state: 'unknown' }
  const recut = statusOf(configs.recut)
  const moduleEntry = statusOf(configs.moduleEntry)
  const capstoneThreshold = statusOf(configs.capstoneThreshold)
  return {
    recut,
    moduleEntry,
    capstoneThreshold,
    anyRunning: recut.running || moduleEntry.running || capstoneThreshold.running,
  }
}

/** The primary ("module 1") module whose lessons gate capstone-1 eligibility. */
const PRIMARY_MODULE_SLUG = 'foundations'

/** A capstone submission counts as "submitted" once it has left draft. */
const SUBMITTED_STATUSES = new Set(['submitted', 'reviewed'])

const D30_MS = 30 * 24 * 60 * 60 * 1000

interface UserRow {
  id: string
  created_at: string | null
}

interface ProgressRow {
  user_id: string
  lesson_id: string
  status: string
  completed_at: string | null
  deep_dive_opened_at: string | null
}

interface CapstoneRow {
  user_id: string | null
  module_slug: string
  status: string
}

/** Per-learner facts assembled once and mapped into each aggregator's row shape. */
interface LearnerFacts {
  userId: string
  createdAt: string | null
  lessonsCompleted: number
  lessonsCompletedD30: number
  firstLessonCompleted: boolean
  deepDiveOpened: boolean
  modulesTouched: number
  primaryModuleCompletedCount: number
  capstone1Started: boolean
  capstone1Submitted: boolean
  capstone1Reviewed: boolean
  anyCapstoneSubmitted: boolean
}

export interface ExperimentReadout {
  generatedAt: string
  /** Learners the comparisons were assembled from. Null when nothing is running. */
  populationSize: number | null
  /** The state of each experiment, from the switches stored in the database. */
  status: ExperimentStatuses
  /** Each comparison is null unless that experiment is running. */
  recut: RecutExperimentSummary | null
  moduleEntry: ModuleEntryExperimentSummary | null
  capstoneThreshold: CapstoneThresholdExperimentSummary | null
  /** True when the database could not be read. */
  failed?: boolean
}

/** Groups the flat fetch results into one `LearnerFacts` per known user. */
function assembleLearnerFacts(
  users: UserRow[],
  progress: ProgressRow[],
  capstones: CapstoneRow[]
): LearnerFacts[] {
  const primaryLessonIds = new Set(getLessonIdsForModule(PRIMARY_MODULE_SLUG))

  const facts = new Map<string, LearnerFacts>()
  const createdAtMs = new Map<string, number | null>()
  for (const u of users) {
    if (!u.id) continue
    const ms = u.created_at ? Date.parse(u.created_at) : NaN
    createdAtMs.set(u.id, Number.isFinite(ms) ? ms : null)
    facts.set(u.id, {
      userId: u.id,
      createdAt: u.created_at,
      lessonsCompleted: 0,
      lessonsCompletedD30: 0,
      firstLessonCompleted: false,
      deepDiveOpened: false,
      modulesTouched: 0,
      primaryModuleCompletedCount: 0,
      capstone1Started: false,
      capstone1Submitted: false,
      capstone1Reviewed: false,
      anyCapstoneSubmitted: false,
    })
  }

  // Track distinct modules each learner opened (any progress row), for module-switching.
  const touchedModules = new Map<string, Set<string>>()

  for (const p of progress) {
    const f = p.user_id ? facts.get(p.user_id) : undefined
    if (!f) continue // ignore progress for users outside the known set

    // module-switching: any lesson interaction counts as "touched". Unknown lessons stay distinct
    // (keyed by raw id) so they never collapse into a single bucket.
    const moduleForLesson = getModuleSlugForLessonId(p.lesson_id) ?? `unknown:${p.lesson_id}`
    let touched = touchedModules.get(f.userId)
    if (!touched) {
      touched = new Set<string>()
      touchedModules.set(f.userId, touched)
    }
    touched.add(moduleForLesson)

    if (p.deep_dive_opened_at) f.deepDiveOpened = true

    if (p.status === 'completed') {
      f.lessonsCompleted += 1
      f.firstLessonCompleted = true

      const created = createdAtMs.get(f.userId)
      if (created != null && p.completed_at) {
        const completedMs = Date.parse(p.completed_at)
        if (Number.isFinite(completedMs) && completedMs <= created + D30_MS) {
          f.lessonsCompletedD30 += 1
        }
      }

      if (primaryLessonIds.has(p.lesson_id)) {
        f.primaryModuleCompletedCount += 1
      }
    }
  }

  for (const c of capstones) {
    const f = c.user_id ? facts.get(c.user_id) : undefined
    if (!f) continue
    const isSubmitted = SUBMITTED_STATUSES.has(c.status)
    if (isSubmitted) f.anyCapstoneSubmitted = true
    if (c.module_slug === PRIMARY_MODULE_SLUG) {
      // A row existing at all (draft/submitted/reviewed) means the learner STARTED capstone-1.
      f.capstone1Started = true
      if (isSubmitted) f.capstone1Submitted = true
      if (c.status === 'reviewed') f.capstone1Reviewed = true
    }
  }

  for (const f of facts.values()) {
    f.modulesTouched = touchedModules.get(f.userId)?.size ?? 0
  }

  return [...facts.values()]
}

function toRecutRows(facts: LearnerFacts[]): RecutExperimentUserRow[] {
  return facts.map((f) => ({
    userId: f.userId,
    createdAt: f.createdAt,
    lessonsCompleted: f.lessonsCompleted,
    lessonsCompletedD30: f.lessonsCompletedD30,
    firstLessonCompleted: f.firstLessonCompleted,
    deepDiveOpened: f.deepDiveOpened,
  }))
}

function toModuleEntryRows(facts: LearnerFacts[]): ModuleEntryExperimentUserRow[] {
  return facts.map((f) => ({
    userId: f.userId,
    createdAt: f.createdAt,
    lessonsCompletedD30: f.lessonsCompletedD30,
    firstLessonCompleted: f.firstLessonCompleted,
    module1Completed: f.primaryModuleCompletedCount >= 10,
    // Recommended-module completion needs each learner's onboarding recommendation, which is not
    // derivable from progress rows alone; report it as unknown (null) rather than fabricate it.
    recommendedModuleCompleted: null,
    modulesTouched: f.modulesTouched,
  }))
}

function toCapstoneThresholdRows(facts: LearnerFacts[]): CapstoneThresholdExperimentUserRow[] {
  return facts.map((f) => ({
    userId: f.userId,
    createdAt: f.createdAt,
    module1LessonsCompleted: f.primaryModuleCompletedCount,
    capstone1Started: f.capstone1Started,
    capstone1Submitted: f.capstone1Submitted,
    capstone1Reviewed: f.capstone1Reviewed,
    anyCapstoneSubmitted: f.anyCapstoneSubmitted,
    lessonsCompletedD30: f.lessonsCompletedD30,
  }))
}

async function fetchLearnerFacts(): Promise<LearnerFacts[]> {
  const supabase = createServiceRoleClient()
  const [users, progress, capstones] = await Promise.all([
    fetchAllRows<UserRow>((from, to) => supabase.from('users').select('id, created_at').order('id').range(from, to)),
    fetchAllRows<ProgressRow>((from, to) =>
      supabase
        .from('user_lesson_progress')
        .select('user_id, lesson_id, status, completed_at, deep_dive_opened_at')
        .order('user_id')
        .order('lesson_id')
        .range(from, to)
    ),
    fetchAllRows<CapstoneRow>((from, to) =>
      supabase.from('capstone_submissions').select('user_id, module_slug, status').order('id').range(from, to)
    ),
  ])
  return assembleLearnerFacts(users, progress, capstones)
}

async function computeReadout(): Promise<ExperimentReadout> {
  const configs = await fetchStoredConfigs()
  const status = statusesOf(configs)
  const { recut, moduleEntry, capstoneThreshold } = configs
  const facts = status.anyRunning ? await fetchLearnerFacts() : []

  return {
    generatedAt: new Date().toISOString(),
    populationSize: status.anyRunning ? facts.length : null,
    status,
    recut: recut && status.recut.running ? computeRecutExperimentSummary(toRecutRows(facts), recut) : null,
    moduleEntry:
      moduleEntry && status.moduleEntry.running
        ? computeModuleEntryExperimentSummary(toModuleEntryRows(facts), moduleEntry)
        : null,
    capstoneThreshold:
      capstoneThreshold && status.capstoneThreshold.running
        ? computeCapstoneThresholdExperimentSummary(toCapstoneThresholdRows(facts), capstoneThreshold)
        : null,
  }
}

const loadReadout = cacheWithMaxAge(computeReadout, ['admin-experiment-readout'], {
  revalidate: READOUT_CACHE_SECONDS,
  tags: [ADMIN_CACHE_TAGS.experiments],
})

export class ExperimentReadoutService {
  /**
   * The state of the three experiments, and both groups of each one that is running. Cached for
   * five minutes. A failed read is not cached: it returns unknown states with `failed: true`.
   */
  static async getReadout(): Promise<ExperimentReadout> {
    try {
      return await loadReadout()
    } catch (err) {
      console.error('[ExperimentReadoutService] Failed to read the experiments:', err)
      return {
        generatedAt: new Date().toISOString(),
        populationSize: null,
        status: statusesOf(NOTHING_STORED),
        recut: null,
        moduleEntry: null,
        capstoneThreshold: null,
        failed: true,
      }
    }
  }
}
