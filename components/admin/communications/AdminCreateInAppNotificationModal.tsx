'use client'

import React, { useState, useEffect } from 'react'
import {
  X,
  Bell,
  Send,
  Calendar,
  Target,
  Link as LinkIcon,
  Filter,
  AlertTriangle,
  ShieldAlert,
} from 'lucide-react'
import { useAdminToast } from '@/components/admin/shell/admin-toast'
import { AdminUserMultiSelectPicker, type SelectedUser } from '@/components/admin/ui/AdminUserMultiSelectPicker'
import { apiPost } from '@/lib/api/client'
import type {
  InAppPriorityLevel,
  InAppCategory,
  InAppAudienceType,
  InAppBroadcastItem,
} from '@/lib/admin/in-app-manager-service'
import type { AdminUserFilters } from '@/lib/admin/types'

interface AdminCreateInAppNotificationModalProps {
  open: boolean
  onClose: () => void
  onCreated: (item: InAppBroadcastItem) => void
}

const CATEGORIES: Array<{ key: InAppCategory; label: string }> = [
  { key: 'announcement', label: 'Announcement' },
  { key: 'learning', label: 'Learning & Curriculum' },
  { key: 'achievements', label: 'Achievements & Badges' },
  { key: 'product_updates', label: 'Product Update' },
  { key: 'security', label: 'Security & Account' },
  { key: 'marketing', label: 'Marketing & Community' },
]

const PRIORITIES: Array<{ key: InAppPriorityLevel; label: string; desc: string; color: string }> = [
  { key: 'urgent', label: 'Urgent', desc: 'Critical alerts shown prominently at the top', color: 'text-danger border-red-500/30 bg-red-500/10' },
  { key: 'high', label: 'High', desc: 'Important course updates & time-sensitive notices', color: 'text-warning border-amber-500/30 bg-amber-500/10' },
  { key: 'medium', label: 'Medium', desc: 'Standard updates & milestones (default)', color: 'text-info border-blue-500/30 bg-blue-500/10' },
  { key: 'low', label: 'Low', desc: 'Optional tips & background announcements', color: 'text-slate-400 border-slate-500/30 bg-slate-500/10' },
]

