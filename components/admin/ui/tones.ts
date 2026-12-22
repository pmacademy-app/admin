/**
 * The one tone system of the console. Every badge, banner, pill and icon chip takes its
 * colours from here, so "warning" is the same amber everywhere.
 *
 * The values are Tailwind classes backed by the `--admin-*` tokens in app/globals.css.
 * Outside the kit, use the same classes directly: `text-admin-warning`,
 * `bg-admin-warning-soft`, `border-admin-warning-border`.
 */
export type AdminTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent'

export interface AdminToneClasses {
  /** Text and icons. */
  text: string
  /** Soft fill with its matching border colour. Add `border` for the line itself. */
  surface: string
  /** Solid dot or bar. */
  dot: string
}

export const ADMIN_TONES: Record<AdminTone, AdminToneClasses> = {
  neutral: {
    text: 'text-admin-fg-muted',
    surface: 'bg-admin-neutral-soft border-admin-neutral-border',
    dot: 'bg-admin-neutral',
  },
  info: {
    text: 'text-admin-info',
    surface: 'bg-admin-info-soft border-admin-info-border',
    dot: 'bg-admin-info',
  },
  success: {
    text: 'text-admin-success',
    surface: 'bg-admin-success-soft border-admin-success-border',
    dot: 'bg-admin-success',
  },
  warning: {
    text: 'text-admin-warning',
    surface: 'bg-admin-warning-soft border-admin-warning-border',
    dot: 'bg-admin-warning',
  },
  danger: {
    text: 'text-admin-danger',
    surface: 'bg-admin-danger-soft border-admin-danger-border',
    dot: 'bg-admin-danger',
  },
  accent: {
    text: 'text-admin-accent',
    surface: 'bg-admin-accent-soft border-admin-accent-border',
    dot: 'bg-admin-accent',
  },
}
