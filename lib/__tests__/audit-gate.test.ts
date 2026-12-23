import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { evaluateAudit, type AllowlistFile, type AuditReport, type Severity } from '../../scripts/ci/audit-gate'

const NOW = new Date('2026-12-23T00:00:00Z')
const ID = 'GHSA-aaaa-aaaa-aaaa'
const NONE: AllowlistFile = { advisories: [] }

const finding = (severity: Severity): AuditReport => ({
  vulnerabilities: { demo: { severity, via: [{ title: 'bad', url: `https://github.com/advisories/${ID}`, severity }] } },
})
const accepted = (reviewBy: string, reason = 'Checked: only used while building.'): AllowlistFile => ({
  advisories: [{ id: ID, package: 'demo', reason, reviewBy }],
})

describe('dependency audit gate', () => {
  it('passes without findings', () => {
    expect(evaluateAudit({ vulnerabilities: {} }, NONE, NOW).exitCode).toBe(0)
  })

  it.each(['high', 'critical'] as const)('blocks a new %s advisory', (severity) => {
    const result = evaluateAudit(finding(severity), NONE, NOW)
    expect(result.exitCode).toBe(1)
    expect(result.blocked).toMatchObject([{ id: ID, severity, kind: 'unreviewed' }])
  })

  it.each(['low', 'moderate'] as const)('lets a %s advisory pass', (severity) => {
    expect(evaluateAudit(finding(severity), NONE, NOW).exitCode).toBe(0)
  })

  it('accepts a reviewed advisory until its review date', () => {
    expect(evaluateAudit(finding('high'), accepted('2026-12-23'), NOW).exitCode).toBe(0)
    expect(evaluateAudit(finding('high'), accepted('2026-12-22'), NOW).blocked[0].kind).toBe('expired')
  })

  it('refuses an accepted advisory without a reason or a date', () => {
    expect(() => evaluateAudit(finding('high'), accepted('2027-01-01', ' '), NOW)).toThrow(/no reason/)
    expect(() => evaluateAudit(finding('high'), accepted(''), NOW)).toThrow(/no reviewBy/)
  })

  it('names accepted advisories that npm no longer reports, without failing', () => {
    const result = evaluateAudit({ vulnerabilities: {} }, accepted('2027-01-01'), NOW)
    expect(result.stale.map((entry) => entry.id)).toEqual([ID])
    expect(result.exitCode).toBe(0)
  })

  it('runs in CI before a deploy and cannot be skipped', () => {
    const ci = readFileSync(path.resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf8')
    const check = ci.slice(ci.indexOf('  check:'), ci.indexOf('  deploy:'))
    expect(check).toContain('npm run audit:gate')
    expect(ci).toMatch(/deploy:[\s\S]*?needs: \[check\]/)
    expect(ci).not.toContain('continue-on-error')
  })
})
