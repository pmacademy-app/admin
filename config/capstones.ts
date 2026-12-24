/**
 * Module capstones: types, editions and lookups. The briefs are in capstones-v2.ts (current) and
 * capstones-v1.ts (frozen, for work written before edition 2).
 *
 * Module numbers and titles come from MODULE_META (lib/curriculum/module-meta.ts), so a
 * capstone always shows the number and title of the module whose lessons gate it.
 */

import { MODULE_META, type ModuleSlug } from '@/lib/curriculum/module-meta'
import { CAPSTONE_DEFINITIONS_V1 } from './capstones-v1'
import { CAPSTONE_BRIEFS_V2 } from './capstones-v2'

export interface CapstoneRequirement {
  id: string
  label: string
  /** In edition 2, what the work must do to score 2, the pass mark. */
  description: string
}

export interface CapstoneExample {
  text: string
  /** Why it is weak or strong. */
  note: string
}

export interface CapstoneDefinition {
  moduleSlug: string
  moduleNumber: number
  moduleTitle: string
  title: string
  tagline: string
  estimatedHours: string
  competencyCluster: 'strategy' | 'discovery' | 'design' | 'execution' | 'growth' | 'leadership' | 'technical'
  deliverableType: string
  scenario: string
  instructions: string[]
  learningObjectives: string[]
  requirements: CapstoneRequirement[]
  minWordCount: number
  /** Markdown facts the learner works from: numbers, quotes and limits. */
  dataPack?: string
  examples?: { weak: CapstoneExample; strong: CapstoneExample }
  /** Questions to answer before submitting. */
  selfCheck?: string[]
  starterTemplate: string
}

/** A brief without the module fields, which come from MODULE_META. */
export type CapstoneBrief = Omit<CapstoneDefinition, 'moduleSlug' | 'moduleNumber' | 'moduleTitle'>

/**
 * Curriculum module slugs (lib/curriculum-registry.ts) whose capstone is keyed differently in
 * CAPSTONE_DEFINITIONS. The Growth module's capstone predates the rename and lives under `metrics`.
 * This is the single source of truth for crossing between the two slug spaces.
 */
const CURRICULUM_TO_CAPSTONE_SLUG: Record<string, string> = {
  growth: 'metrics',
}

export const CAPSTONE_DEFINITIONS: Record<string, CapstoneDefinition> = Object.fromEntries(
  Object.entries(CAPSTONE_BRIEFS_V2).map(([slug, brief]) => {
    const meta = MODULE_META[getCurriculumModuleForCapstone(slug) as ModuleSlug]
    return [slug, { moduleSlug: slug, moduleNumber: meta.number, moduleTitle: meta.title, ...brief }]
  })
)

/** The edition someone starting a capstone now gets. Stored as `capstone_submissions.brief_version`. */
export const CURRENT_CAPSTONE_VERSION = 2

/**
 * Returns the capstone definition for a module slug, or null if invalid. Pass the row's
 * `brief_version` whenever there is a submission: it was written and scored against that edition.
 */
export function getCapstoneDefinition(
  moduleSlug: string,
  briefVersion: number | null | undefined = CURRENT_CAPSTONE_VERSION
): CapstoneDefinition | null {
  const definitions = briefVersion === 1 ? CAPSTONE_DEFINITIONS_V1 : CAPSTONE_DEFINITIONS
  return definitions[moduleSlug] ?? null
}

/** The edition in a review event's payload. Events from before editions carry none: edition 1. */
export function capstoneBriefVersion(payload: Record<string, unknown>): number {
  return typeof payload.briefVersion === 'number' ? payload.briefVersion : 1
}

/**
 * Maps a curriculum module slug to its capstone slug (the `/capstones/[module]` route key).
 */
export function getCapstoneSlugForModule(moduleSlug: string): string {
  return CURRICULUM_TO_CAPSTONE_SLUG[moduleSlug] ?? moduleSlug
}

/**
 * Maps a capstone slug back to the curriculum module whose lessons gate it.
 */
export function getCurriculumModuleForCapstone(capstoneSlug: string): string {
  for (const [moduleSlug, slug] of Object.entries(CURRICULUM_TO_CAPSTONE_SLUG)) {
    if (slug === capstoneSlug) return moduleSlug
  }
  return capstoneSlug
}

/**
 * Returns the capstone definition for a curriculum module slug, or null if it has none.
 */
export function getCapstoneForModule(moduleSlug: string): CapstoneDefinition | null {
  return getCapstoneDefinition(getCapstoneSlugForModule(moduleSlug))
}

/**
 * Returns the capstone workspace path for a curriculum module slug.
 */
export function getCapstoneHref(moduleSlug: string): string {
  return `/capstones/${getCapstoneSlugForModule(moduleSlug)}`
}

/**
 * Returns an ordered array of all capstone definitions (Modules 1 to 9).
 */
export function getAllCapstoneDefinitions(): CapstoneDefinition[] {
  return Object.values(CAPSTONE_DEFINITIONS).sort((a, b) => a.moduleNumber - b.moduleNumber)
}
