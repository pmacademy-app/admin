'use client'

import * as React from 'react'
import { apiPost, type ApiResult } from '@/lib/api/client'
import { ApiRequestError, useSWR } from '@/lib/api/hooks'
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

/** Counting reads whole tables, and a stored number may be old: ask once, and ask again on every new question. */
const FRESH = {
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  shouldRetryOnError: false,
  dedupingInterval: 0,
}

export interface AudienceCount {
  /** `null` while it is being counted, or when that failed. */
  count: number | null
  isFailed: boolean
  retry: () => void
}

/** How many people get it right now. Pass `null` while there is no complete question to ask. */
export function useAudienceCount(request: AudienceRequest | null): AudienceCount {
  const { data, error, isValidating, mutate } = useSWR(
    request && ['audience-count', JSON.stringify(request)],
    () => countPeople(request!),
    FRESH
  )
  return {
    // The number of an earlier visit must never be confirmed.
    count: isValidating ? null : (data ?? null),
    isFailed: Boolean(error) && !isValidating,
    retry: () => void mutate(),
  }
}

export function useAudienceSample(request: AudienceRequest | null) {
  const { data, error, isValidating, mutate } = useSWR(
    request && ['audience-sample', JSON.stringify(request)],
    () => samplePeople(request!),
    FRESH
  )
  return { sample: data ?? null, isFailed: Boolean(error) && !isValidating, retry: () => void mutate() }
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
