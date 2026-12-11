import { describe, it, expect } from 'vitest'
import { validateImageFile } from '@/lib/server/uploads'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]

function makeFile(bytes: number[], name: string, type: string, extraSize = 0) {
  return new File([new Uint8Array(bytes), new Uint8Array(extraSize)], name, { type })
}

describe('validateImageFile', () => {
  it('aceita PNG válido e define a extensão pelo MIME', async () => {
    const result = await validateImageFile(makeFile(PNG, 'foto.qualquer', 'image/png'))
    expect(result.ext).toBe('png')
    expect(result.contentType).toBe('image/png')
  })

  it('recusa SVG e HTML', async () => {
    await expect(validateImageFile(makeFile([0x3c, 0x73, 0x76, 0x67], 'x.svg', 'image/svg+xml'))).rejects.toThrow(/formato/)
    await expect(validateImageFile(makeFile([0x3c, 0x68], 'x.html', 'text/html'))).rejects.toThrow(/formato/)
  })

  it('recusa arquivo cujo conteúdo não bate com o MIME declarado', async () => {
    await expect(validateImageFile(makeFile(PNG, 'falso.jpg', 'image/jpeg'))).rejects.toThrow(/não parece/)
  })

  it('recusa arquivo acima do limite', async () => {
    await expect(validateImageFile(makeFile(JPEG, 'grande.jpg', 'image/jpeg', 2048), 1024)).rejects.toThrow(/limite/)
  })

  it('recusa entrada vazia ou que não é arquivo', async () => {
    await expect(validateImageFile(null)).rejects.toThrow()
    await expect(validateImageFile('texto')).rejects.toThrow()
  })
})
