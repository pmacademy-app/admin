'use client'

import React from 'react'
import type { CapstoneRequirement } from '@/config/capstones'
import { cn } from '@/lib/utils'

export type RubricScores = Record<string, number>

const SCORES = [
  { value: 0, label: 'Missing' },
  { value: 1, label: 'Developing' },
  { value: 2, label: 'Proficient' },
  { value: 3, label: 'Exemplary' },
] as const

/** Id of a requirement's first choice, so a missing score can be given the focus. */
export const firstScoreId = (requirementId: string) => `score-${requirementId}-0`

export function CapstoneRubric({
  requirements,
  scores,
  onScore,
  showMissing,
  disabled,
}: {
  requirements: CapstoneRequirement[]
  scores: RubricScores
  onScore: (requirementId: string, score: number) => void
  /** Marks what has no score yet, after a decision was tried without it. */
  showMissing: boolean
  disabled: boolean
}) {
  const scored = requirements.filter(({ id }) => scores[id] !== undefined).length

  return (
    <section aria-labelledby="rubric-heading" className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="rubric-heading" className="text-sm font-semibold text-admin-fg">
          Scores
        </h3>
        <p className="text-xs tabular-nums text-admin-fg-muted">
          {scored} of {requirements.length} scored
        </p>
      </div>

      {requirements.map(({ id, label, description }) => {
        const isMissing = showMissing && scores[id] === undefined
        return (
          <fieldset key={id} disabled={disabled} className="min-w-0 space-y-2" aria-describedby={`score-${id}-about`}>
            <legend className="text-xs font-semibold text-admin-fg">{label}</legend>
            <p id={`score-${id}-about`} className="text-xs leading-relaxed text-admin-fg-muted">
              {description}
            </p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
              {SCORES.map((score) => (
                <label
                  key={score.value}
                  className={cn(
                    'relative flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors max-sm:h-10',
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-admin-accent has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60',
                    scores[id] === score.value
                      ? 'border-admin-accent bg-admin-accent-soft text-admin-accent'
                      : 'text-admin-fg hover:bg-admin-surface-raised',
                    scores[id] !== score.value && (isMissing ? 'border-admin-danger' : 'border-admin-border-strong')
                  )}
                >
                  <input
                    type="radio"
                    id={score.value === 0 ? firstScoreId(id) : undefined}
                    name={`score-${id}`}
                    value={score.value}
                    checked={scores[id] === score.value}
                    onChange={() => onScore(id, score.value)}
                    className="sr-only"
                  />
                  <span className="tabular-nums">{score.value}</span>
                  {score.label}
                </label>
              ))}
            </div>
            {isMissing && <p className="text-xs font-medium text-admin-danger">Choose a score.</p>}
          </fieldset>
        )
      })}
    </section>
  )
}
