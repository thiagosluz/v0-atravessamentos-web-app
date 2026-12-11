import crypto from "crypto"

/** Formatos de imagem aceitos e a extensão gravada no storage. SVG fica de fora (pode conter scripts). */
const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
} as const

type AllowedImageType = keyof typeof ALLOWED_IMAGE_TYPES

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

export interface ValidatedImage {
  file: File
  contentType: AllowedImageType
  ext: string
}

function isFile(value: unknown): value is File {
  return typeof value === "object" && value !== null && "arrayBuffer" in value && "size" in value && "type" in value
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((b, i) => bytes[offset + i] === b)
}

function ascii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.slice(start, end))
}

/** Confere a assinatura binária ("magic bytes") para não confiar só no MIME enviado pelo navegador. */
function matchesSignature(type: AllowedImageType, bytes: Uint8Array): boolean {
  switch (type) {
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff])
    case "image/png":
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    case "image/gif":
      return ascii(bytes, 0, 4) === "GIF8"
    case "image/webp":
      return ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP"
    case "image/avif":
      return ascii(bytes, 4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(bytes, 8, 12))
  }
}

/**
 * Valida um arquivo de imagem recebido por FormData no servidor.
 * Lança Error com mensagem amigável quando o arquivo é inválido.
 */
export async function validateImageFile(value: unknown, maxBytes = MAX_IMAGE_BYTES): Promise<ValidatedImage> {
  if (!isFile(value) || value.size === 0) {
    throw new Error("Nenhuma imagem válida foi enviada.")
  }

  const label = value.name ? `"${value.name}"` : "O arquivo"

  if (!(value.type in ALLOWED_IMAGE_TYPES)) {
    throw new Error(`${label} não é um formato permitido (use JPG, PNG, WebP, AVIF ou GIF).`)
  }

  if (value.size > maxBytes) {
    throw new Error(`${label} excede o limite de ${Math.round(maxBytes / 1024 / 1024)} MB.`)
  }

  const contentType = value.type as AllowedImageType
  const header = new Uint8Array(await value.slice(0, 16).arrayBuffer())
  if (!matchesSignature(contentType, header)) {
    throw new Error(`${label} não parece ser uma imagem ${ALLOWED_IMAGE_TYPES[contentType].toUpperCase()} válida.`)
  }

  return { file: value, contentType, ext: ALLOWED_IMAGE_TYPES[contentType] }
}

/** Gera um caminho de storage imprevisível, sem usar o nome original do arquivo. */
export function buildStoragePath(prefix: string, ext: string): string {
  return `${prefix}${crypto.randomUUID()}.${ext}`
}
