'use client'

import React from 'react'
import { Area, Bar, CartesianGrid, ComposedChart, Line, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { BarShapeProps } from 'recharts'
import { ChartTable } from '@/components/admin/dashboard/ChartTable'
import { formatDateKey, formatNumber } from '@/lib/admin/format'
import { cn } from '@/lib/utils'

/** One day of any series the services return. `inProgress` marks the day that is still running. */
export interface DayPoint {
  date?: string
  label: string
  inProgress?: boolean
}

export interface ChartSeries {
  /** Field of the point that holds the number. */
  key: string
  label: string
  color: string
}

export interface TimeSeriesChartProps {
  points: ReadonlyArray<DayPoint>
  /** At most two: accent, then info. That pair was checked for colour blindness. */
  series: readonly ChartSeries[]
  kind: 'line' | 'bar'
  /** What the vertical axis counts, e.g. "People per day". */
  unit: string
  /** Numbers listed in the tooltip and the table but not drawn. */
  details?: ReadonlyArray<Omit<ChartSeries, 'color'>>
  /** What one point covers, when it is not a day. */
  periodName?: 'day' | 'week' | 'month'
}

export const CHART_ACCENT = 'var(--admin-accent)'
export const CHART_SECOND = 'var(--admin-info)'

const AXIS_TICK = { fill: 'var(--admin-fg-muted)', fontSize: 11 }
const numberAt = (point: DayPoint, key: string) => Number((point as unknown as Record<string, unknown>)[key] ?? 0)
const dayName = (point: DayPoint, style: 'full' | 'short') => (point.date ? formatDateKey(point.date, style) : point.label)
const isRunning = (point: DayPoint) => point.inProgress === true

type PlotRow = DayPoint & { day: string } & Record<string, unknown>

/**
 * Splits each line at the day that is still running. Drawn as one line, today's half-finished
 * count reads as a sudden drop. `<key>:done` holds the finished days; `<key>:running` holds
 * yesterday and today, so the dashed piece starts where the solid one ends.
 */
export function toPlotRows(points: ReadonlyArray<DayPoint>, keys: readonly string[]): PlotRow[] {
  return points.map((point, index) => {
    const nextIsRunning = index + 1 < points.length && isRunning(points[index + 1])
    const split = keys.flatMap((key) => {
      const value = numberAt(point, key)
      return [
        [`${key}:done`, isRunning(point) ? null : value],
        [`${key}:running`, isRunning(point) || nextIsRunning ? value : null],
      ]
    })
    return { ...point, ...Object.fromEntries(split), day: dayName(point, 'short') }
  })
}

function DayTooltip({ point, rows }: { point: DayPoint; rows: ReadonlyArray<{ key: string; label: string; color?: string }> }) {
  return (
    <div className="rounded-lg border border-admin-border bg-admin-surface px-3 py-2 text-xs shadow-popover">
      <p className="font-medium text-admin-fg-muted">
        {dayName(point, 'full')}
        {isRunning(point) && ', so far'}
      </p>
      <ul className="mt-1.5 space-y-1">
        {rows.map((row) => (
          <li key={row.key} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-0.5 w-3 shrink-0 rounded-full"
              style={{ background: row.color ?? 'transparent' }}
            />
            <span className="font-semibold tabular-nums text-admin-fg">{formatNumber(numberAt(point, row.key))}</span>
            <span className="text-admin-fg-muted">{row.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Key({ kind, color, label, running = false }: { kind: 'line' | 'bar'; color: string; label: string; running?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      {kind === 'line' ? (
        <span
          aria-hidden="true"
          className={cn('w-4 border-t-2', running && 'border-dashed')}
          style={{ borderColor: color }}
        />
      ) : (
        <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: color, opacity: running ? 0.4 : 1 }} />
      )}
      {label}
    </li>
  )
}

/** A bar with a square foot and a rounded top. The day still running is drawn lighter. */
function DayBar(props: BarShapeProps) {
  const running = isRunning(props.payload as DayPoint)
  return <Rectangle {...props} radius={[4, 4, 0, 0]} fillOpacity={running ? 0.4 : 1} />
}

/** Numbers per day, drawn as lines or bars, with one scale, a key and the same numbers as a table. */
export function TimeSeriesChart({ points, series, kind, unit, details = [], periodName = 'day' }: TimeSeriesChartProps) {
  const rows = toPlotRows(points, series.map((item) => item.key))
  const listed = [...series, ...details]
  const hasRunningDay = points.some(isRunning)
  // A single day has no line to draw, so its value needs a mark of its own.
  const markDays = points.length === 1

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-admin-fg-muted">
        <p>{unit}</p>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {series.length > 1 && series.map((item) => <Key key={item.key} kind={kind} color={item.color} label={item.label} />)}
          {hasRunningDay && <Key kind={kind} color="var(--admin-neutral)" label={periodName === 'day' ? 'Today so far' : `This ${periodName} so far`} running />}
        </ul>
      </div>

      <div className="h-60 w-full" role="img" aria-label={`Chart: ${unit}. The numbers are in the table below.`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} accessibilityLayer={false}>
            <CartesianGrid stroke="var(--admin-border)" vertical={false} />
            <XAxis dataKey="day" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: 'var(--admin-border-strong)' }} minTickGap={32} />
            <YAxis width="auto" tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={formatNumber} />
            <Tooltip
              cursor={kind === 'line' ? { stroke: 'var(--admin-border-strong)' } : { fill: 'var(--admin-surface-raised)' }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as DayPoint | undefined
                return active && point ? <DayTooltip point={point} rows={listed} /> : null
              }}
            />
            {kind === 'bar' &&
              series.map((item) => (
                <Bar key={item.key} dataKey={item.key} fill={item.color} maxBarSize={24} shape={DayBar} isAnimationActive={false} />
              ))}
            {kind === 'line' &&
              series.map((item, index) => (
                <Area
                  key={`${item.key}:done`}
                  dataKey={`${item.key}:done`}
                  type="linear"
                  stroke={item.color}
                  strokeWidth={2}
                  fill={item.color}
                  fillOpacity={index === 0 ? 0.08 : 0}
                  dot={markDays ? { r: 4, fill: item.color } : false}
                  activeDot={{ r: 4, stroke: 'var(--admin-surface)', strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
            {kind === 'line' &&
              hasRunningDay &&
              series.map((item) => (
                <Line
                  key={`${item.key}:running`}
                  dataKey={`${item.key}:running`}
                  type="linear"
                  stroke={item.color}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={markDays ? { r: 4, fill: 'var(--admin-surface)', strokeDasharray: 'none' } : false}
                  activeDot={{ r: 4, fill: 'var(--admin-surface)', stroke: item.color, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <ChartTable
        label={unit}
        columns={[periodName === 'day' ? 'Day' : periodName === 'week' ? 'Week' : 'Month', ...listed.map((item) => item.label)]}
        rows={points.map((point) => [
          `${dayName(point, 'full')}${isRunning(point) && periodName === 'day' ? ' (so far)' : ''}`,
          ...listed.map((item) => formatNumber(numberAt(point, item.key))),
        ])}
      />
    </div>
  )
}
