export type StandardFeatureFlagKey = 
  | 'EMAIL_ENABLED'
  | 'WEEKLY_RECAP_ENABLED'
  | 'IN_APP_NOTIFICATIONS_ENABLED'
  | 'ACHIEVEMENT_CELEBRATIONS_ENABLED'
  | 'MARKETING_EMAILS_ENABLED'
  | 'QUEUE_PROCESSING_ENABLED'
  | 'SCHEDULER_ENABLED'
  | 'PRODUCT_HUNT_BANNER_ENABLED'

export interface FeatureFlagRecord {
  key: string
  description?: string
  enabled: boolean
  updatedAt: string
}
