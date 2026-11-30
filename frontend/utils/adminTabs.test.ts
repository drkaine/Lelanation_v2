import { describe, expect, it } from 'vitest'
import { ADMIN_TABS, resolveAdminTab } from './adminTabs'

describe('resolveAdminTab', () => {
  it('keeps a known tab', () => {
    expect(resolveAdminTab('poller')).toBe('poller')
    expect(resolveAdminTab('data')).toBe('data')
  })

  it('falls back to monitoring for unknown or missing values', () => {
    expect(resolveAdminTab(undefined)).toBe('monitoring')
    expect(resolveAdminTab('matchups')).toBe('monitoring')
    expect(resolveAdminTab(['poller'])).toBe('monitoring')
  })
})

describe('ADMIN_TABS', () => {
  it('lists each tab once, poller included', () => {
    expect(new Set(ADMIN_TABS).size).toBe(ADMIN_TABS.length)
    expect(ADMIN_TABS).toContain('poller')
  })
})
