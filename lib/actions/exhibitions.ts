"use server"

import { z } from "zod"
import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { ensureAdmin } from "@/lib/utils/auth-guard"
import { exhibitionSchema } from "@/lib/validations"
import { removeUnreferencedFiles } from "@/lib/server/storage"

import { type ExhibitionFormData, type ActionResponse, type Exhibition } from "@/types/admin"

const DUPLICATE_SLUG = "Já existe uma exposição com este endereço (slug). Escolha outro."

/** Normaliza o resultado validado: capa vazia vira null. Campos ausentes continuam ausentes. */
function normalize<T extends { cover_image?: string | null }>(data: T): T {
  if ("cover_image" in data && !data.cover_image) {
    return { ...data, cover_image: null }
  }
  return data
}

function toErrorMessage(error: any): string {
  if (error instanceof z.ZodError) {
    return "Dados inválidos: " + error.issues.map((issue) => issue.message).join(", ")
  }
  if (error?.code === "23505") return DUPLICATE_SLUG
  return error?.message || "Ocorreu um erro inesperado."
}

function revalidateExhibitions(...slugs: Array<string | null | undefined>) {
  revalidatePath("/admin")
  revalidatePath("/exposicoes")
  for (const slug of new Set(slugs.filter(Boolean))) {
    revalidatePath(`/exposicoes/${slug}`)
    revalidatePath(`/exposicoes/${slug}/apresentacao`)
  }
}

export async function createExhibition(payload: ExhibitionFormData): Promise<ActionResponse<Exhibition>> {
  try {
    await ensureAdmin()
    const validated = normalize(exhibitionSchema.parse(payload))
    const supabase = createAdminClient()

    const { data, error } = await supabase
      .from("exhibitions")
      .insert([validated])
      .select()
      .single()

    if (error) throw error
    revalidateExhibitions(validated.slug)
    return { success: true, data }
  } catch (error: any) {
    return { success: false, error: toErrorMessage(error) }
  }
}

/** Aceita atualização parcial (ex.: só o status), validando apenas os campos enviados. */
export async function updateExhibition(id: string, payload: Partial<ExhibitionFormData>): Promise<ActionResponse> {
  try {
    await ensureAdmin()
    const validated = normalize(exhibitionSchema.partial().parse(payload))
    if (Object.keys(validated).length === 0) throw new Error("Nada para atualizar.")

    const supabase = createAdminClient()

    const { data: current, error: currentError } = await supabase
      .from("exhibitions")
      .select("slug, cover_image")
      .eq("id", id)
      .single()

    if (currentError || !current) throw new Error("Exposição não encontrada.")

    const { error } = await supabase
      .from("exhibitions")
      .update({ ...validated, updated_at: new Date().toISOString() })
      .eq("id", id)

    if (error) throw error

    if ("cover_image" in validated && validated.cover_image !== current.cover_image) {
      await removeUnreferencedFiles(supabase, [current.cover_image])
    }

    revalidateExhibitions(current.slug, validated.slug)
    return { success: true }
  } catch (error: any) {
    return { success: false, error: toErrorMessage(error) }
  }
}

export async function deleteExhibition(id: string): Promise<ActionResponse> {
  try {
    await ensureAdmin()
    const supabase = createAdminClient()

    const { data: current } = await supabase
      .from("exhibitions")
      .select("slug, cover_image")
      .eq("id", id)
      .single()

    const { error } = await supabase.from("exhibitions").delete().eq("id", id)
    if (error) throw error

    // A capa pode ser uma obra do acervo; nesse caso continua em uso e não é removida
    await removeUnreferencedFiles(supabase, [current?.cover_image])

    revalidateExhibitions(current?.slug)
    return { success: true }
  } catch (error: any) {
    return { success: false, error: toErrorMessage(error) }
  }
}

export async function getExhibitions() {
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("exhibitions")
    .select("*")
    .order("created_at", { ascending: false })

  if (error) {
    console.error("Erro ao buscar exposições:", error)
    return []
  }
  return data
}

export async function getExhibitionBySlug(slug: string) {
  const supabase = createAdminClient()
  const { data: exhibition, error } = await supabase
    .from("exhibitions")
    .select("*")
    .eq("slug", slug)
    .single()

  if (error || !exhibition) return null

  // Buscar os ativos reais baseados no array de IDs
  if (exhibition.asset_ids && exhibition.asset_ids.length > 0) {
    const { data: assets, error: assetError } = await supabase
      .from("gallery_assets")
      .select("*, project:projects(title)")
      .in("id", exhibition.asset_ids)

    if (!assetError) {
      // Manter a ordem definida no array asset_ids
      const orderedAssets = exhibition.asset_ids
        .map((id: string) => assets.find(a => a.id === id))
        .filter(Boolean)
      
      exhibition.assets = orderedAssets
    } else {
      exhibition.assets = []
    }
  } else {
    exhibition.assets = []
  }

  return exhibition
}