export function AdminCreateInAppNotificationModal({
  open,
  onClose,
  onCreated,
}: AdminCreateInAppNotificationModalProps) {
  const { toast } = useAdminToast()

  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [category, setCategory] = useState<InAppCategory>('announcement')
  const [priority, setPriority] = useState<InAppPriorityLevel>('medium')
  const [actionUrl, setActionUrl] = useState('')
  const [audience, setAudience] = useState<InAppAudienceType>('all')
  const [targetUserId, setTargetUserId] = useState('')
  const [selectedUsers, setSelectedUsers] = useState<SelectedUser[]>([])
  const [targetCohortId, setTargetCohortId] = useState('')
  const [sendTiming, setSendTiming] = useState<'immediate' | 'schedule' | 'draft'>('immediate')
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('09:00')
  const [expiresAt, setExpiresAt] = useState('')

  // Unified recipient filters
  const [filters, setFilters] = useState<AdminUserFilters>({})
  const [showFilterPanel, setShowFilterPanel] = useState(false)
  const [recipientCount, setRecipientCount] = useState<number | null>(null)
  const [calculatingCount, setCalculatingCount] = useState(false)
  const [sampleUsers, setSampleUsers] = useState<Array<{ id: string; email: string; name?: string }>>([])
  const [loadingSample, setLoadingSample] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showBroadConfirmation, setShowBroadConfirmation] = useState(false)

  // Recalculate recipient count
  useEffect(() => {
    if (!open) return
    let active = true

    const run = async () => {
      try {
        setCalculatingCount(true)
        const result = await apiPost<{ success?: boolean; count?: number }>(
          '/api/admin/notifications/in-app/recipient-count',
          {
            audience,
            targetUserId: targetUserId.trim() || undefined,
            targetCohortId: targetCohortId.trim() || undefined,
            recipientFilters: filters,
          }
        )
        if (active && result.ok && result.data.count !== undefined) {
          setRecipientCount(result.data.count)
        }
      } catch {
        // ignore
      } finally {
        if (active) setCalculatingCount(false)
      }
    }

    void run()
    return () => {
      active = false
    }
  }, [open, audience, targetUserId, targetCohortId, filters])

  const fetchSample = async () => {
    setLoadingSample(true)
    try {
      const result = await apiPost<{ success?: boolean; users?: Array<{ id: string; email: string; name?: string }> }>(
        '/api/admin/notifications/in-app/recipient-sample',
        {
          audience,
          targetUserId: targetUserId.trim() || undefined,
          targetCohortId: targetCohortId.trim() || undefined,
          recipientFilters: filters,
          limit: 5,
        }
      )
      if (result.ok && result.data.users) {
        setSampleUsers(result.data.users)
      }
    } catch {
      // ignore
    } finally {
      setLoadingSample(false)
    }
  }

  if (!open) return null

  const handleSubmit = async (submitType: 'immediate' | 'schedule' | 'draft') => {
    if (!title.trim() || !body.trim()) {
      toast('Title and body content are required.', 'error')
      return
    }

    if (audience === 'individual' && !targetUserId.trim()) {
      toast('Target User ID is required for individual audience.', 'error')
      return
    }

    if (audience === 'cohort' && !targetCohortId.trim()) {
      toast('Cohort ID is required for cohort audience.', 'error')
      return
    }

    let scheduledAtIso: string | null = null
    if (submitType === 'schedule') {
      if (!scheduledDate) {
        toast('Scheduled date is required.', 'error')
        return
      }
      scheduledAtIso = new Date(`${scheduledDate}T${scheduledTime || '09:00'}:00`).toISOString()
      if (new Date(scheduledAtIso).getTime() <= Date.now()) {
        toast('Scheduled time must be in the future.', 'error')
        return
      }
    }

    setIsSubmitting(true)
    try {
      const payload = {
        title: title.trim(),
        body: body.trim(),
        category,
        priority,
        actionUrl: actionUrl.trim() || null,
        audience,
        targetUserId: audience === 'individual' ? targetUserId.trim() : null,
        targetCohortId: audience === 'cohort' ? targetCohortId.trim() : null,
        recipientFilters: audience === 'filtered' ? filters : {},
        scheduledAt: scheduledAtIso,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        status: submitType === 'immediate' ? 'sending' : submitType === 'schedule' ? 'scheduled' : 'draft',
      }

      const result = await apiPost<{ success?: boolean; item: InAppBroadcastItem; error?: string }>(
        '/api/admin/notifications/in-app',
        payload
      )

      if (!result.ok || !result.data?.item) {
        const errorMsg = !result.ok ? result.error.message : (result.data?.error || 'Failed to create in-app notification')
        throw new Error(errorMsg)
      }

      toast(
        submitType === 'immediate'
          ? 'In-App notification dispatched successfully!'
          : submitType === 'schedule'
          ? 'In-App notification scheduled successfully!'
          : 'In-App notification saved as draft.',
        'success'
      )

      onCreated(result.data.item)
      onClose()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Action failed', 'error')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="admin-sheet-overlay fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="admin-sheet admin-sheet-pad bg-admin-surface border border-admin-border rounded-xl max-w-2xl w-full p-6 space-y-6 shadow-2xl my-8 max-sm:overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-admin-border pb-4">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-lg bg-admin-accent-soft border border-admin-accent/25">
              <Bell className="w-5 h-5 text-admin-accent" />
            </span>
            <div>
              <h2 className="text-base font-bold text-admin-fg">Create In-App Notification</h2>
              <p className="text-xs text-admin-fg-muted">
                Compose and dispatch notifications directly to learner inboxes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-admin-fg-muted hover:text-admin-fg hover:bg-admin-surface-raised transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => e.preventDefault()} className="space-y-5">
          {/* Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-admin-fg">Notification Title *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. New Capstone Project Available"
                className="w-full px-3 py-2 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg placeholder:text-admin-fg-subtle focus:outline-none focus:border-admin-accent"
                maxLength={150}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-admin-fg">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as InAppCategory)}
                className="w-full px-3 py-2 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg focus:outline-none focus:border-admin-accent"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Body */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-admin-fg">Notification Content / Body *</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              placeholder="Enter message text that will appear in learner notification center..."
              className="w-full px-3 py-2 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg placeholder:text-admin-fg-subtle focus:outline-none focus:border-admin-accent resize-none"
              maxLength={2000}
            />
          </div>

          {/* Priority Selection */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-admin-fg">Delivery Priority</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PRIORITIES.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPriority(p.key)}
                  className={`p-2.5 rounded-lg border text-left transition-[color,background-color,border-color,box-shadow] cursor-pointer ${
                    priority === p.key
                      ? `${p.color} ring-1 ring-admin-accent font-semibold`
                      : 'border-admin-border bg-admin-surface-raised/40 text-admin-fg-muted hover:border-admin-border-strong'
                  }`}
                >
                  <div className="text-xs font-bold">{p.label}</div>
                  <div className="text-[10px] opacity-75 mt-0.5 line-clamp-1">{p.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Action Deep Link */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-admin-fg flex items-center gap-1.5">
                <LinkIcon className="w-3.5 h-3.5 text-admin-accent" /> Action / CTA Deep Link (Optional)
              </label>
              <span className="text-[10px] text-admin-fg-subtle">e.g. /academy, /badges, /progress</span>
            </div>
            <input
              type="text"
              value={actionUrl}
              onChange={(e) => setActionUrl(e.target.value)}
              placeholder="/academy/core-principles/lesson-1"
              className="w-full px-3 py-2 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg placeholder:text-admin-fg-subtle focus:outline-none focus:border-admin-accent font-mono"
            />
          </div>

          {/* Audience Targeting */}
          <div className="space-y-3 p-3.5 rounded-xl bg-admin-surface-raised/50 border border-admin-border">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-admin-fg flex items-center gap-1.5">
                <Target className="w-4 h-4 text-admin-accent" /> Target Audience
              </span>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-admin-accent-soft text-admin-accent font-semibold">
                  {calculatingCount ? 'Counting...' : `~${recipientCount ?? 0} recipients`}
                </span>
                <button
                  type="button"
                  onClick={fetchSample}
                  className="text-[10px] text-admin-fg-muted hover:text-admin-fg underline cursor-pointer"
                >
                  {loadingSample ? 'Loading...' : 'Sample'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { key: 'all', label: 'All Learners' },
                { key: 'filtered', label: 'Filtered Audience' },
                { key: 'cohort', label: 'Specific Cohort' },
                { key: 'individual', label: 'Individual User' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setAudience(opt.key as InAppAudienceType)}
                  className={`px-3 py-2 text-xs rounded-lg border text-center transition-colors cursor-pointer ${
                    audience === opt.key
                      ? 'bg-admin-accent text-admin-accent-fg border-admin-accent font-semibold'
                      : 'bg-admin-surface border-admin-border text-admin-fg-muted hover:text-admin-fg'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Target inputs */}
            {audience === 'individual' && (
              <div className="space-y-2 pt-1">
                <label className="text-[11px] font-semibold text-admin-fg-muted block">
                  Select Target Learner
                </label>
                <AdminUserMultiSelectPicker
                  singleSelect
                  selectedUsers={selectedUsers}
                  onChange={(users) => {
                    setSelectedUsers(users)
                    if (users.length > 0) {
                      setTargetUserId(users[0].id)
                    } else {
                      setTargetUserId('')
                    }
                  }}
                  placeholder="Search by learner name, email or @username..."
                />
                {!selectedUsers.length && (
                  <div className="space-y-1">
                    <span className="text-[10px] text-admin-fg-subtle">Or paste User UUID directly:</span>
                    <input
                      type="text"
                      value={targetUserId}
                      onChange={(e) => setTargetUserId(e.target.value)}
                      placeholder="e.g. 550e8400-e29b-41d4-a716-446655440000"
                      className="w-full px-3 py-1.5 text-xs bg-admin-surface border border-admin-border rounded-lg text-admin-fg font-mono placeholder:text-admin-fg-subtle focus:outline-none focus:border-admin-accent"
                    />
                  </div>
                )}
              </div>
            )}

            {audience === 'cohort' && (
              <div className="space-y-1 pt-1">
                <input
                  type="text"
                  value={targetCohortId}
                  onChange={(e) => setTargetCohortId(e.target.value)}
                  placeholder="Enter Cohort UUID (e.g. 123e4567-e89b-12d3-a456-426614174000)"
                  className="w-full px-3 py-2 text-xs bg-admin-surface border border-admin-border rounded-lg text-admin-fg font-mono placeholder:text-admin-fg-subtle focus:outline-none focus:border-admin-accent"
                />
              </div>
            )}

            {audience === 'filtered' && (
              <div className="pt-2 border-t border-admin-border/50 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-admin-fg-muted flex items-center gap-1">
                    <Filter className="w-3 h-3" /> Unified Server-Side Filter Rules
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFilterPanel(!showFilterPanel)}
                    className="text-[11px] text-admin-accent hover:underline cursor-pointer"
                  >
                    {showFilterPanel ? 'Hide Filters' : 'Customize Filters'}
                  </button>
                </div>

                {showFilterPanel && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-lg bg-admin-surface border border-admin-border">
                    <div>
                      <label className="text-[10px] text-admin-fg-muted">Onboarding</label>
                      <select
                        value={filters.onboardingStatus || 'all'}
                        onChange={(e) =>
                          setFilters({
                            ...filters,
                            onboardingStatus: e.target.value === 'all' ? undefined : (e.target.value as 'completed' | 'incomplete'),
                          })
                        }
                        className="w-full px-2 py-1 text-[11px] bg-admin-surface-raised border border-admin-border rounded text-admin-fg"
                      >
                        <option value="all">All Statuses</option>
                        <option value="completed">Completed Onboarding</option>
                        <option value="incomplete">Pending Onboarding</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] text-admin-fg-muted">Verification</label>
                      <select
                        value={filters.verification || 'all'}
                        onChange={(e) =>
                          setFilters({
                            ...filters,
                            verification: e.target.value === 'all' ? undefined : (e.target.value as 'verified' | 'unverified'),
                          })
                        }
                        className="w-full px-2 py-1 text-[11px] bg-admin-surface-raised border border-admin-border rounded text-admin-fg"
                      >
                        <option value="all">All Learners</option>
                        <option value="verified">Verified Only</option>
                        <option value="unverified">Unverified Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] text-admin-fg-muted">Role</label>
                      <select
                        value={filters.role || 'all'}
                        onChange={(e) =>
                          setFilters({
                            ...filters,
                            role: e.target.value === 'all' ? undefined : (e.target.value as 'admin' | 'learner'),
                          })
                        }
                        className="w-full px-2 py-1 text-[11px] bg-admin-surface-raised border border-admin-border rounded text-admin-fg"
                      >
                        <option value="all">All Roles</option>
                        <option value="learner">Learners Only</option>
                        <option value="admin">Admins Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] text-admin-fg-muted">Activity</label>
                      <select
                        value={filters.activity || 'all'}
                        onChange={(e) =>
                          setFilters({
                            ...filters,
                            activity: e.target.value === 'all' ? undefined : (e.target.value as 'active' | 'inactive'),
                          })
                        }
                        className="w-full px-2 py-1 text-[11px] bg-admin-surface-raised border border-admin-border rounded text-admin-fg"
                      >
                        <option value="all">Any Activity</option>
                        <option value="active">Active (last 30d)</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {sampleUsers.length > 0 && (
              <div className="p-2.5 rounded-lg bg-admin-surface border border-admin-border text-[11px] space-y-1">
                <span className="text-[10px] font-bold text-admin-fg-muted uppercase">Sample Recipients:</span>
                <div className="flex flex-wrap gap-1.5">
                  {sampleUsers.map((u) => (
                    <span key={u.id} className="px-2 py-0.5 rounded bg-admin-surface-raised text-admin-fg text-[10px] font-mono">
                      {u.name || u.email}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Delivery Timing & Expiration */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-admin-fg">Delivery Timing</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { key: 'immediate', label: 'Send Now' },
                  { key: 'schedule', label: 'Schedule' },
                  { key: 'draft', label: 'Draft Only' },
                ].map((timing) => (
                  <button
                    key={timing.key}
                    type="button"
                    onClick={() => setSendTiming(timing.key as never)}
                    className={`px-2 py-1.5 text-xs rounded-lg border text-center transition-colors cursor-pointer ${
                      sendTiming === timing.key
                        ? 'bg-admin-accent-soft border-admin-accent text-admin-accent font-semibold'
                        : 'border-admin-border text-admin-fg-muted hover:text-admin-fg'
                    }`}
                  >
                    {timing.label}
                  </button>
                ))}
              </div>

              {sendTiming === 'schedule' && (
                <div className="grid grid-cols-2 gap-2 pt-1.5">
                  <div>
                    <input
                      type="date"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg"
                    />
                  </div>
                  <div>
                    <input
                      type="time"
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-admin-fg flex items-center justify-between">
                <span>Expiration Date (Optional)</span>
                <span className="text-[10px] text-admin-fg-subtle">Temporary notification</span>
              </label>
              <input
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-admin-surface-raised border border-admin-border rounded-lg text-admin-fg"
              />
              <p className="text-[10px] text-admin-fg-subtle">
                Leaves learner inbox after expiration. If unset, persists for default 45 days.
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-admin-border">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-admin-fg-muted hover:text-admin-fg transition-colors cursor-pointer"
            >
              Cancel
            </button>

            {sendTiming === 'draft' && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSubmit('draft')}
                className="px-4 py-2 text-xs font-bold rounded-lg bg-admin-surface-raised border border-admin-border text-admin-fg hover:bg-admin-surface-raised/80 transition-colors cursor-pointer"
              >
                Save as Draft
              </button>
            )}

            {sendTiming === 'schedule' && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSubmit('schedule')}
                className="px-4 py-2 text-xs font-bold rounded-lg bg-admin-accent text-admin-accent-fg hover:bg-admin-accent/90 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" /> Schedule Notification
              </button>
            )}

            {sendTiming === 'immediate' && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  if (audience === 'all' || (recipientCount !== null && recipientCount > 25)) {
                    setShowBroadConfirmation(true)
                  } else {
                    void handleSubmit('immediate')
                  }
                }}
                className="px-5 py-2 text-xs font-bold rounded-lg bg-admin-accent text-admin-accent-fg hover:bg-admin-accent/90 transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Send Immediately
              </button>
            )}
          </div>
        </form>

        {/* Broad Audience Safety Confirmation Dialog */}
        {showBroadConfirmation && (
          <div className="fixed inset-0 z-60 bg-black/70 flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-admin-surface border border-admin-danger/40 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-admin-danger-soft text-admin-danger border border-admin-danger/30">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-admin-fg">Confirm Notification Broadcast</h3>
                  <p className="text-xs text-admin-fg-muted">Broad learner reach verification</p>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-admin-surface-raised border border-admin-border text-xs space-y-2">
                <div className="flex justify-between">
                  <span className="text-admin-fg-muted">Target Audience:</span>
                  <span className="font-semibold text-admin-fg capitalize">{audience}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-admin-fg-muted">Estimated Recipients:</span>
                  <span className="font-bold text-admin-accent font-mono">
                    ~{recipientCount !== null ? recipientCount.toLocaleString() : 'All'} learners
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-admin-fg-muted">Priority:</span>
                  <span className="font-semibold text-admin-fg uppercase text-[10px]">{priority}</span>
                </div>
                <div className="pt-2 border-t border-admin-border/50 text-[11px] text-admin-danger flex items-start gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This notification will be dispatched immediately into all targeted learner inboxes and trigger live badge counts.
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setShowBroadConfirmation(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-admin-fg-muted hover:text-admin-fg rounded-lg transition-colors cursor-pointer"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setShowBroadConfirmation(false)
                    void handleSubmit('immediate')
                  }}
                  className="px-4 py-1.5 text-xs font-bold rounded-lg bg-admin-danger text-white hover:bg-admin-danger/90 transition-colors flex items-center gap-1.5 cursor-pointer shadow-lg shadow-admin-danger/20"
                >
                  <Send className="w-3.5 h-3.5" /> Confirm & Dispatch Now
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
