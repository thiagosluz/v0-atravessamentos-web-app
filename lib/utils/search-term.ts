/**
 * Limpa um termo de busca antes de interpolá-lo em filtros PostgREST (`.or()`, `ilike`).
 * Remove caracteres com significado na sintaxe de filtros (vírgula, parênteses, aspas, barra invertida)
 * e os curingas do LIKE (% e _), evitando injeção de filtros e buscas que varrem a tabela inteira.
 */
export function sanitizeSearchTerm(input: unknown, maxLength = 80): string {
  if (typeof input !== "string") return ""
  return input
    .replace(/[,()"'\\%_*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
}
