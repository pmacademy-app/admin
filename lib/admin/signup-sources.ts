/** Where the sign-ups of a period came from (`users.signup_source`), and who finished a lesson. */
import { fetchAllRows, type PageResult } from '@/lib/db/pagination'

import type { AdminSignupSource } from './types'

const TOP_SOURCES = 10
const ID_CHUNK = 100

/** The stored value is a free utm_source, so the same place arrives under several spellings. */
const NAMES: ReadonlyArray<[RegExp, string]> = [
  [/^(linkedin|lnkd)/, 'LinkedIn'],
  [/^(instagram|ig$|l\.instagram)/, 'Instagram'],
  [/^(youtube|yt$|youtu\.be)/, 'YouTube'],
  [/^(google|googleads)/, 'Google'],
  [/^(facebook|fb$|m\.facebook|l\.facebook)/, 'Facebook'],
  [/^(twitter|x$|x\.com|t\.co)/, 'X (Twitter)'],
  [/^(reddit|redd\.it)/, 'Reddit'],
  [/^(whatsapp|wa$|wa\.me)/, 'WhatsApp'],
  [/^(chatgpt|openai)/, 'ChatGPT'],
]

export function signupSourceName(raw: string | null | undefined): string {
  const value = raw?.trim().toLowerCase().replace(/^www\./, '')
  if (!value) return 'Unknown'
  return NAMES.find(([pattern]) => pattern.test(value))?.[1] ?? value
}

/** The ten biggest sources, then everything else as "Other", then "Unknown". */
export function groupSignupSources(
  users: ReadonlyArray<{ id: string; signup_source: string | null }>,
  finished: ReadonlySet<string>
): AdminSignupSource[] {
  const groups = new Map<string, AdminSignupSource>()
  const add = (map: Map<string, AdminSignupSource>, source: string, signups: number, done: number) => {
    const row = map.get(source) ?? { source, signups: 0, finished: 0 }
    row.signups += signups
    row.finished += done
    map.set(source, row)
  }
  for (const user of users) add(groups, signupSourceName(user.signup_source), 1, finished.has(user.id) ? 1 : 0)

  const named = [...groups.values()]
    .filter((row) => row.source !== 'Unknown')
    .sort((a, b) => b.signups - a.signups || a.source.localeCompare(b.source))
  const rest = new Map<string, AdminSignupSource>()
  for (const row of named.slice(TOP_SOURCES)) add(rest, 'Other', row.signups, row.finished)
  const unknown = groups.get('Unknown')
  return [...named.slice(0, TOP_SOURCES), ...rest.values(), ...(unknown ? [unknown] : [])]
}

/** Null when a read failed. */
export async function loadSignupSources(
  supabase: unknown,
  fromIso: string,
  toIso: string
): Promise<AdminSignupSource[] | null> {
  // Untyped: `signup_source` is not in the generated types.
  const db = supabase as { from: (table: string) => Builder }
  const all = <T>(build: (from: number, to: number) => unknown) =>
    fetchAllRows<T>((from, to) => build(from, to) as PromiseLike<PageResult<T>>)
  try {
    const users = await all<{ id: string; signup_source: string | null }>((from, to) =>
      db.from('users').select('id, signup_source').gte('created_at', fromIso).lte('created_at', toIso).order('id').range(from, to)
    )
    const finished = new Set<string>()
    for (let i = 0; i < users.length; i += ID_CHUNK) {
      const ids = users.slice(i, i + ID_CHUNK).map((user) => user.id)
      const rows = await all<{ user_id: string }>((from, to) =>
        db
          .from('user_lesson_progress')
          .select('user_id')
          .eq('status', 'completed')
          .in('user_id', ids)
          .order('user_id')
          .order('lesson_id')
          .range(from, to)
      )
      for (const row of rows) finished.add(row.user_id)
    }
    return groupSignupSources(users, finished)
  } catch (err) {
    console.error('[SignupSources] could not be read:', err)
    return null
  }
}

interface Builder {
  select: (columns: string) => Builder
  eq: (column: string, value: string) => Builder
  gte: (column: string, value: string) => Builder
  lte: (column: string, value: string) => Builder
  in: (column: string, values: string[]) => Builder
  order: (column: string) => Builder
  range: (from: number, to: number) => unknown
}
