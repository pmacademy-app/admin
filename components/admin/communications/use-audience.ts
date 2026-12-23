'use client'

import * as React from 'react'
import { apiPost, type ApiResult } from '@/lib/api/client'
import { ApiRequestError } from '@/lib/api/hooks'
import type { AdminUserFilters } from '@/lib/admin/types'
import type { InAppAudienceType } from '@/lib/admin/in-app-manager-service'

/** Who a message goes to, the way each channel's routes ask for it. */
export type AudienceRequest =
  | { channel: 'email'; filters: AdminUserFilters; templateKey: string }
  | {
      channel: 'in-app'
      audience: InAppAudienceType
      targetUserId: string | null
      targetCohortId: string | null
      recipientFilters: AdminUserFilters
    }

export interface AudiencePerson {
  id: string
  name: string | null
  email: string
}

const SAMPLE_SIZE = 10

const ROUTES = {
  email: '/api/admin/emails/broadcasts',
  'in-app': '/api/admin/notifications/in-app',
} as const

const unwrap = <T,>(result: ApiResult<T>): T => {
  if (!result.ok) throw new ApiRequestError(result.error)
  return result.data
}

async function countPeople({ channel, ...body }: AudienceRequest): Promise<number> {
  return unwrap(await apiPost<{ count: number }>(`${ROUTES[channel]}/recipient-count`, body)).count
}

async function samplePeople({ channel, ...body }: AudienceRequest): Promise<AudiencePerson[]> {
  const answer = unwrap(
    await apiPost<{ sample?: AudiencePerson[]; users?: AudiencePerson[] }>(`${ROUTES[channel]}/recipient-sample`, {
      ...body,
      limit: SAMPLE_SIZE,
    })
  )
  return answer.sample ?? answer.users ?? []
}

type Answer<T> = { value: T } | { hasFailed: true }

interface OpenQuestion<T> {
  listeners: Set<(answer: Answer<T>) => void>
  isAsking: boolean
}

/**
 * Counting reads whole tables, so parts that ask the same thing while they are open together share
 * one request and its answer. Nothing is kept after the last of them closed: an SWR cache would
 * hand its old number to the next visit for as long as the new request has not started.
 */
function shareWhileOpen<T>(ask: (request: AudienceRequest) => Promise<T>) {
  const open = new Map<string, OpenQuestion<T>>()

  return function follow(key: string, listener: (answer: Answer<T>) => void) {
    const question = open.get(key) ?? { listeners: new Set(), isAsking: false }
    open.set(key, question)
    question.listeners.add(listener)

    if (!question.isAsking) {
      question.isAsking = true
      const tell = (answer: Answer<T>) => {
        question.isAsking = false
        question.listeners.forEach((listen) => listen(answer))
      }
      ask(JSON.parse(key) as AudienceRequest).then(
        (value) => tell({ value }),
        () => tell({ hasFailed: true })
      )
    }

    return () => {
      question.listeners.delete(listener)
      // The next step of a wizard asks right after the one before it stopped: they share too.
      queueMicrotask(() => {
        if (question.listeners.size === 0 && open.get(key) === question) open.delete(key)
      })
    }
  }
}

const followCount = shareWhileOpen(countPeople)
const followSample = shareWhileOpen(samplePeople)

/** The answer to this question, asked from the moment it is on screen. Never one from before that. */
function useFreshAnswer<T>(follow: ReturnType<typeof shareWhileOpen<T>>, request: AudienceRequest | null) {
  const key = request && JSON.stringify(request)
  const [asked, setAsked] = React.useState<{ key: string | null; attempt: number; answer: Answer<T> | null }>({
    key,
    attempt: 0,
    answer: null,
  })
  if (asked.key !== key) setAsked({ key, attempt: 0, answer: null })

  const { attempt, answer } = asked
  React.useEffect(() => {
    if (key === null) return
    return follow(key, (next) => setAsked({ key, attempt, answer: next }))
  }, [follow, key, attempt])

  return {
    value: answer && 'value' in answer ? answer.value : null,
    isFailed: answer !== null && 'hasFailed' in answer,
    retry: () => setAsked({ key, attempt: attempt + 1, answer: null }),
  }
}

export interface AudienceCount {
  /** `null` while it is being counted, or when that failed. */
  count: number | null
  isFailed: boolean
  retry: () => void
}

/** How many people get it right now. Pass `null` while there is no complete question to ask. */
export function useAudienceCount(request: AudienceRequest | null): AudienceCount {
  const { value, ...rest } = useFreshAnswer(followCount, request)
  return { count: value, ...rest }
}

export function useAudienceSample(request: AudienceRequest | null) {
  const { value, ...rest } = useFreshAnswer(followSample, request)
  return { sample: value, ...rest }
}

/** Waits until someone stops changing filters before counting again. */
export function useSettled<T>(value: T, delayMs = 400): T {
  const key = JSON.stringify(value)
  const [settled, setSettled] = React.useState({ key, value })
  const settle = React.useEffectEvent(() => setSettled({ key, value }))
  React.useEffect(() => {
    if (settled.key === key) return
    const timer = setTimeout(() => settle(), delayMs)
    return () => clearTimeout(timer)
  }, [key, settled.key, delayMs])
  return settled.value
}
