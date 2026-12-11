import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * Limpeza de arquivos do Supabase Storage que deixaram de ser usados.
 *
 * Regras de segurança:
 *  - só remove arquivos do nosso projeto Supabase e dos buckets gerenciados pelo app;
 *  - antes de remover, confere se a URL ainda é usada em qualquer tabela de conteúdo
 *    (uma mesma imagem pode servir de capa de exposição e de item do acervo, por exemplo);
 *  - deve ser chamada DEPOIS da alteração no banco, e nunca lança erro: falha na limpeza
 *    não pode desfazer uma exclusão ou edição que já deu certo.
 */

const PUBLIC_PREFIX = "/storage/v1/object/public/"
const MANAGED_BUCKETS = new Set(["avatars", "blog-media", "site-assets"])

export interface StorageObjectRef {
  bucket: string
  path: string
}

function projectHost(): string | null {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").host
  } catch {
    return null
  }
}

/** Converte a URL pública de um arquivo em { bucket, path }, ou null se não for um arquivo gerenciado pelo app. */
export function parseStorageUrl(url: string | null | undefined): StorageObjectRef | null {
  if (!url || typeof url !== "string") return null

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  const host = projectHost()
  if (!host || parsed.host !== host) return null
  if (!parsed.pathname.startsWith(PUBLIC_PREFIX)) return null

  let rest: string
  try {
    rest = decodeURIComponent(parsed.pathname.slice(PUBLIC_PREFIX.length))
  } catch {
    return null
  }

  const slash = rest.indexOf("/")
  if (slash <= 0) return null

  const bucket = rest.slice(0, slash)
  const path = rest.slice(slash + 1)
  if (!MANAGED_BUCKETS.has(bucket) || !path || path.split("/").some((part) => part === ".." || part === "")) {
    return null
  }

  return { bucket, path }
}

/** Encontra URLs de arquivos do storage dentro de um HTML (rich text) ou texto qualquer. */
export function extractStorageUrls(text: string | null | undefined): string[] {
  if (!text) return []
  const matches = text.match(/https?:\/\/[^\s"'<>()]+\/storage\/v1\/object\/public\/[^\s"'<>()]+/g) || []
  return [...new Set(matches.map((m) => m.replace(/&amp;/g, "&")))]
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** true se a URL ainda aparece em algum conteúdo. Em caso de erro na consulta, assume que está em uso. */
async function isStillReferenced(supabase: SupabaseClient, url: string, ref: StorageObjectRef): Promise<boolean> {
  const pathPattern = `%${escapeLike(`${ref.bucket}/${ref.path}`)}%`

  const checks = [
    supabase.from("blog_posts").select("id", { count: "exact", head: true }).eq("cover_image", url),
    supabase.from("blog_posts").select("id", { count: "exact", head: true }).ilike("content", pathPattern),
    supabase.from("projects").select("id", { count: "exact", head: true }).eq("cover_image", url),
    supabase.from("projects").select("id", { count: "exact", head: true }).ilike("description", pathPattern),
    supabase.from("members").select("id", { count: "exact", head: true }).eq("avatar", url),
    supabase.from("gallery_assets").select("id", { count: "exact", head: true }).eq("image_url", url),
    supabase.from("exhibitions").select("id", { count: "exact", head: true }).eq("cover_image", url),
  ]

  try {
    const [results, settings] = await Promise.all([
      Promise.all(checks),
      supabase.from("site_settings").select("*"),
    ])

    if (results.some((r) => r.error) || settings.error) return true
    if (results.some((r) => (r.count ?? 0) > 0)) return true
    return JSON.stringify(settings.data ?? []).includes(`${ref.bucket}/${ref.path}`)
  } catch {
    return true
  }
}

/**
 * Remove do storage os arquivos destas URLs que não são mais usados em nenhum conteúdo.
 * Retorna quantos arquivos foram removidos. Nunca lança erro.
 */
export async function removeUnreferencedFiles(
  supabase: SupabaseClient,
  urls: Array<string | null | undefined>
): Promise<number> {
  try {
    const unique = [...new Set(urls.filter((u): u is string => !!u))]
    const byBucket = new Map<string, string[]>()

    for (const url of unique) {
      const ref = parseStorageUrl(url)
      if (!ref) continue
      if (await isStillReferenced(supabase, url, ref)) continue
      byBucket.set(ref.bucket, [...(byBucket.get(ref.bucket) ?? []), ref.path])
    }

    let removed = 0
    for (const [bucket, paths] of byBucket) {
      const { error } = await supabase.storage.from(bucket).remove(paths)
      if (error) {
        console.error(`[storage] Falha ao remover arquivos de ${bucket}:`, error)
      } else {
        removed += paths.length
      }
    }
    return removed
  } catch (error) {
    console.error("[storage] Erro inesperado na limpeza de arquivos:", error)
    return 0
  }
}

/** URLs que estavam em `before` e não estão mais em `after` (ex.: imagens retiradas de um texto). */
export function urlsRemovedBetween(before: string | null | undefined, after: string | null | undefined): string[] {
  const kept = new Set(extractStorageUrls(after))
  return extractStorageUrls(before).filter((url) => !kept.has(url))
}
