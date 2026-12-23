'use client'

import React, { useState } from 'react'
import { BookOpen, CheckSquare, Layers, PenLine } from 'lucide-react'
import { LESSON_PARTS } from '@/components/admin/curriculum/lesson-text'
import { AdminEmptyState } from '@/components/admin/ui/AdminEmptyState'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { AdminTabPanel, AdminTabs } from '@/components/admin/ui/AdminTabs'
import type { AdminLessonType } from '@/lib/admin/types'
import { BlockTreeRenderer } from '@/renderer/block-tree-renderer'
import type { CompiledBlock } from '@/types'

const ICONS: Record<AdminLessonType, React.ReactElement> = {
  theory: <BookOpen />,
  quiz: <CheckSquare />,
  flashcards: <Layers />,
  reflection: <PenLine />,
}

const PART_OF_BLOCK: Record<string, AdminLessonType> = {
  quiz: 'quiz',
  flashcardDeck: 'flashcards',
  reflection: 'reflection',
}

/** The tab of the learner's lesson page that shows this block. */
const partOf = (block: CompiledBlock): AdminLessonType => PART_OF_BLOCK[block.type] ?? 'theory'

/** The lesson as learners see it. `previewMode` keeps answers and progress from being saved. */
export function AdminLessonPreview({ blocks, lessonId }: { blocks: Array<Record<string, unknown>>; lessonId: string }) {
  const typedBlocks = blocks as CompiledBlock[]
  const parts = (Object.keys(LESSON_PARTS) as AdminLessonType[]).filter((part) =>
    typedBlocks.some((block) => partOf(block) === part)
  )
  const [chosen, setChosen] = useState<AdminLessonType>()
  const active = chosen && parts.includes(chosen) ? chosen : parts[0]

  return (
    <AdminSection
      title="Preview"
      description="The lesson as learners see it. Answers given here are not saved."
      icon={BookOpen}
    >
      {active ? (
        <>
          <AdminTabs
            label="Parts of the lesson"
            idBase="lesson-preview"
            tabs={parts.map((part) => ({ id: part, label: LESSON_PARTS[part], icon: ICONS[part] }))}
            active={active}
            onChange={setChosen}
          />
          <AdminTabPanel idBase="lesson-preview" id={active} className="pt-2">
            <BlockTreeRenderer blocks={typedBlocks.filter((block) => partOf(block) === active)} lessonId={lessonId} previewMode />
          </AdminTabPanel>
        </>
      ) : (
        <AdminEmptyState icon={BookOpen} title="This lesson has no content yet" description="It shows here once it is published." />
      )}
    </AdminSection>
  )
}
