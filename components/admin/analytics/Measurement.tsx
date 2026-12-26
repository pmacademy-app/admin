import React from 'react'
import { AdminDataTable, type Column } from '@/components/admin/ui/AdminDataTable'
import { AdminSection } from '@/components/admin/ui/AdminSection'
import { MeasuredBody, countOf, countOrNone, total, weekName } from '@/components/admin/ui/measured'
import { formatNumber } from '@/lib/admin/format'
import type { LessonStops, Measured, WeeklyRow } from '@/lib/admin/measurement'

function column<T>(header: string, cell: (row: T) => string): Column<T> {
  return { header, headerClassName: 'text-right', className: 'text-right tabular-nums', cell }
}

const named = <T,>(header: string, cell: (row: T) => string): Column<T> => ({
  header,
  cell: (row) => <span className="font-medium text-admin-fg">{cell(row)}</span>,
})

const share = (part: string, whole: string) => (row: WeeklyRow) => countOf(total(row, part), total(row, whole))

const LEARNER_COLUMNS: Column<WeeklyRow>[] = [
  named('Week', weekName),
  column('Active', (row) => countOrNone(total(row, 'active'))),
  column('Stayed from last week', share('stayed', 'activeWeekBefore')),
  column('Week 4, signed up 4 weeks before', share('cohortActive', 'cohortSize')),
  column('Returned after 4+ quiet weeks', share('returned', 'quiet')),
  column('Passed a lesson or sent a capstone', (row) => countOrNone(total(row, 'passed'))),
  column('Signups', (row) => countOrNone(total(row, 'signups'))),
]

export function WeeklyLearners({ weeks }: { weeks: Measured<WeeklyRow[]> | null }) {
  return (
    <AdminSection
      title="Do learners stay?"
      description="Saved once a day, Monday to Sunday, India time. The period above does not change these."
    >
      <MeasuredBody value={weeks}>
        {(rows) => (
          <AdminDataTable
            label="Learners kept by week"
            columns={LEARNER_COLUMNS}
            data={rows}
            keyExtractor={(row) => row.weekStart}
            emptyTitle="No weeks saved yet"
          />
        )}
      </MeasuredBody>
    </AdminSection>
  )
}

/** A week with nobody measured is unknown, not zero: tracking may not have started. */
const studied = (key: string) => (row: WeeklyRow) =>
  total(row, 'studyLearners') ? countOrNone(total(row, key)) : 'No data'

const STUDY_COLUMNS: Column<WeeklyRow>[] = [
  named('Week', weekName),
  column('Study minutes', studied('studyMinutes')),
  column('Learners measured', studied('studyLearners')),
  column('Median minutes per learner', studied('medianMinutes')),
  column('Cards remembered after about a week', share('cardsWeekRemembered', 'cardsWeek')),
  column('After a month or more', share('cardsMonthRemembered', 'cardsMonth')),
]

export function WeeklyStudy({ weeks }: { weeks: Measured<WeeklyRow[]> | null }) {
  return (
    <AdminSection title="Study time and memory" description="Saved week by week. The period above does not change these.">
      <MeasuredBody value={weeks}>
        {(rows) => (
          <AdminDataTable
            label="Study time and flashcards by week"
            columns={STUDY_COLUMNS}
            data={rows}
            keyExtractor={(row) => row.weekStart}
            emptyTitle="No weeks saved yet"
          />
        )}
      </MeasuredBody>
    </AdminSection>
  )
}

const stage = (header: string, at: number) => column<LessonStops>(header, (row) => formatNumber(row.stages[at]))

const STOP_COLUMNS: Column<LessonStops>[] = [
  named('Lesson', (row) => row.title),
  column('Learners', (row) => formatNumber(row.learners)),
  column('Did not finish or open the quiz', (row) => countOf(row.stopped, row.learners)),
  stage('Only opened', 0),
  stage('A quarter', 1),
  stage('Half', 2),
  stage('Three quarters', 3),
  stage('Read to the end', 4),
  stage('Opened the quiz', 5),
]

export function LessonStopsTable({ lessons }: { lessons: Measured<LessonStops[]> | null }) {
  return (
    <AdminSection
      title="Where people stop inside a lesson"
      description="The last 30 days. The furthest point each learner reached in each lesson, most stops first."
    >
      <MeasuredBody value={lessons}>
        {(rows) => (
          <AdminDataTable
            label="Where people stop inside lessons"
            columns={STOP_COLUMNS}
            data={rows}
            keyExtractor={(row) => row.lessonId}
            emptyTitle="No lessons opened in the last 30 days"
          />
        )}
      </MeasuredBody>
    </AdminSection>
  )
}
