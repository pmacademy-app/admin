import React from 'react'
import { EmailWrapper } from '../../components/EmailWrapper'
import { Button } from '../../components/Button'
import { BRAND } from '@/lib/brand'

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
  | 'lifecycle.weekly_digest'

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
}

interface Content {
  preview: string
  heading: string
  body: string
  cta: string
  href: string
  posts?: Post[]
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
  const posts = (props.posts ?? [])
    .filter((post) => post?.title && post.url)
    .slice(0, 3)
    .map((post) => ({ ...post, url: tag(post.url) }))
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
    case 'lifecycle.d90_quiet': {
      const last = props.sequence === 'lifecycle.d90_quiet'
      return {
        preview: posts[0]?.title ?? 'Your account is still here',
        heading: posts.length ? 'What is new on Prodily' : 'It has been a while',
        body: `${posts.length ? 'it has been a while, so here is something new to read.' : 'your account and your progress are still here when you want them.'}${last ? ' This is the last note of this kind.' : ''}`,
        cta: posts.length ? 'Read the newest post' : 'Open Prodily',
        href: posts[0]?.url ?? link(null, '/dashboard'),
        posts,
      }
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
  }
}

export const LifecycleFollowUpEmail: React.FC<LifecycleFollowUpEmailProps> = (props) => {
  const appUrl = (props.appUrl || BRAND.siteUrl).replace(/\/$/, '')
  const content = build(props, appUrl)
  const text = { fontSize: '14px', color: '#171A17' }
  const anchor = { color: '#1F6B4E', fontWeight: 600 }

  return (
    <EmailWrapper previewText={content.preview} unsubscribeToken={props.unsubscribeToken}>
      <h2 style={{ fontSize: '20px', color: '#171A17', marginTop: 0, fontWeight: 700 }}>{content.heading}</h2>
      <p style={{ fontSize: '14px', color: '#70685A' }}>
        Hi {props.userName || 'Learner'}, {content.body}
      </p>
      {content.posts?.map((post) => (
        <p key={post.url} style={text}>
          <a href={post.url} style={anchor}>
            {post.title}
          </a>
          {post.excerpt ? <><br />{post.excerpt}</> : null}
        </p>
      ))}
      <Button href={content.href}>{content.cta}</Button>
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
