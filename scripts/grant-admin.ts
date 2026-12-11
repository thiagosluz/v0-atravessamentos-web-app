/**
 * Concede (ou revoga) o papel de equipe a um usuário existente do Supabase Auth.
 *
 * Uso:
 *   npx tsx scripts/grant-admin.ts pessoa@exemplo.com          # concede
 *   npx tsx scripts/grant-admin.ts pessoa@exemplo.com --revoke # revoga
 *
 * O papel fica em app_metadata.role, que só a service role consegue alterar.
 */
import { createClient } from "@supabase/supabase-js"
import * as dotenv from "dotenv"

dotenv.config({ path: ".env.local" })

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

const email = process.argv[2]?.toLowerCase()
const revoke = process.argv.includes("--revoke")

if (!url || !serviceKey || !email) {
  console.error("Uso: npx tsx scripts/grant-admin.ts <email> [--revoke] (requer SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY)")
  process.exit(1)
}

const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })

async function main() {
  let page = 1
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const user = data.users.find((u) => u.email?.toLowerCase() === email)
    if (user) {
      const { error: updateError } = await supabase.auth.admin.updateUserById(user.id, {
        app_metadata: { ...user.app_metadata, role: revoke ? null : "admin" },
      })
      if (updateError) throw updateError
      console.log(revoke ? `Papel de equipe removido de ${email}.` : `${email} agora faz parte da equipe.`)
      return
    }
    if (data.users.length < 200) break
    page++
  }
  console.error(`Usuário ${email} não encontrado.`)
  process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
