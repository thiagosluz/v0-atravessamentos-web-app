"use server"

import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { ensureAdmin } from "@/lib/utils/auth-guard"
import { projectSchema } from "@/lib/validations"
import { safeAction } from "@/lib/utils/safe-action"
import { type Project } from "@/lib/mock-data"
import { validateImageFile, buildStoragePath } from "@/lib/server/uploads"
import { extractStorageUrls, removeUnreferencedFiles, urlsRemovedBetween } from "@/lib/server/storage"

/** Envia a capa do projeto (se houver) e devolve a URL pública. */
async function uploadProjectCover(formData: FormData): Promise<string | null> {
  const file = formData.get("coverImage")
  if (!file || typeof file === "string" || (file as File).size === 0) return null

  const image = await validateImageFile(file)
  const supabase = createAdminClient()
  const path = buildStoragePath("projects/", image.ext)

  const { error } = await supabase.storage
    .from("site-assets")
    .upload(path, image.file, { contentType: image.contentType })

  if (error) {
    console.error("Erro no upload da capa do projeto:", error)
    throw new Error("Não foi possível enviar a imagem de capa. Tente novamente.")
  }

  return supabase.storage.from("site-assets").getPublicUrl(path).data.publicUrl
}

/** Lista paginada para o painel, incluindo rascunhos. Exige sessão da equipe. */
export async function getAdminProjects(page: number = 1, limit: number = 10): Promise<{ data: Project[]; count: number }> {
  await ensureAdmin()
  const supabase = createAdminClient()
  const from = (page - 1) * limit
  const to = from + limit - 1

  const { data, error, count } = await supabase
    .from("projects")
    .select("*", { count: "exact" })
    .order("updated_at", { ascending: false })
    .range(from, to)

  if (error) {
    console.error("Erro ao buscar projetos (admin):", error)
    return { data: [], count: 0 }
  }

  return {
    data: (data ?? []).map((p: any) => ({
      id: p.id,
      title: p.title,
      category: p.category,
      excerpt: p.excerpt,
      description: p.description,
      coverImage: p.cover_image,
      year: p.year,
      start_date: p.start_date,
      end_date: p.end_date,
      status: p.status,
      memberIds: p.member_ids,
      updatedAt: p.updated_at,
    })) as Project[],
    count: count || 0,
  }
}

export async function createProject(formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()

      const rawData = {
        title: formData.get("title") as string,
        category: formData.get("category") as string,
        excerpt: formData.get("excerpt") as string,
        description: formData.get("description") as string,
        year: formData.get("year") as string,
        start_date: formData.get("start_date") as string || null,
        end_date: formData.get("end_date") as string || null,
        status: formData.get("status") as any,
        member_ids: formData.get("member_ids") ? (formData.get("member_ids") as string).split(",").map(id => id.trim()).filter(Boolean) : [],
      }

      const validated = projectSchema.parse(rawData)
      const supabase = createAdminClient()
      const coverImageUrl = await uploadProjectCover(formData)

      const { data, error } = await supabase.from("projects").insert({
        ...validated,
        start_date: validated.start_date || null,
        end_date: validated.end_date || null,
        year: parseInt(validated.year),
        cover_image: coverImageUrl,
      }).select("id").single()

      if (error) {
        console.error("Erro ao criar projeto:", error)
        await removeUnreferencedFiles(supabase, [coverImageUrl])
        throw error
      }

      revalidatePath("/")
      revalidatePath("/projetos")
      revalidatePath("/admin")
      return { id: data.id, coverImage: coverImageUrl }
    },
    errorMap: { "23505": "Já existe um projeto com este título." },
  })
}

export async function updateProject(id: string, formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()

      const rawData = {
        title: formData.get("title") as string,
        category: formData.get("category") as string,
        excerpt: formData.get("excerpt") as string,
        description: formData.get("description") as string,
        year: formData.get("year") as string,
        start_date: formData.get("start_date") as string || null,
        end_date: formData.get("end_date") as string || null,
        status: formData.get("status") as any,
        member_ids: formData.get("member_ids") ? (formData.get("member_ids") as string).split(",").map(id => id.trim()).filter(Boolean) : [],
      }

      const validated = projectSchema.parse(rawData)
      const supabase = createAdminClient()

      const { data: current } = await supabase
        .from("projects")
        .select("cover_image, description")
        .eq("id", id)
        .single()

      const coverImageUrl = await uploadProjectCover(formData)

      const { error } = await supabase
        .from("projects")
        .update({
          ...validated,
          start_date: validated.start_date || null,
          end_date: validated.end_date || null,
          year: parseInt(validated.year),
          updated_at: new Date().toISOString(),
          ...(coverImageUrl ? { cover_image: coverImageUrl } : {}),
        })
        .eq("id", id)

      if (error) {
        console.error("Erro ao atualizar projeto:", error)
        await removeUnreferencedFiles(supabase, [coverImageUrl])
        throw error
      }

      // Capa substituída e imagens retiradas da descrição deixam de ocupar o storage
      await removeUnreferencedFiles(supabase, [
        coverImageUrl ? current?.cover_image : null,
        ...urlsRemovedBetween(current?.description, validated.description),
      ])

      revalidatePath("/")
      revalidatePath("/projetos")
      revalidatePath("/admin")
      revalidatePath(`/projetos/${id}`)
      return { coverImage: coverImageUrl }
    },
    errorMap: { "23505": "Já existe um projeto com este título." },
  })
}

async function deleteProjects(ids: string[]) {
  const supabase = createAdminClient()

  const { data: projects } = await supabase
    .from("projects")
    .select("cover_image, description")
    .in("id", ids)

  const { error } = await supabase.from("projects").delete().in("id", ids)
  if (error) throw error

  await removeUnreferencedFiles(
    supabase,
    (projects ?? []).flatMap((p) => [p.cover_image, ...extractStorageUrls(p.description)])
  )

  revalidatePath("/")
  revalidatePath("/projetos")
  revalidatePath("/admin")
  for (const id of ids) revalidatePath(`/projetos/${id}`)
}

export async function deleteProject(id: string) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      await deleteProjects([id])
      return {}
    },
  })
}

export async function deleteProjectsBulk(ids: string[]) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      if (!ids.length) throw new Error("Nenhum ID informado para exclusão.")
      await deleteProjects(ids)
      return { deletedCount: ids.length }
    },
  })
}
