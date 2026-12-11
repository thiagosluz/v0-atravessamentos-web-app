import { describe, it, expect, afterEach, vi } from 'vitest'
import { createUnsubscribeToken, verifyUnsubscribeToken } from '@/lib/server/signing'

describe('tokens de descadastro', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('valida o token do próprio e-mail, sem diferenciar maiúsculas', () => {
    vi.stubEnv('APP_SIGNING_SECRET', 'segredo-de-teste')
    const token = createUnsubscribeToken('Pessoa@Exemplo.com')
    expect(verifyUnsubscribeToken('pessoa@exemplo.com', token)).toBe(true)
  })

  it('recusa token de outro e-mail ou adulterado', () => {
    vi.stubEnv('APP_SIGNING_SECRET', 'segredo-de-teste')
    const token = createUnsubscribeToken('a@exemplo.com')
    expect(verifyUnsubscribeToken('b@exemplo.com', token)).toBe(false)
    expect(verifyUnsubscribeToken('a@exemplo.com', 'zz' + token.slice(2))).toBe(false)
    expect(verifyUnsubscribeToken('a@exemplo.com', '')).toBe(false)
  })

  it('falha sem segredo configurado (sem fallback conhecido)', () => {
    vi.stubEnv('APP_SIGNING_SECRET', '')
    vi.stubEnv('SUPABASE_JWT_SECRET', '')
    expect(() => createUnsubscribeToken('a@exemplo.com')).toThrow(/APP_SIGNING_SECRET/)
  })
})
