import crypto from "crypto"

/**
 * Segredo usado para assinar tokens (descadastro da newsletter, desfazer curtida).
 * Não há valor padrão: sem a variável de ambiente, a operação falha em vez de usar um segredo conhecido.
 */
function getSigningSecret(): string {
  const secret = process.env.APP_SIGNING_SECRET || process.env.SUPABASE_JWT_SECRET
  if (!secret) {
    throw new Error("APP_SIGNING_SECRET não configurado no servidor.")
  }
  return secret
}

export function sign(data: string): string {
  return crypto.createHmac("sha256", getSigningSecret()).update(data).digest("hex")
}

export function verifySignature(data: string, signature: string): boolean {
  if (!signature || !/^[0-9a-f]+$/i.test(signature)) return false
  const expected = Buffer.from(sign(data), "hex")
  const received = Buffer.from(signature, "hex")
  return expected.length === received.length && crypto.timingSafeEqual(expected, received)
}

export function createUnsubscribeToken(email: string): string {
  return sign(`unsubscribe:${email.trim().toLowerCase()}`)
}

export function verifyUnsubscribeToken(email: string, token: string): boolean {
  return verifySignature(`unsubscribe:${email.trim().toLowerCase()}`, token)
}
