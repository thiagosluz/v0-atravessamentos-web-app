"use server"

import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { after } from "next/server"
import { ensureAdmin } from "@/lib/utils/auth-guard"
import { blogPostSchema } from "@/lib/validations"
import { safeAction } from "@/lib/utils/safe-action"
import { slugify } from "@/lib/utils/slug"
import { validateImageFile, buildStoragePath } from "@/lib/server/uploads"
import { broadcastPostOnce } from "@/lib/server/send-broadcast"
import { extractStorageUrls, removeUnreferencedFiles, urlsRemovedBetween } from "@/lib/server/storage"

async function uploadImage(supabase: any, file: File, bucket: string) {
  if (!file || file.size === 0) return null

  const image = await validateImageFile(file)
  const filePath = buildStoragePath("", image.ext)

  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(filePath, image.file, { contentType: image.contentType })

  if (error) {
    console.error(`Erro no upload (${bucket}):`, error)
    throw new Error("Não foi possível enviar a imagem. Tente novamente.")
  }

  const { data: { publicUrl } } = supabase.storage
    .from(bucket)
    .getPublicUrl(data.path)

  return publicUrl
}

function parseBlogForm(formData: FormData) {
  return blogPostSchema.parse({
    title: formData.get("title") as string,
    category: formData.get("category") as string,
    excerpt: formData.get("excerpt") as string,
    content: formData.get("content") as string,
    author: formData.get("author") as string,
    read_time: formData.get("readTime") as string,
    status: formData.get("status") as any,
    tags: formData.get("tags") ? (formData.get("tags") as string).split(",").map(t => t.trim()).filter(Boolean) : [],
  })
}

function revalidateBlog(...slugs: Array<string | null | undefined>) {
  revalidatePath("/")
  revalidatePath("/diario")
  revalidatePath("/admin")
  for (const slug of new Set(slugs.filter(Boolean))) {
    revalidatePath(`/diario/${slug}`)
  }
}

/** Agenda o envio da newsletter para depois da resposta, sem risco de envio duplicado. */
function scheduleNewsletter(postId: string, props: Parameters<typeof broadcastPostOnce>[1]) {
  after(() => broadcastPostOnce(postId, props))
}

export async function uploadBlogImage(formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      const supabase = createAdminClient()
      const file = formData.get("image") as File

      if (!file) throw new Error("Nenhuma imagem enviada.")

      const url = await uploadImage(supabase, file, "blog-media")

      if (!url) throw new Error("Erro ao fazer upload da imagem.")

      return { url }
    },
  })
}

export async function createBlogPost(formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()

      const validated = parseBlogForm(formData)
      const supabase = createAdminClient()

      const coverFile = formData.get("coverImage") as File | null
      let coverImageUrl: string | null = null

      if (coverFile && coverFile.size > 0) {
        coverImageUrl = await uploadImage(supabase, coverFile, "blog-media")
      }

      const slug = slugify(validated.title)

      const { data, error } = await supabase.from("blog_posts").insert({
        ...validated,
        read_time: validated.read_time,
        slug,
        cover_image: coverImageUrl,
        published_at: new Date().toISOString(),
      }).select("id").single()

      if (error) {
        console.error("Erro ao criar post:", error)
        // A capa já foi enviada, mas o post não existe: não deixar o arquivo órfão
        await removeUnreferencedFiles(supabase, [coverImageUrl])
        throw error
      }

      revalidateBlog(slug)

      if (validated.status === "Publicado") {
        scheduleNewsletter(data.id, {
          title: validated.title,
          excerpt: validated.excerpt,
          category: validated.category,
          slug,
          imageUrl: coverImageUrl || undefined,
        })
      }

      return { id: data.id }
    },
    errorMap: { "23505": "Já existe um post com este título. Por favor, use um título diferente." },
  })
}

export async function updateBlogPost(id: string, formData: FormData) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      if (id.startsWith("temp-")) throw new Error("ID inválido.")

      const validated = parseBlogForm(formData)
      const supabase = createAdminClient()

      const { data: current, error: currentError } = await supabase
        .from("blog_posts")
        .select("status, slug, cover_image, content")
        .eq("id", id)
        .single()

      if (currentError || !current) throw new Error("Post não encontrado.")

      const wasPublished = current.status === "Publicado"
      const isPublished = validated.status === "Publicado"

      // Depois de publicado, o endereço do post não muda mais (links compartilhados e SEO).
      // Enquanto é rascunho, o slug acompanha o título.
      const slug = wasPublished ? current.slug : slugify(validated.title)

      const coverFile = formData.get("coverImage") as File | null
      let coverImageUrl: string | null = null

      if (coverFile && coverFile.size > 0) {
        coverImageUrl = await uploadImage(supabase, coverFile, "blog-media")
      }

      const { data: updatedPost, error } = await supabase
        .from("blog_posts")
        .update({
          ...validated,
          read_time: validated.read_time,
          slug,
          // A data de publicação só é definida quando o post passa a ser publicado
          ...(isPublished && !wasPublished ? { published_at: new Date().toISOString() } : {}),
          ...(coverImageUrl ? { cover_image: coverImageUrl } : {}),
        })
        .eq("id", id)
        .select("cover_image")
        .single()

      if (error) {
        console.error("Erro ao atualizar post:", error)
        await removeUnreferencedFiles(supabase, [coverImageUrl])
        throw error
      }

      // Capa substituída e imagens retiradas do texto deixam de ocupar o storage
      await removeUnreferencedFiles(supabase, [
        coverImageUrl ? current.cover_image : null,
        ...urlsRemovedBetween(current.content, validated.content),
      ])

      revalidateBlog(current.slug, slug)

      // Newsletter só quando o post passa a ser publicado (editar um post antigo não dispara e-mails)
      if (isPublished && !wasPublished) {
        scheduleNewsletter(id, {
          title: validated.title,
          excerpt: validated.excerpt,
          category: validated.category,
          slug,
          imageUrl: updatedPost.cover_image || undefined,
        })
      }

      return {}
    },
    errorMap: { "23505": "Já existe um post com este título." },
  })
}

async function deletePosts(ids: string[]) {
  const supabase = createAdminClient()

  const { data: posts } = await supabase
    .from("blog_posts")
    .select("slug, cover_image, content")
    .in("id", ids)

  const { error } = await supabase.from("blog_posts").delete().in("id", ids)
  if (error) throw error

  await removeUnreferencedFiles(
    supabase,
    (posts ?? []).flatMap((p) => [p.cover_image, ...extractStorageUrls(p.content)])
  )

  revalidateBlog(...(posts ?? []).map((p) => p.slug))
}

export async function deleteBlogPost(id: string) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      await deletePosts([id])
      return {}
    },
  })
}

export async function deleteBlogPostsBulk(ids: string[]) {
  return safeAction({
    action: async () => {
      await ensureAdmin()
      if (!ids.length) throw new Error("Nenhum ID informado para exclusão.")
      await deletePosts(ids)
      return { deletedCount: ids.length }
    },
  })
}
