import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'
import type { WeeklyEmailKey } from '@/lib/growth/weekly-emails'
import type { WeeklyText } from '@/lib/growth/weekly-email-text'

/** Follow-up lifecycle emails (automation batch 2). Every URL passed in is absolute. */
export type FollowUpSequence =
  | 'lifecycle.freeze_used'
  | 'lifecycle.d60_quiet'
  | 'lifecycle.d90_quiet'
  | 'lifecycle.lesson_below_70'
  | 'lifecycle.capstone_draft'
  | 'lifecycle.capstone_changes'
  | 'lifecycle.next_module'
  | 'lifecycle.certificate_followup'
  | WeeklyEmailKey

interface Post {
  title: string
  url: string
  excerpt?: string | null
}

export interface LifecycleFollowUpEmailProps {
  sequence: FollowUpSequence
  userName?: string | null
  appUrl?: string
  unsubscribeToken?: string
  currentStreak?: number
  lessonTitle?: string | null
  lessonUrl?: string | null
  posts?: Post[] | null
  capstoneTitle?: string | null
  capstoneUrl?: string | null
  moduleTitle?: string | null
  nextModuleTitle?: string | null
  nextModuleUrl?: string | null
  certificateTitle?: string | null
  linkedInUrl?: string | null
  verificationUrl?: string | null
  inviteUrl?: string | null
  testimonialUrl?: string | null
  question?: string | null
  options?: string[] | null
  doneCount?: number | null
  tagline?: string | null
  estimatedHours?: string | null
  workUrl?: string | null
  frameworkTitle?: string | null
  whenToUse?: string | null
  frameworkUrl?: string | null
  entries?: Post[] | null
  /** The owner's own words, for a weekly email. */
  customText?: Partial<WeeklyText>
}

interface Content {
  preview: string
  heading: string
  body: string
  cta: string
  href: string
  posts?: Post[]
  /** Lines under the body, such as quiz options. */
  lines?: string[]
  links?: Array<[string, string]>
}

