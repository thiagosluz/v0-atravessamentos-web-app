import { createServerClient } from "@supabase/ssr"
import { cookies } from "next/headers"
import { isStaffUser } from "@/lib/utils/staff"

async function getCurrentUser() {
  const cookieStore = await cookies()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
      },
    }
  )

  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return null
  return user
}

/**
 * Verifica se o usuário atual está autenticado E pertence à equipe do coletivo.
 * Deve ser chamado no topo de toda Server Action ou leitura administrativa.
 *
 * @throws {Error} Se não houver sessão ou se o usuário não for da equipe.
 * @returns {Promise<User>} O objeto do usuário autenticado.
 */
export async function ensureAdmin() {
  const user = await getCurrentUser()

  if (!user) {
    console.warn("Tentativa de acesso não autorizado detectada em Server Action.")
    throw new Error("Acesso negado: Autenticação necessária.")
  }

  if (!isStaffUser(user)) {
    console.warn("Usuário autenticado sem permissão de equipe tentou acessar ação administrativa.")
    throw new Error("Acesso negado: Permissão insuficiente.")
  }

  return user
}

/**
 * Versão sem exceção: retorna true se a sessão atual for da equipe.
 * Útil para decidir no servidor o que exibir (ex.: incluir rascunhos na busca).
 */
export async function isStaffSession(): Promise<boolean> {
  try {
    return isStaffUser(await getCurrentUser())
  } catch {
    return false
  }
}
