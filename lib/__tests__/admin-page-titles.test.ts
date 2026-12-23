import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import type { Metadata } from 'next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAdminBreadcrumb } from '@/lib/admin/navigation'
import { CURRICULUM_MODULE_META } from '@/lib/admin/curriculum-meta'
import { fetchCurriculumData } from '@/lib/lesson-loader'

// With several tabs open, the title is all that tells the pages of the console apart.

const database = vi.hoisted(() => vi.fn(() => { throw new Error('A title must not read the database') }))
vi.mock('@/lib/supabase', async (original) => ({ ...(await original<object>()), createServiceRoleClient: database }))
vi.mock('next/font/google', () => ({ Inter: () => ({}), Plus_Jakarta_Sans: () => ({}) }))

type Params = Record<string, string>
interface PageModule {
  metadata?: Metadata
  generateMetadata?: (props: { params: Promise<Params> }) => Promise<Metadata>
}

const CONSOLE = path.resolve(process.cwd(), 'app/admin/(console)')
/** A page that shows something has an outline for while it loads. One that only redirects has none. */
const pageDirs = (dir = CONSOLE): string[] => [
  ...(existsSync(path.join(dir, 'loading.tsx')) ? [dir] : []),
  ...readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => pageDirs(path.join(dir, entry.name))),
]
const routeOf = (dir: string) => path.posix.join('/admin', path.relative(CONSOLE, dir).replaceAll('\\', '/'))
const FIXED = pageDirs().filter((dir) => !routeOf(dir).startsWith('/admin/curriculum/'))

const load = (dir: string): Promise<PageModule> => import(/* @vite-ignore */ path.join(dir, 'page.tsx'))
const titleOf = async (page: PageModule, params: Params = {}) =>
  (page.metadata ?? (await page.generateMetadata?.({ params: Promise.resolve(params) })))?.title

beforeEach(() => {
  database.mockClear()
})

describe('the browser title', () => {
  it('ends with the name of the console', async () => {
    const { metadata } = await import('@/app/layout')
    expect(metadata.title).toEqual({ default: 'Prodily Admin', template: '%s | Prodily Admin' })
  })

  it('finds the pages', () => expect(FIXED.length).toBeGreaterThan(12))

  it.each(FIXED.map((dir) => [routeOf(dir), dir]))('of %s is the name in the navigation', async (route, dir) => {
    expect(await titleOf(await load(dir))).toBe(getAdminBreadcrumb(route).title)
  }, 60_000)

  describe('of a page about one thing', () => {
    const MODULE = path.join(CONSOLE, 'curriculum/[moduleSlug]')
    const LESSON = path.join(MODULE, '[lessonId]')

    it('is the name of the module', async () => {
      const [slug, { name }] = Object.entries(CURRICULUM_MODULE_META)[0]
      expect(await titleOf(await load(MODULE), { moduleSlug: slug })).toBe(name)
      expect(await titleOf(await load(MODULE), { moduleSlug: 'no-such-module' })).toBe('Module')
      expect(database).not.toHaveBeenCalled()
    }, 60_000)

    it('is the name of the lesson', async () => {
      const lesson = (await fetchCurriculumData())!.lessons[0]
      expect(await titleOf(await load(LESSON), { moduleSlug: lesson.module, lessonId: lesson.id })).toBe(lesson.title)
      expect(await titleOf(await load(LESSON), { moduleSlug: lesson.module, lessonId: 'no-such-lesson' })).toBe('Lesson')
      expect(database).not.toHaveBeenCalled()
    }, 60_000)
  })
})
