"use server"

import { Resend } from "resend"
import { z } from "zod"
import { ratelimit } from "@/lib/redis"
import { headers } from "next/headers"
import { createAdminClient } from "@/lib/supabase/admin"
import { ensureAdmin } from "@/lib/utils/auth-guard"
import { verifyUnsubscribeToken } from "@/lib/server/signing"
import { type ActionResponse, type NewsletterSubscriber, type NewsletterBroadcast } from "@/types/admin"

const resend = new Resend(process.env.RESEND_API_KEY || "re_placeholder")
const audienceId = process.env.RESEND_AUDIENCE_ID

const newsletterSchema = z.object({
  email: z.string().email("E-mail inválido"),
})

export async function subscribeToNewsletter(formData: FormData): Promise<ActionResponse> {
  try {
    const ip = (await headers()).get("x-forwarded-for") || "127.0.0.1"
    const { success: limitSuccess } = await ratelimit.limit(`newsletter_${ip}`)

    if (!limitSuccess) {
      return { 
        success: false,
        error: "Muitas tentativas. Por favor, aguarde alguns instantes." 
      }
    }

    const honeypot = formData.get("website")
    if (honeypot) {
      return { success: true }
    }

    const email = formData.get("email") as string
    const validated = newsletterSchema.parse({ email })

    if (!audienceId) {
      console.error("RESEND_AUDIENCE_ID não configurado")
      return { success: false, error: "Configuração do servidor incompleta." }
    }

    const { error } = await resend.contacts.create({
      email: validated.email,
      audienceId: audienceId,
    })

    if (error) {
      const resendError = error as any
      if (resendError.name === "contact_already_exists" || resendError.error_code === "contact_already_exists") {
        return { success: true, alreadySubscribed: true }
      }
      return { success: false, error: resendError.message || "Não foi possível assinar no momento." }
    }

    return { success: true }
  } catch (err: any) {
    console.error("Erro fatal na Server Action de Newsletter:", err)
    return { success: false, error: err?.message || "Ocorreu um erro inesperado no servidor." }
  }
}

async function removeContact(email: string): Promise<ActionResponse> {
  if (!audienceId) {
    return { success: false, error: "Configuração de audiência ausente." }
  }

  const { error } = await resend.contacts.remove({
    email: email,
    audienceId: audienceId,
  })

  if (error) {
    console.error("Erro ao remover contato do Resend:", error)
    return { success: false, error: "Não foi possível processar o descadastramento." }
  }

  return { success: true }
}

/** Descadastro público: exige o token assinado enviado no link do e-mail. */
export async function unsubscribeFromNewsletter(email: string, token: string): Promise<ActionResponse> {
  try {
    if (!email || !email.includes("@") || !token) {
      return { success: false, error: "Link de descadastro inválido." }
    }

    if (!verifyUnsubscribeToken(email, token)) {
      return { success: false, error: "Link de descadastro inválido ou expirado." }
    }

    return await removeContact(email)
  } catch (error: any) {
    console.error("Erro fatal no unsubscribe:", error)
    return { success: false, error: "Ocorreu um erro inesperado." }
  }
}

/** Remoção feita pela equipe no painel. */
export async function removeNewsletterSubscriber(email: string): Promise<ActionResponse> {
  try {
    await ensureAdmin()
    if (!email || !email.includes("@")) {
      return { success: false, error: "E-mail inválido." }
    }
    return await removeContact(email)
  } catch (error: any) {
    console.error("Erro ao remover assinante:", error)
    return { success: false, error: error.message || "Ocorreu um erro inesperado." }
  }
}

export async function getNewsletterSubscribers(): Promise<ActionResponse<NewsletterSubscriber[]>> {
  if (!audienceId) {
    return { success: false, error: "Configuração de audiência ausente." }
  }

  try {
    await ensureAdmin()
    const { data, error } = await resend.contacts.list({
      audienceId: audienceId,
    })

    if (error) {
      console.error("Erro ao buscar inscritos:", error)
      return { success: false, error: "Não foi possível carregar a lista de inscritos." }
    }

    return { success: true, data: data?.data || [] }
  } catch (error: any) {
    console.error("Erro fatal ao buscar inscritos:", error)
    return { success: false, error: error?.message || "Ocorreu um erro inesperado." }
  }
}

export async function getBroadcastHistory(
  page: number = 1,
  limit: number = 5
): Promise<ActionResponse<{ broadcasts: NewsletterBroadcast[]; totalCount: number }>> {
  try {
    await ensureAdmin()
    const supabase = createAdminClient()
    
    // 1. Obter a contagem total exata de registros
    const { count, error: countError } = await supabase
      .from("newsletter_broadcasts")
      .select("*", { count: "exact", head: true })
      
    if (countError) throw countError

    // 2. Buscar os dados com paginação usando range
    const from = (page - 1) * limit
    const to = from + limit - 1
    
    const { data, error } = await supabase
      .from("newsletter_broadcasts")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, to)

    if (error) throw error
    
    return { 
      success: true, 
      data: {
        broadcasts: data || [],
        totalCount: count || 0
      }
    }
  } catch (error: any) {
    console.error("Erro ao buscar histórico de broadcast:", error)
    return { success: false, error: error.message }
  }
}
