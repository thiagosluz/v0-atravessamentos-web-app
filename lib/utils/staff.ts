import type { User } from "@supabase/supabase-js"

/**
 * Decide se um usuário autenticado faz parte da equipe com acesso ao painel.
 *
 * Um usuário é da equipe quando:
 *  - `app_metadata.role === "admin"` (só pode ser definido com a service role, nunca pelo próprio usuário), ou
 *  - o e-mail dele está na variável de ambiente ADMIN_EMAILS (lista separada por vírgulas).
 *
 * Sem nenhuma das duas configurações, ninguém é considerado equipe (falha fechada).
 * Arquivo sem dependências de Next.js para poder ser usado no proxy, em Server Components e em Server Actions.
 */
export function isStaffUser(user: Pick<User, "email" | "app_metadata"> | null | undefined): boolean {
  if (!user) return false

  if (user.app_metadata?.role === "admin") return true

  const allowlist = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

  const email = user.email?.toLowerCase()
  return !!email && allowlist.includes(email)
}
