/**
 * Saving and pausing email templates.
 *
 * The learner site uses the published version with the highest number, so a new version is
 * inserted before the old ones are archived. If a step after the insert fails, learners still
 * get exactly one version: the new one.
 */
import { EMAIL_TEMPLATE_MAP, stripHtmlToPlainText } from '@/emails'
import { RouteError } from '@/lib/api/with-route'
import { AUTOMATION_METADATA, EmailAutomationsService } from '@/lib/notifications/automations/service'
import type { EmailAutomationKey } from '@/lib/notifications/automations/types'
import { isWeeklyEmail } from '@/lib/growth/weekly-emails'
import { createServiceRoleClient } from '@/lib/supabase'
import type { RecordAudit } from './comms-route'
import { sanitizeEmailHtml } from './sanitize-email-html'
import { CAMPAIGN_TEMPLATE } from './campaign'
import { isSendableTemplate, notSendableReason } from './template-gate'

const UNIQUE_VIOLATION = '23505'
const now = () => new Date().toISOString()
const failure = (what: string, error: { message: string } | null) => new Error(`${what}: ${error?.message ?? 'no row returned'}`)

export interface TemplateContent {
  subjectLine: string
  bodyHtml: string
  bodyText?: string
}

/** `version` is the newest one, when it is known. */
const newerVersionExists = (version?: number) =>
  new RouteError(
    409,
    'CONTENT_CHANGED',
    'Someone else saved a newer version of this email. Your text is still here, but it is not saved.',
    { version }
  )

const isAlwaysOn = (key: string) => AUTOMATION_METADATA.some((item) => item.key === key && item.isCritical)

/** The columns of a version. Pasted HTML is cleaned before it is stored. */
function toVersion({ subjectLine, bodyHtml, bodyText }: TemplateContent) {
  const html = sanitizeEmailHtml(bodyHtml).trim()
  // The cleaner always returns a whole document, also around nothing.
  if (!html || /<body[^>]*>\s*<\/body>/i.test(html)) throw new RouteError(400, 'VALIDATION', 'Add the HTML of the email.')
  return { subject_line: subjectLine, body_html: html, body_text: bodyText?.trim() || stripHtmlToPlainText(html) }
}

async function findTemplate(key: string): Promise<{ id: string; current_version: number | null } | null> {
  const { data, error } = await createServiceRoleClient()
    .from('notification_templates')
    .select('id, current_version')
    .eq('template_key', key)
    .maybeSingle()
  if (error) throw failure('The template could not be read', error)
  return data
}

async function insertTemplate(key: string, category: string): Promise<string> {
  const { data, error } = await createServiceRoleClient()
    .from('notification_templates')
    .insert({ template_key: key, category, current_version: 1, created_at: now(), updated_at: now() })
    .select('id')
    .single()
  if (error?.code === UNIQUE_VIOLATION) {
    throw new RouteError(409, 'CONFLICT', 'A template with this key already exists. Pick another key, or edit that template.')
  }
  if (error || !data) throw failure('The template could not be saved', error)
  return data.id
}

async function insertVersion(
  templateId: string,
  version: number,
  status: 'draft' | 'published',
  content: ReturnType<typeof toVersion>
) {
  const { data, error } = await createServiceRoleClient()
    .from('notification_template_versions')
    .insert({ template_id: templateId, version, status, ...content, created_at: now(), updated_at: now() })
    .select('*')
    .single()
  // Someone else saved at the same moment.
  if (error?.code === UNIQUE_VIOLATION) throw newerVersionExists()
  if (error || !data) throw failure('The template version could not be saved', error)
  return data
}

/** A new HTML template that exists only in the database. */
export async function createTemplate(input: { key: string; category: string; content: TemplateContent }) {
  const { key, category, content } = input
  if (key in EMAIL_TEMPLATE_MAP || isSendableTemplate(key) || key.startsWith('auth.')) {
    throw new RouteError(409, 'CONFLICT', 'This key belongs to a built-in template. Pick another key, or edit that template.')
  }
  const version = toVersion(content)
  const id = await insertTemplate(key, category)
  try {
    return { id, key, version: await insertVersion(id, 1, 'published', version) }
  } catch (err) {
    // Without a version the key would be taken by a template nobody can open.
    const { error } = await createServiceRoleClient().from('notification_templates').delete().eq('id', id)
    if (error) console.error('[template-service] Empty template not removed:', { key, message: error.message })
    throw err
  }
}