function build(props: LifecycleFollowUpEmailProps, appUrl: string): Content {
  // Only links to our own pages are tagged; LinkedIn and other sites are left as they are.
  const tag = (url: string) => {
    if (!url.startsWith(`${appUrl}/`) && !url.startsWith(`${BRAND.siteUrl}/`)) return url
    const tagged = new URL(url)
    tagged.searchParams.set('utm_source', 'email')
    tagged.searchParams.set('utm_medium', 'lifecycle')
    tagged.searchParams.set('utm_campaign', props.sequence.replace('lifecycle.', ''))
    return tagged.toString()
  }
  const link = (url: string | null | undefined, fallback: string) => tag(url || `${appUrl}${fallback}`)
  const cards = (list: Post[] | null | undefined) =>
    (list ?? [])
      .filter((post) => post?.title && post.url)
      .slice(0, 3)
      .map((post) => ({ ...post, url: tag(post.url) }))
  const posts = cards(props.posts)
  const title = props.lessonTitle ? `"${props.lessonTitle}"` : null
  const lesson: Array<[string, string]> = props.lessonUrl
    ? [[props.lessonTitle ? `Lesson to try: ${props.lessonTitle}` : 'A lesson to try', tag(props.lessonUrl)]]
    : []
  const capstone = props.capstoneTitle ? `your capstone "${props.capstoneTitle}"` : 'your capstone'

  switch (props.sequence) {
    case 'lifecycle.freeze_used': {
      const streak = props.currentStreak ? `${props.currentStreak}-day streak` : 'streak'
      return {
        preview: 'One lesson today keeps your streak',
        heading: 'Your streak freeze has you covered',
        body: `you missed yesterday, and your streak freeze can cover it. Do one lesson today and your ${streak} carries on.${props.lessonTitle ? ` Next up: ${props.lessonTitle}.` : ''}`,
        cta: "Do today's lesson",
        href: link(props.lessonUrl, '/dashboard'),
      }
    }
    case 'lifecycle.d60_quiet':
    // No "last email" line at 90 days: the weekly email goes to the same people.
    case 'lifecycle.d90_quiet':
      return {
        preview: posts[0]?.title ?? 'Your account is still here',
        heading: posts.length ? 'New on Prodily' : 'It has been a while',
        body: `${posts.length ? 'here is something new to read. Your' : 'your'} account and your progress are still here when you want them.`,
        cta: posts.length ? 'Read the newest post' : 'Open Prodily',
        href: posts[0]?.url ?? link(null, '/dashboard'),
        posts,
      }
    case 'lifecycle.lesson_below_70':
      return {
        preview: 'Another try at the quiz',
        heading: 'Give the quiz another go',
        body: `a lesson counts as finished from 70 percent on the quiz. ${props.lessonTitle ? `"${props.lessonTitle}"` : 'Your lesson'} is still open, and you can take the quiz again whenever you like.`,
        cta: 'Try the quiz again',
        href: link(props.lessonUrl, '/academy'),
      }
    case 'lifecycle.capstone_draft':
      return {
        preview: 'Your draft is saved',
        heading: 'Your capstone draft is waiting',
        body: `${capstone} is saved as a draft. Open it, finish the next part, and send it for review when you are ready.`,
        cta: 'Open my draft',
        href: link(props.capstoneUrl, '/capstones'),
      }
    case 'lifecycle.capstone_changes':
      return {
        preview: 'Your review asked for changes',
        heading: 'Your capstone review asks for changes',
        body: `the review of ${capstone} asked for some changes. Read the notes, update your work and send it back.`,
        cta: 'Read the review notes',
        href: link(props.capstoneUrl, '/capstones'),
      }
    case 'lifecycle.next_module':
      return {
        preview: 'Your next module is ready',
        heading: 'Ready for the next module?',
        body: `you finished ${props.moduleTitle || 'a module'}. ${props.nextModuleTitle ? `Next is ${props.nextModuleTitle}.` : 'The next one is ready for you.'}`,
        cta: 'Start the next module',
        href: link(props.nextModuleUrl, '/academy'),
      }
    case 'lifecycle.certificate_followup': {
      const links: Array<[string, string]> = []
      if (props.verificationUrl) links.push(['See your verification page', tag(props.verificationUrl)])
      if (props.inviteUrl) links.push(['Invite a friend to learn with you', tag(props.inviteUrl)])
      if (props.testimonialUrl) links.push(['Write a short review of Prodily', tag(props.testimonialUrl)])
      return {
        preview: 'Add your certificate to LinkedIn',
        heading: 'Show your certificate on LinkedIn',
        body: `you earned ${props.certificateTitle ? `your ${props.certificateTitle} certificate` : 'a certificate'}. Add it to your LinkedIn profile so people can see it.`,
        cta: props.linkedInUrl ? 'Add to LinkedIn' : 'Open my certificates',
        href: link(props.linkedInUrl, '/progress/certificates'),
        links,
      }
    }
    case 'lifecycle.weekly_digest':
      return {
        preview: 'Something new to read this week',
        heading: posts[0]?.title ?? 'This week on Prodily',
        body: posts.length ? 'here is what is new on the Prodily blog.' : 'here is one lesson for this week.',
        cta: posts.length ? 'Read the post' : 'Open the lesson',
        href: posts[0]?.url ?? link(props.lessonUrl, '/dashboard'),
        posts,
        links: posts.length ? lesson : [],
      }
    case 'lifecycle.weekly_next_lesson':
      return {
        preview: 'One lesson, ready when you are',
        heading: props.lessonTitle || 'Your next lesson',
        body: `${title ? `your next lesson is ${title}.` : 'your next lesson is ready.'} It is a good size for one sitting, and your progress is saved.`,
        cta: 'Open the lesson',
        href: link(props.lessonUrl, '/dashboard'),
      }
    case 'lifecycle.weekly_interview_question':
      return {
        preview: props.question || 'One question to think about',
        heading: 'How would you answer this?',
        body: `here is one interview question${title ? ` from the lesson ${title}` : ''}. Give it two minutes and say your answer out loud before you read on.`,
        lines: props.question ? [props.question] : [],
        cta: 'Read the lesson',
        href: link(props.lessonUrl, '/academy'),
      }
    case 'lifecycle.weekly_where_you_stopped': {
      const count = props.doneCount ?? 0
      const so = count > 0 ? `you finished ${count} ${count === 1 ? 'lesson' : 'lessons'}.` : 'you have started your first lessons.'
      return {
        preview: props.lessonTitle ? `Next: ${props.lessonTitle}` : 'Your progress is saved',
        heading: 'Where you stopped',
        body: `${so} ${title ? `Next is ${title}.` : 'Your next lesson is ready.'}`,
        cta: 'Carry on from here',
        href: link(props.lessonUrl, '/dashboard'),
      }
    }
    case 'lifecycle.weekly_capstone_brief':
      return {
        preview: props.tagline || 'A real product task to read',
        heading: props.capstoneTitle || 'A capstone brief',
        body: `here is one capstone brief. ${props.tagline || ''}${props.estimatedHours ? ` Plan on ${props.estimatedHours}.` : ''} Read it to see how a product task is set up.`,
        cta: 'Read the brief',
        href: link(props.capstoneUrl, '/capstones'),
      }
    case 'lifecycle.weekly_finished_work':
      return {
        preview: 'See how another learner did it',
        heading: props.moduleTitle ? `A finished ${props.moduleTitle} capstone` : 'A finished capstone',
        body: 'another learner finished this capstone and made it public. Read it and ask yourself what you would do differently.',
        cta: 'Read the work',
        href: link(props.workUrl, '/capstones'),
      }
    case 'lifecycle.weekly_framework':
      return {
        preview: 'When to use it, in a few lines',
        heading: props.frameworkTitle || 'One framework',
        body: 'here is one framework worth keeping.',
        lines: props.whenToUse ? [props.whenToUse] : [],
        cta: 'See a worked example',
        href: link(props.frameworkUrl, '/frameworks'),
      }
    case 'lifecycle.weekly_quiz_question':
      return {
        preview: props.question || 'Pick your answer first',
        heading: 'One quiz question',
        body: `pick your answer first, then check it in the lesson${title ? ` ${title}` : ''}.`,
        lines: props.question ? [props.question, ...(props.options ?? []).map((option, i) => `${String.fromCharCode(65 + i)}. ${option}`)] : [],
        cta: 'Check my answer',
        href: link(props.lessonUrl, '/academy'),
      }
    case 'lifecycle.weekly_whats_new': {
      const entries = cards(props.entries)
      return {
        preview: entries[0]?.title ?? 'A short update',
        heading: 'What is new on Prodily',
        body: 'here is what is new since you last studied.',
        cta: 'Take a look',
        href: entries[0]?.url ?? link(null, '/dashboard'),
        posts: entries,
      }
    }
    case 'lifecycle.weekly_keep_writing': {
      // No token, no pace links: the button then opens the settings page.
      const pace = (value: string) =>
        props.unsubscribeToken
          ? tag(`${appUrl}/api/email/pace?token=${encodeURIComponent(props.unsubscribeToken)}&pace=${value}`)
          : null
      const keep = pace('weekly')
      return {
        preview: 'You choose how often',
        heading: 'Should we keep writing?',
        body: 'we send one short email a week while you are away. You choose: keep it weekly, get one every 3 weeks, or stop these. Other emails stay as they are.',
        cta: keep ? 'Keep sending weekly' : 'Choose in email settings',
        href: keep ?? link(null, '/settings?tab=notifications'),
        links: keep
          ? [
              ['Send fewer, one every 3 weeks', pace('fewer')!],
              ['Stop these weekly emails', pace('stopped')!],
            ]
          : [],
      }
    }
  }
}

