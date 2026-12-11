import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  parseStorageUrl,
  extractStorageUrls,
  urlsRemovedBetween,
  removeUnreferencedFiles,
} from '@/lib/server/storage'

const BASE = 'https://proj.supabase.co/storage/v1/object/public'

describe('parseStorageUrl', () => {
  beforeEach(() => vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.supabase.co'))
  afterEach(() => vi.unstubAllEnvs())

  it('reconhece arquivos dos buckets do app', () => {
    expect(parseStorageUrl(`${BASE}/site-assets/gallery/abc.jpg`)).toEqual({ bucket: 'site-assets', path: 'gallery/abc.jpg' })
    expect(parseStorageUrl(`${BASE}/avatars/x.png`)).toEqual({ bucket: 'avatars', path: 'x.png' })
  })

  it('ignora outros hosts, buckets não gerenciados e caminhos suspeitos', () => {
    expect(parseStorageUrl('https://outro.supabase.co/storage/v1/object/public/avatars/x.png')).toBeNull()
    expect(parseStorageUrl(`${BASE}/privado/x.png`)).toBeNull()
    expect(parseStorageUrl(`${BASE}/avatars/a%2F..%2Fsegredo.png`)).toBeNull()
    expect(parseStorageUrl('/placeholder.svg')).toBeNull()
    expect(parseStorageUrl(null)).toBeNull()
  })
})

describe('extração de URLs em rich text', () => {
  it('encontra imagens do storage no HTML', () => {
    const html = `<p>oi</p><img src="${BASE}/blog-media/a.jpg"><img src="https://youtube.com/x.jpg"><img src='${BASE}/blog-media/b.png'>`
    expect(extractStorageUrls(html)).toEqual([`${BASE}/blog-media/a.jpg`, `${BASE}/blog-media/b.png`])
  })

  it('lista só as imagens retiradas do texto', () => {
    const before = `<img src="${BASE}/blog-media/a.jpg"><img src="${BASE}/blog-media/b.jpg">`
    const after = `<img src="${BASE}/blog-media/b.jpg">`
    expect(urlsRemovedBetween(before, after)).toEqual([`${BASE}/blog-media/a.jpg`])
  })
})

describe('removeUnreferencedFiles', () => {
  let referenced: Set<string>
  let supabase: any

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.supabase.co')
    referenced = new Set()
    const remove = vi.fn().mockResolvedValue({ error: null })
    supabase = {
      storage: { from: vi.fn(() => ({ remove })), _remove: remove },
      from: vi.fn((table: string) => ({
        select: vi.fn(() => {
          if (table === 'site_settings') return Promise.resolve({ data: [], error: null })
          return {
            eq: vi.fn((_col: string, value: string) =>
              Promise.resolve({ count: referenced.has(value) ? 1 : 0, error: null })),
            ilike: vi.fn(() => Promise.resolve({ count: 0, error: null })),
          }
        }),
      })),
    }
  })
  afterEach(() => vi.unstubAllEnvs())

  it('remove arquivos sem uso, agrupados por bucket', async () => {
    const removed = await removeUnreferencedFiles(supabase, [
      `${BASE}/blog-media/a.jpg`,
      `${BASE}/blog-media/a.jpg`,
      `${BASE}/avatars/p.png`,
      null,
      'https://externo.com/x.jpg',
    ])
    expect(removed).toBe(2)
    expect(supabase.storage.from).toHaveBeenCalledWith('blog-media')
    expect(supabase.storage.from).toHaveBeenCalledWith('avatars')
    expect(supabase.storage._remove).toHaveBeenCalledWith(['a.jpg'])
    expect(supabase.storage._remove).toHaveBeenCalledWith(['p.png'])
  })

  it('mantém arquivos ainda usados em outro conteúdo', async () => {
    referenced.add(`${BASE}/site-assets/gallery/obra.jpg`)
    const removed = await removeUnreferencedFiles(supabase, [`${BASE}/site-assets/gallery/obra.jpg`])
    expect(removed).toBe(0)
    expect(supabase.storage._remove).not.toHaveBeenCalled()
  })

  it('mantém arquivos usados nas configurações do site', async () => {
    supabase.from = vi.fn((table: string) => ({
      select: vi.fn(() => table === 'site_settings'
        ? Promise.resolve({ data: [{ hero_image_url: `${BASE}/site-assets/settings/hero.jpg` }], error: null })
        : { eq: vi.fn().mockResolvedValue({ count: 0, error: null }), ilike: vi.fn().mockResolvedValue({ count: 0, error: null }) }),
    }))
    const removed = await removeUnreferencedFiles(supabase, [`${BASE}/site-assets/settings/hero.jpg`])
    expect(removed).toBe(0)
  })

  it('na dúvida (erro na consulta), não remove', async () => {
    supabase.from = vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn().mockResolvedValue({ count: null, error: { message: 'timeout' } }),
        ilike: vi.fn().mockResolvedValue({ count: 0, error: null }),
      })),
    }))
    const removed = await removeUnreferencedFiles(supabase, [`${BASE}/avatars/p.png`])
    expect(removed).toBe(0)
    expect(supabase.storage._remove).not.toHaveBeenCalled()
  })
})
