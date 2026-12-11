"use server"

import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { validateImageFile, buildStoragePath } from "@/lib/server/uploads"
import { extractStorageUrls, removeUnreferencedFiles } from "@/lib/server/storage"
import { ensureAdmin } from "@/lib/utils/auth-guard"
import { siteSettingsSchema } from "@/lib/validations"

export interface SiteSettings {
  footer_description: string
  location_text: string
  location_url: string
  instagram_url: string | null
  youtube_url: string | null
  contact_email: string
  whatsapp_number: string | null
  privacy_policy_url: string
  terms_url: string
  accessibility_url: string
  seo_title?: string
  seo_description?: string
  og_image_url?: string
  privacy_seo_description?: string
  terms_seo_description?: string
  accessibility_seo_description?: string
  privacy_policy_content?: string
  terms_of_use_content?: string
  accessibility_content?: string
  hero_image_url?: string | null
  about_images?: string[] | null
  stats_years?: string | null
  stats_projects?: string | null
  stats_cities?: string | null
  updated_at?: string
}

export async function getSiteSettings(): Promise<SiteSettings> {
  const supabase = createAdminClient()

  const { data, error } = await supabase
    .from("site_settings")
    .select("*")
    .single()

  if (error || !data) {
    // Retorno padrão caso a tabela ainda não exista ou esteja vazia
    return {
      footer_description: "Coletivo de educação, arte e justiça social nascido em Jataí — Goiás.",
      location_text: "Jataí — GO, Brasil · Cerrado",
      location_url: "https://maps.google.com/?q=Jataí+GO",
      instagram_url: "#",
      youtube_url: "#",
      contact_email: "contato@coletivoatravessamentos.com.br",
      whatsapp_number: null,
      privacy_policy_url: "/privacidade",
      terms_url: "/termos",
      accessibility_url: "/acessibilidade",
      seo_title: "Atravessamentos",
      seo_description: "Coletivo de educação, arte e justiça social.",
      og_image_url: "",
      privacy_seo_description: "",
      terms_seo_description: "",
      accessibility_seo_description: "",
      privacy_policy_content: "",
      terms_of_use_content: "",
      accessibility_content: "",
      hero_image_url: "/images/landing/hero.png",
      about_images: [
        "/images/landing/about-1.png",
        "/images/landing/about-2.png",
        "/images/landing/about-3.png",
        "/images/landing/about-4.png",
        "/images/landing/about-5.png",
      ],
      stats_years: "3",
      stats_projects: "10+",
      stats_cities: "6",
      updated_at: new Date().toISOString(),
    }
  }

  return data as SiteSettings
}

export async function updateSiteSettings(settings: Partial<SiteSettings>) {
  try {
    await ensureAdmin()

    const validatedData = siteSettingsSchema.partial().parse(settings)
    const supabase = createAdminClient()

    const { data: previous } = await supabase.from("site_settings").select("*").eq("id", 1).single()

    const { error } = await supabase
      .from("site_settings")
      .update({
        ...validatedData,
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1)

    if (error) {
      console.error("Erro ao atualizar configurações:", error)
      return { error: "Não foi possível salvar as configurações." }
    }

    // Imagens que deixaram de ser usadas nas configurações (hero, sobre, OG...) saem do storage.
    // removeUnreferencedFiles confere a linha já atualizada, então imagens mantidas não são tocadas.
    await removeUnreferencedFiles(supabase, extractStorageUrls(JSON.stringify(previous ?? {})))

    revalidatePath("/")
    revalidatePath("/admin")
    return { success: true }
  } catch (error: any) {
    if (error.name === "ZodError") {
      return { error: "Dados inválidos: " + error.issues.map((e: any) => e.message).join(", ") }
    }
    return { error: error.message || "Erro inesperado." }
  }
}

export async function uploadSiteImage(formData: FormData) {
  try {
    await ensureAdmin()
    const supabase = createAdminClient()
    let image
    try {
      image = await validateImageFile(formData.get("image"))
    } catch (validationError: any) {
      return { error: validationError.message as string }
    }

    const filePath = buildStoragePath("settings/", image.ext)

    const { error: uploadError } = await supabase.storage
      .from("site-assets")
      .upload(filePath, image.file, {
        contentType: image.contentType,
        upsert: false
      })

    if (uploadError) {
      console.error("Erro no Storage:", uploadError)
      return { error: `Erro no upload: ${uploadError.message}` }
    }

    const { data: { publicUrl } } = supabase.storage
      .from("site-assets")
      .getPublicUrl(filePath)

    return { url: publicUrl }
  } catch (error) {
    console.error("Erro na ação de upload:", error)
    return { error: "Erro interno no servidor ao processar o upload." }
  }
}