export const LifecycleFollowUpEmail: React.FC<LifecycleFollowUpEmailProps> = (props) => {
  const appUrl = (props.appUrl || BRAND.siteUrl).replace(/\/$/, '')
  const content = build(props, appUrl)
  const custom = props.customText ?? {}
  const [firstLine, ...moreLines] = (custom.body ?? content.body).split(/\s*\n\s*/)
  const text = { fontSize: '14px', color: '#171A17' }
  const anchor = { color: '#1F6B4E', fontWeight: 600 }

  return (
    <EmailWrapper previewText={custom.preview ?? content.preview} unsubscribeToken={props.unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>{custom.heading ?? content.heading}</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Hi {props.userName || 'Learner'}, {firstLine}
      </p>
      {moreLines.map((line, i) => (
        <p key={i} style={{ fontSize: '14px', color: '#70685A' }}>
          {line}
        </p>
      ))}
      {content.posts?.map((post) => (
        <p key={post.url} style={text}>
          <a href={post.url} style={anchor}>
            {post.title}
          </a>
          {post.excerpt ? <><br />{post.excerpt}</> : null}
        </p>
      ))}
      {content.lines?.map((line) => (
        <p key={line} style={text}>
          {line}
        </p>
      ))}
      <Button href={content.href}>{custom.button ?? content.cta}</Button>
      {content.links?.map(([label, href]) => (
        <p key={href} style={text}>
          <a href={href} style={anchor}>
            {label}
          </a>
        </p>
      ))}
    </EmailWrapper>
  )
}
