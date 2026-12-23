import { BRAND } from '@/lib/brand'

/**
 * Absolute URL of a learner-site page (admin split). The console runs on its own host, so a
 * relative link such as `/p/alice` would 404 here.
 */
export function learnerUrl(path: string): string {
  return `${BRAND.siteUrl}${path.startsWith('/') ? path : `/${path}`}`
}
