import { redirect } from 'next/navigation'

/** The old address of the feature flags, which are a section of Settings now. */
export default function LegacyFeatureFlagsPage() {
  redirect('/admin/settings?section=feature-flags')
}