/** Refuses keys that do not exist and the sign-in emails, whose links must never be edited away. */
async function findEditableTemplate(key: string) {
  if (isAlwaysOn(key)) {
    throw new RouteError(403, 'TEMPLATE_LOCKED', 'Sign-in and verification emails cannot be edited here.')
  }
  // A saved version would replace the text written for each campaign.
  if (key === CAMPAIGN_TEMPLATE) {
    throw new RouteError(403, 'TEMPLATE_LOCKED', 'The text of a campaign is written in the broadcast itself.')
  }
  // Its lesson, posts or question differ for each learner, which one saved HTML cannot do.
  if (isWeeklyEmail(key)) {
    throw new RouteError(403, 'TEMPLATE_LOCKED', 'Open this weekly email to change its words. Its HTML cannot be replaced.')
  }
  const template = await findTemplate(key)
  if (!template && !(key in EMAIL_TEMPLATE_MAP)) {
    throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Refresh the list.')
  }
  return template
}

async function readLatestVersion(templateId: string): Promise<number> {
  const { data, error } = await createServiceRoleClient()
    .from('notification_template_versions')
    .select('version')
    .eq('template_id', templateId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw failure('The template versions could not be read', error)
  return data?.version ?? 0
}

interface TemplateSave {
  key: string
  status: 'draft' | 'published'
  content: TemplateContent
  /** The version the text is based on, 0 for the built-in text. Without it nothing is compared. */
  expectedVersion?: number
}

/** Saves the text as the next version. Refuses when someone saved another one in the meantime. */
export async function saveTemplate({ key, status, content, expectedVersion }: TemplateSave, recordAudit: RecordAudit) {
  const template = await findEditableTemplate(key)
  const columns = toVersion(content)
  const latest = template ? await readLatestVersion(template.id) : 0
  if (expectedVersion !== undefined && expectedVersion !== latest) throw newerVersionExists(latest)
  const version = latest + 1
  await recordAudit({ templateKey: key, version, subjectLine: columns.subject_line, status })

  const templateId = template?.id ?? (await insertTemplate(key, 'Transactional'))
  const saved = await insertVersion(templateId, version, status, columns)
  if (status === 'published') await retireOlderVersions(templateId, version)
  return saved
}

async function retireOlderVersions(templateId: string, version: number): Promise<void> {
  const supabase = createServiceRoleClient()
  const [versions, template] = await Promise.all([
    supabase
      .from('notification_template_versions')
      .update({ status: 'archived', updated_at: now() })
      .eq('template_id', templateId)
      .in('status', ['published', 'paused'])
      .lt('version', version),
    supabase.from('notification_templates').update({ current_version: version, updated_at: now() }).eq('id', templateId),
  ])
  // The new version is already the one learners get, so this is tidying up, not a failed publish.
  const error = versions.error ?? template.error
  if (error) console.warn('[template-service] Older versions not archived:', { templateId, version, message: error.message })
}

/**
 * Switches one email on or off. The switch is what the learner site reads. The versions keep
 * their status, so drafts stay drafts.
 */
export async function setTemplatePaused(key: string, paused: boolean): Promise<void> {
  if (isAlwaysOn(key)) {
    throw new RouteError(409, 'TEMPLATE_LOCKED', 'Sign-in and verification emails are always on.')
  }
  const reason = notSendableReason(key)
  if (reason) {
    if (!(await findTemplate(key)) && !(key in EMAIL_TEMPLATE_MAP)) {
      throw new RouteError(404, 'NOT_FOUND', 'This template no longer exists. Refresh the list.')
    }
    throw new RouteError(409, 'TEMPLATE_NOT_SENDABLE', `${reason} There is nothing to pause.`)
  }
  // Older versions of this screen marked the versions themselves as paused. Undo that first:
  // switched on without it, the learner site would send the built-in text instead.
  if (!paused) await restorePausedVersion(key)

  const result = await EmailAutomationsService.updateSetting('toggle', {
    automationKey: key as EmailAutomationKey,
    enabled: !paused,
  })
  if (!result.success) {
    throw new RouteError(503, 'NOT_SAVED', result.error || 'The change was not saved. Try again in a minute.')
  }
}

async function restorePausedVersion(key: string): Promise<void> {
  const template = await findTemplate(key)
  if (!template) return
  const supabase = createServiceRoleClient()
  const setStatus = (status: string) =>
    supabase
      .from('notification_template_versions')
      .update({ status, updated_at: now() })
      .eq('template_id', template.id)
      .eq('status', 'paused')
  const live = await setStatus('published').eq('version', template.current_version ?? 1)
  if (live.error) throw failure('The template could not be switched on', live.error)
  const rest = await setStatus('archived')
  if (rest.error) throw failure('The template could not be switched on', rest.error)
}
