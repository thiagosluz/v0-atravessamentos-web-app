// Módulo interno (não é Server Action). Só deve ser chamado depois de ensureAdmin().
import { Resend } from "resend"
import { NewsEmail } from "@/components/emails/news-template"
import { render } from "react-email"

const resend = new Resend(process.env.RESEND_API_KEY || "re_placeholder")
const audienceId = process.env.RESEND_AUDIENCE_ID

export interface BroadcastNewsProps {
  title: string
  excerpt: string
  category: string
  slug: string
  imageUrl?: string
}

import { createAdminClient } from "@/lib/supabase/admin"
import { type ActionResponse } from "@/types/admin"
import { createUnsubscribeToken } from "@/lib/server/signing"

export async function sendNewsBroadcast(props: BroadcastNewsProps): Promise<ActionResponse> {
  if (!audienceId) {
    console.error("RESEND_AUDIENCE_ID não configurado para broadcast")
    return { success: false, error: "Configuração de audiência ausente." }
  }

  try {
    // 1. Buscar todos os contatos da Audience
    const { data: contactsData, error: contactsError } = await resend.contacts.list({
      audienceId: audienceId,
    })

    if (contactsError || !contactsData) {
      console.error("Erro ao buscar contatos para broadcast:", contactsError)
      return { success: false, error: "Falha ao recuperar lista de assinantes." }
    }

    const subscribers = contactsData.data
    if (subscribers.length === 0) {
      return { success: true, count: 0, message: "Nenhum assinante para enviar." }
    }

    // 2. Preparar o e-mail (React Email para HTML)
    const FROM_EMAIL = "Coletivo Atravessamentos <contato@coletivoatravessamentos.com.br>"
    
    // Identifica se estamos rodando em ambiente de testes ou desenvolvimento local
    const isTestOrDev = 
      process.env.NODE_ENV === 'development' || 
      process.env.NODE_ENV === 'test' || 
      process.env.PLAYWRIGHT_TEST === 'true' ||
      process.env.NEXT_PUBLIC_APP_URL?.includes("localhost") ||
      process.env.NEXT_PUBLIC_APP_URL?.includes("127.0.0.1") ||
      !process.env.NEXT_PUBLIC_APP_URL
    
    const emails = await Promise.all(subscribers
      .filter(contact => {
        const email = contact.email.toLowerCase()
        
        // Bloqueio de segurança em ambiente de desenvolvimento/testes
        if (isTestOrDev) {
          const isAllowedTestEmail = 
            email === "coletivoatravessamentosapp@gmail.com" ||
            email === "contato@coletivoatravessamentos.com.br" ||
            email.endsWith("@example.com") ||
            email.endsWith("@exemplo.com") ||
            email.includes("teste") ||
            email.includes("test")
          return isAllowedTestEmail
        }

        // Se usar o e-mail de onboarding do Resend (mesmo em produção), só enviar para o e-mail do dono da conta
        if (FROM_EMAIL.includes("onboarding@resend.dev")) {
          return email === "coletivoatravessamentosapp@gmail.com"
        }
        
        return true
      })
      .map(async (contact) => {
        const html = await render(NewsEmail({ 
          ...props, 
          recipientEmail: contact.email,
          unsubscribeToken: createUnsubscribeToken(contact.email),
        }))
        
        return {
          from: FROM_EMAIL,
          to: contact.email,
          subject: `✨ Nova publicação: ${props.title}`,
          html: html,
        }
      }))

    if (emails.length === 0) {
      return { success: true, count: 0, message: "Nenhum destinatário autorizado para o domínio de teste." }
    }

    // O Resend aceita no máximo 100 e-mails por chamada de batch
    const BATCH_LIMIT = 100
    const batchIds: string[] = []
    let sentCount = 0

    for (let i = 0; i < emails.length; i += BATCH_LIMIT) {
      const chunk = emails.slice(i, i + BATCH_LIMIT)
      const { data: chunkData, error: batchError } = await resend.batch.send(chunk)

      if (batchError) {
        console.error("Erro no disparo em lote:", batchError)
        if (sentCount === 0) {
          return { success: false, error: "Erro ao disparar e-mails em massa." }
        }
        // Parte já foi entregue: registra o envio parcial para não reenviar a quem já recebeu
        break
      }

      sentCount += chunk.length
      const id = (chunkData as any)?.id ?? (chunkData as any)?.data?.[0]?.id
      if (id) batchIds.push(id)
    }
    const batchData = { id: batchIds.join(",") || undefined }

    // 3. Logar no Banco de Dados
    const supabase = createAdminClient()
    await supabase.from("newsletter_broadcasts").insert({
      title: props.title,
      excerpt: props.excerpt,
      category: props.category,
      slug: props.slug,
      count: sentCount,
      batch_id: batchData.id,
      status: sentCount === emails.length ? 'sent' : 'partial'
    })

    return { 
      success: true, 
      count: sentCount,
      batchId: batchData.id 
    }
  } catch (error: any) {
    console.error("Erro fatal no broadcast:", error)
    return { success: false, error: error.message || "Ocorreu um erro inesperado no disparo." }
  }
}

/**
 * Envia a newsletter de um post no máximo uma vez.
 * Marca `newsletter_sent_at` de forma atômica ANTES de enviar (só um processo consegue a marca);
 * se o envio falhar por completo, a marca é desfeita para permitir nova tentativa.
 */
export async function broadcastPostOnce(postId: string, props: BroadcastNewsProps): Promise<void> {
  const supabase = createAdminClient()

  const { data: claimed, error: claimError } = await supabase
    .from("blog_posts")
    .update({ newsletter_sent_at: new Date().toISOString() })
    .eq("id", postId)
    .eq("status", "Publicado")
    .is("newsletter_sent_at", null)
    .select("id")

  if (claimError) {
    console.error("Erro ao reservar envio da newsletter:", claimError)
    return
  }
  if (!claimed?.length) return // já enviado (ou em envio) por outro processo

  try {
    const res = await sendNewsBroadcast(props)
    if (!res.success) {
      console.error("Falha no envio da newsletter:", res.error)
      await supabase.from("blog_posts").update({ newsletter_sent_at: null }).eq("id", postId)
    }
  } catch (error) {
    console.error("Erro inesperado no envio da newsletter:", error)
    await supabase.from("blog_posts").update({ newsletter_sent_at: null }).eq("id", postId)
  }
}
