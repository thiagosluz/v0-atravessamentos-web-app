"use server"

import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { validateImageFile, buildStoragePath } from "@/lib/server/uploads"
import { ensureAdmin } from "@/lib/utils/auth-guard"
import { safeAction } from "@/lib/utils/safe-action"

// Helper para fazer upload da imagem
async function uploadAvatar(file: File | null): Promise<string | null> {
  if (!file || file.size === 0) return null

  const image = await validateImageFile(file)
  const supabase = createAdminClient()
  const fileName = buildStoragePath("", image.ext)

  const { error } = await supabase.storage
    .from("avatars")
    .upload(fileName, image.file, { contentType: image.contentType, upsert: false })

  if (error) {
    console.error("Erro no upload do avatar:", error)
    throw new Error("Não foi possível enviar a foto. Tente novamente.")
  }

  // Gera a URL pública
  const { data: publicUrlData } = supabase.storage
    .from("avatars")
    .getPublicUrl(fileName)

  return publicUrlData.publicUrl
}

function parseMemberData(formData: FormData) {
  const name = formData.get("name") as string
  const role = formData.get("role") as string
  const bio = formData.get("bio") as string
  const tagsStr = formData.get("tags") as string
  const tags = tagsStr ? tagsStr.split(",").map(t => t.trim()).filter(Boolean) : []
  
  const instagram = formData.get("instagram") as string || null
  const linkedin = formData.get("linkedin") as string || null
  const lattes_url = formData.get("lattes_url") as string || null
  const email = formData.get("email") as string || null
  const phone = formData.get("phone") as string || null

  return { name, role, bio, tags, instagram, linkedin, lattes_url, email, phone }
}

export async function createMember(formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      const supabase = createAdminClient()

      const data = parseMemberData(formData)
      if (!data.name || !data.role) {
        throw new Error("Nome e papel são obrigatórios.")
      }

      const avatarFile = formData.get("avatar") as File | null
      const avatarUrl = await uploadAvatar(avatarFile)

      const { error } = await supabase.from("members").insert({
        ...data,
        avatar: avatarUrl,
      })

      if (error) {
        console.error("Erro ao criar membro:", error)
        throw error
      }

      revalidatePath("/")
      revalidatePath("/admin")
      return {}
    },
  })
}

export async function updateMember(id: string, formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      const supabase = createAdminClient()

      const data = parseMemberData(formData)
      if (!data.name || !data.role) {
        throw new Error("Nome e papel são obrigatórios.")
      }

      const updates: any = { ...data }

      const avatarFile = formData.get("avatar") as File | null
      if (avatarFile && avatarFile.size > 0) {
        const avatarUrl = await uploadAvatar(avatarFile)
        if (avatarUrl) updates.avatar = avatarUrl
      }

      const { error } = await supabase.from("members").update(updates).eq("id", id)

      if (error) {
        console.error("Erro ao atualizar membro:", error)
        throw error
      }

      revalidatePath("/")
      revalidatePath("/admin")
      revalidatePath(`/membros/${id}`)
      return {}
    },
  })
}

export async function deleteMember(id: string) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      const supabase = createAdminClient()

      // Buscar o membro para obter a URL do avatar
      const { data: member } = await supabase.from("members").select("avatar").eq("id", id).single()

      // Se o membro tiver um avatar que vem do nosso storage, precisamos excluí-lo
      if (member?.avatar && member.avatar.includes("supabase.co") && member.avatar.includes("/avatars/")) {
        const avatarUrl = member.avatar
        const fileName = avatarUrl.split("/").pop()
        if (fileName) {
          await supabase.storage.from("avatars").remove([fileName])
        }
      }

      const { error } = await supabase.from("members").delete().eq("id", id)

      if (error) throw error

      revalidatePath("/")
      revalidatePath("/admin")
      return {}
    },
  })
}

export async function deleteMembersBulk(ids: string[]) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      if (!ids.length) throw new Error("Nenhum ID informado para exclusão.")

      const supabase = createAdminClient()

      // Buscar avatares dos membros para cleanup no storage
      const { data: members } = await supabase
        .from("members")
        .select("avatar")
        .in("id", ids)

      if (members?.length) {
        const fileNames = members
          .filter(m => m.avatar?.includes("supabase.co") && m.avatar?.includes("/avatars/"))
          .map(m => m.avatar.split("/").pop())
          .filter(Boolean) as string[]

        if (fileNames.length) {
          await supabase.storage.from("avatars").remove(fileNames)
        }
      }

      const { error } = await supabase.from("members").delete().in("id", ids)

      if (error) throw error

      revalidatePath("/")
      revalidatePath("/admin")
      return { deletedCount: ids.length }
    },
  })
}
