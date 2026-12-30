import { humanizeKey } from './format'

/**
 * Plain-language names for the action keys stored in `admin_audit_logs`.
 *
 * The keys are never renamed: old rows keep them and the security summary matches on them.
 * A key that is missing here still reads as words ("Some new action"), so a new action never
 * has to be added at the same time as its label. No server imports, so a page can use the
 * list for a filter.
 */
export const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  access_denied: 'Admin access refused',
  admin_reset_module: 'Reset a module for a user',
  admin_reset_progress: 'Reset all progress for a user',
  admin_user_deleted: 'Deleted a user',
  announcement_created: 'Created an announcement',
  announcement_deleted: 'Deleted an announcement',
  announcement_updated: 'Changed an announcement',
  'builders.note_add': 'Added a note to a contribution',
  'builders.status_change': 'Changed a contribution status',
  'builders.view': 'Opened a contribution',
  CANCEL_BROADCAST: 'Cancelled an email broadcast',
  capstone_approve: 'Approved a capstone',
  capstone_reject: 'Rejected a capstone',
  capstone_request_changes: 'Asked for changes to a capstone',
  contact_message_archived: 'Archived a contact message',
  contact_message_new: 'Marked a contact message as new',
  contact_message_read: 'Marked a contact message as read',
  contact_message_resolved: 'Resolved a contact message',
  CREATE_BROADCAST: 'Created an email broadcast',
  cron_run_now: 'Ran a scheduled job by hand',
  cron_run_failed: 'A job run by hand did not finish',
  DELETE_BROADCAST: 'Deleted an email broadcast',
  digest_run_now_triggered: 'Sent a digest by hand',
  disable_feature_flag: 'Turned off a feature flag',
  email_address_blocked: 'Blocked an email address',
  email_address_unblocked: 'Unblocked an email address',
  email_automation_daily_limit: 'Changed the daily email limit',
  email_automation_global_pause: 'Paused or resumed all automated emails',
  email_automation_toggle: 'Turned an email automation on or off',
  email_digest_schedule_updated: 'Changed a digest schedule',
  email_queue_batch_retried: 'Retried selected emails',
  email_queue_retried: 'Retried an email',
  email_queue_retry_all: 'Retried all failed emails',
  enable_feature_flag: 'Turned on a feature flag',
  EXECUTE_BROADCAST_BATCH: 'Sent an email broadcast batch',
  feedback_status_dismissed: 'Dismissed feedback',
  feedback_status_new: 'Marked feedback as new',
  feedback_status_planned: 'Planned feedback',
  feedback_status_resolved: 'Resolved feedback',
  feedback_status_reviewed: 'Marked feedback as reviewed',
  fellow_request_approved: 'Approved a Fellow request',
  fellow_request_rejected: 'Rejected a Fellow request',
  fellow_request_undone: 'A Fellow approval did not go through',
  generate_test_certificate: 'Generated a test certificate',
  grant_admin_role: 'Gave a user admin access',
  grant_fellow_status: 'Gave a user Fellow status',
  in_app_notification_cancelled: 'Cancelled an in-app notification',
  in_app_notification_created: 'Created an in-app notification',
  in_app_notification_deleted: 'Deleted an in-app notification',
  in_app_notification_executed: 'Sent an in-app notification',
  in_app_notification_paused: 'Paused an in-app notification',
  in_app_notification_resumed: 'Resumed an in-app notification',
  in_app_notification_updated: 'Changed an in-app notification',
  notification_broadcast_sent: 'Sent a notification to users',
  notification_broadcast_started: 'Started sending a notification to users',
  notification_paused: 'Paused a notification template',
  notification_resumed: 'Resumed a notification template',
  notification_template_created: 'Created a notification template',
  notification_template_draft_saved: 'Saved a notification template draft',
  notification_template_published: 'Published a notification template',
  reset_portfolio_verification: 'Reset portfolio verification to automatic',
  revoke_admin_role: 'Removed admin access from a user',
  revoke_fellow_status: 'Removed Fellow status from a user',
  SCHEDULE_BROADCAST: 'Scheduled an email broadcast',
  security_digest_generated: 'Generated a security summary',
  SEND_PRODUCTION_EMAIL: 'Sent an email to a user',
  SEND_PRODUCTION_EMAIL_FAILED: 'Tried to send an email to a user, and it failed',
  send_test_email: 'Sent a test email',
  set_portfolio_verification_rejected: 'Marked a portfolio as not verified',
  set_portfolio_verification_verified: 'Marked a portfolio as verified',
  system_alert_acknowledged: 'Acknowledged alerts',
  system_alert_new: 'Reopened alerts',
  system_alert_resolved: 'Resolved alerts',
  system_error_acknowledged: 'Acknowledged an error',
  system_error_ignored: 'Ignored an error',
  system_error_new: 'Reopened an error',
  system_error_resolved: 'Resolved an error',
  system_error_unignored: 'Stopped ignoring an error',
  template_test_sent: 'Sent a template test',
  testimonial_approve: 'Approved a testimonial',
  testimonial_edit: 'Edited a testimonial',
  testimonial_publish: 'Published a testimonial',
  testimonial_reject: 'Rejected a testimonial',
  testimonial_unpublish: 'Unpublished a testimonial',
  trigger_email_queue_processing: 'Ran the email queue by hand',
  UPDATE_BROADCAST: 'Changed an email broadcast',
  update_email_settings: 'Changed email settings',
  update_learning_settings: 'Changed learning settings',
  update_notification_settings: 'Changed notification settings',
  update_onboarding_settings: 'Changed onboarding settings',
  update_product_settings: 'Changed product settings',
  weekly_email_text_saved: 'Changed the text of a weekly email',
}

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? humanizeKey(action.toLowerCase())
}

/** Keys whose label contains `term`, so the filter also finds what the page shows. */
export function auditActionsLabelled(term: string): string[] {
  const needle = term.trim().toLowerCase()
  if (!needle) return []
  return Object.keys(AUDIT_ACTION_LABELS).filter((key) => AUDIT_ACTION_LABELS[key].toLowerCase().includes(needle))
}
