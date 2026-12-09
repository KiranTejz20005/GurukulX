import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Role } from './auth-types'
import { filterByRole, hasRole } from './nav'

let mockRole: Role | null = 'STUDENT'
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ role: mockRole, workspaces: [], workspaceId: null, isStaff: mockRole !== 'STUDENT' }),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/courses', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/layout/UserNavPopover', () => ({ UserNavPopover: () => null }))
vi.mock('@/components/layout/EarlyAdopterCard', () => ({ EarlyAdopterCard: () => null }))

describe('role helpers', () => {
  it('orders roles', () => {
    expect(hasRole('ADMIN', 'INSTRUCTOR')).toBe(true)
    expect(hasRole('STUDENT', 'INSTRUCTOR')).toBe(false)
    expect(hasRole(null, 'STUDENT')).toBe(false)
  })
  it('filters items and sub items', () => {
    const items = [{ label: 'a' }, { label: 'b', minRole: 'ADMIN' as Role }]
    expect(filterByRole(items, 'INSTRUCTOR').map((i) => i.label)).toEqual(['a'])
  })
})

describe('AppSidebar role-aware rendering', () => {
  beforeEach(() => {
    window.matchMedia = window.matchMedia || ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList)
  })
  async function renderSidebar() {
    const { AppSidebar } = await import('@/components/layout/Sidebar')
    const { SidebarProvider } = await import('@/components/ui/sidebar')
    render(<SidebarProvider><AppSidebar /></SidebarProvider>)
  }
  it('hides admin and instructor items from students', async () => {
    mockRole = 'STUDENT'
    await renderSidebar()
    expect(screen.getByText('Courses')).toBeInTheDocument()
    for (const hidden of ['Setup', 'Media', 'Audience', 'MCP', 'Settings', 'Stats']) {
      expect(screen.queryByText(hidden)).not.toBeInTheDocument()
    }
  })
  it('shows everything to admins', async () => {
    mockRole = 'ADMIN'
    await renderSidebar()
    for (const shown of ['Courses', 'Media', 'Audience', 'MCP', 'Settings', 'Stats']) {
      expect(screen.getByText(shown)).toBeInTheDocument()
    }
  })
})
