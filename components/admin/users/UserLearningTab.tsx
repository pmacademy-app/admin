import React from 'react'
import { AdminProgressBar } from '@/components/admin/ui/AdminProgressBar'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { Fact, FactList } from '@/components/admin/users/detail-rows'
import { isPartialReset, UserDangerButton } from '@/components/admin/users/UserDangerButton'
import { formatNumber } from '@/lib/admin/format'
import type { AdminUserDetail } from '@/lib/admin/types'
import { apiPost } from '@/lib/api/client'
import { getModuleTitle } from '@/lib/curriculum/module-meta'

export function UserLearningTab({ user, onChanged }: { user: AdminUserDetail; onChanged: () => void }) {
  const { learning } = user
  // A reset clears the lessons first. When it stops after that, it still has to be run again.
  const [unfinished, setUnfinished] = React.useState<string[]>([])

  const reset = async (moduleSlug: string) => {
    const result = await apiPost(`/api/admin/users/${user.id}`, {
      action: 'reset_module',
      moduleSlug,
      confirmEmail: user.email,
    })
    if (result.ok) setUnfinished((slugs) => slugs.filter((slug) => slug !== moduleSlug))
    else if (isPartialReset(result)) setUnfinished((slugs) => [...slugs, moduleSlug])
    return result
  }

  return (
    <>
      <AdminSection title="Practice">
        <FactList>
          <Fact label="Quiz questions answered">{formatNumber(learning.questionsAnswered)}</Fact>
          <Fact label="Average quiz score">
            {learning.quizAvgScore === null ? 'No quizzes yet' : `${learning.quizAvgScore}%`}
          </Fact>
          <Fact label="Flashcards in review">{formatNumber(learning.flashcardsInReview)}</Fact>
        </FactList>
      </AdminSection>

      <AdminSection title="Modules">
        {learning.modules.length === 0 ? (
          <p className="text-xs text-admin-fg-muted">No lessons yet.</p>
        ) : (
          <ul className="space-y-4">
            {learning.modules.map((module) => {
              const title = getModuleTitle(module.slug)
              return (
                <li key={module.slug} className="flex items-end gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <p className="min-w-0 font-medium text-admin-fg">{title}</p>
                      <p className="shrink-0 tabular-nums text-admin-fg-muted">
                        {module.lessonsCompleted} of {module.lessonsTotal}
                      </p>
                    </div>
                    <AdminProgressBar value={module.completedPct} showValue={false} />
                    {unfinished.includes(module.slug) && (
                      <p className="text-xs text-admin-warning">The last reset did not finish.</p>
                    )}
                  </div>
                  {(module.lessonsCompleted > 0 || unfinished.includes(module.slug)) && (
                    <UserDangerButton
                      label="Reset"
                      aria-label={`Reset ${title}`}
                      variant="ghost"
                      email={user.email}
                      title={`Reset ${title}?`}
                      description="This deletes their lesson progress, quiz answers, flashcards, reflections and capstone for this module, and the badges that depended on them. XP, streak and certificates stay. It cannot be undone."
                      confirmLabel="Reset module"
                      doneMessage={`${title} was reset for ${user.email}`}
                      run={() => reset(module.slug)}
                      onDone={onChanged}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </AdminSection>
    </>
  )
}
