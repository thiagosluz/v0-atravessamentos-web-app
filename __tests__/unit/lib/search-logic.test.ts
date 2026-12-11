import { describe, it, expect, vi, beforeEach } from 'vitest'
import { globalSearch } from '@/lib/actions/search'
import { createAdminClient } from '@/lib/supabase/admin'
import { isStaffSession } from '@/lib/utils/auth-guard'

// Mock do Supabase
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn()
}))

// O papel é decidido no servidor a partir da sessão
vi.mock('@/lib/utils/auth-guard', () => ({
  isStaffSession: vi.fn()
}))

describe('globalSearch logic', () => {
  const mockSupabase: any = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    // Torna o mock "thenable" para o Promise.all
    then: vi.fn().mockImplementation((onFulfilled) => {
      return Promise.resolve({ data: [] }).then(onFulfilled)
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    ;(createAdminClient as any).mockReturnValue(mockSupabase)
  })

  it('should return empty array for short queries', async () => {
    const results = await globalSearch('a')
    expect(results).toEqual([])
    expect(createAdminClient).not.toHaveBeenCalled()
  })

  it('should include drafts only when the server session is staff', async () => {
    ;(isStaffSession as any).mockResolvedValue(true)
    await globalSearch('teste')
    
    // Verifica se NÃO chamou .eq("status", "Publicado") pois é admin
    expect(mockSupabase.eq).not.toHaveBeenCalledWith('status', 'Publicado')
  })

  it('should call supabase with public filters for non-admin users', async () => {
    ;(isStaffSession as any).mockResolvedValue(false)
    await globalSearch('teste')
    
    // Verifica se chamou .eq("status", "Publicado") para projetos e blog
    expect(mockSupabase.eq).toHaveBeenCalledWith('status', 'Publicado')
  })

  it('should keep harmless special characters in query', async () => {
    ;(isStaffSession as any).mockResolvedValue(false)
    await globalSearch('teste@#$')
    expect(mockSupabase.or).toHaveBeenCalledWith(expect.stringContaining('%teste@#$%'))
  })

  it('should strip PostgREST filter syntax from the query', async () => {
    ;(isStaffSession as any).mockResolvedValue(false)
    await globalSearch('x%,status.eq.Rascunho)')
    const filters = mockSupabase.or.mock.calls.map((c: any[]) => c[0]).join(' ')
    expect(filters).not.toContain('status.eq.Rascunho)')
    expect(filters).not.toMatch(/%x%,status/)
  })

  it('should ignore a client-supplied admin flag', async () => {
    ;(isStaffSession as any).mockResolvedValue(false)
    await (globalSearch as any)('teste', true)
    expect(mockSupabase.eq).toHaveBeenCalledWith('status', 'Publicado')
  })
})
