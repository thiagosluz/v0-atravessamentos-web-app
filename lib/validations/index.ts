import { z } from "zod"

// Esquema para Configurações do Site
export const siteSettingsSchema = z.object({
  seo_title: z.string().min(3).max(100),
  seo_description: z.string().min(10).max(500),
  footer_description: z.string().min(10).max(500),
  contact_email: z.string().email(),
  location_text: z.string().min(5),
  location_url: z.string().url().optional().or(z.literal("")),
  instagram_url: z.string().url().optional().or(z.literal("")).or(z.null()),
  youtube_url: z.string().url().optional().or(z.literal("")).or(z.null()),
  whatsapp_number: z.string().optional().or(z.null()),
  og_image_url: z.string().url().optional().or(z.literal("")).or(z.null()),
  hero_image_url: z.string().url().optional().or(z.literal("")).or(z.null()),
  about_images: z.array(z.string().url().optional().or(z.literal("")).or(z.null())).optional().or(z.null()),
  stats_years: z.string().optional().or(z.null()),
  stats_projects: z.string().optional().or(z.null()),
  stats_cities: z.string().optional().or(z.null()),
})

// Esquema para Ativos da Galeria (Acervo)
export const galleryAssetSchema = z.object({
  title: z.string().max(100).optional().or(z.literal("")),
  description: z.string().max(1000).optional().or(z.literal("")),
  location: z.string().optional().nullable(),
  project_id: z.string().uuid().optional().nullable().or(z.literal("")).or(z.literal("none")),
  tags: z.array(z.string()).optional(),
})

// Esquema para Tags da Galeria
export const galleryTagSchema = z.object({
  name: z.string().min(2).max(30),
  color: z.string().optional().or(z.null()),
})

// Esquema para Posts do Blog
export const blogPostSchema = z.object({
  title: z.string().min(5, "Título muito curto").max(200),
  category: z.string().min(1, "Selecione uma categoria"),
  excerpt: z.string().min(10, "Resumo muito curto").max(500),
  content: z.string().min(20, "Conteúdo muito curto"),
  author: z.string().min(2, "Nome do autor é obrigatório"),
  read_time: z.string().optional(),
  status: z.enum(["Publicado", "Rascunho"]),
  tags: z.array(z.string()).optional(),
})

// Esquema para Projetos
export const projectSchema = z.object({
  title: z.string().min(5, "Título muito curto").max(200),
  category: z.string().min(1, "Selecione uma categoria"),
  excerpt: z.string().min(10, "Resumo muito curto").max(500),
  description: z.string().optional().or(z.literal("")),
  year: z.string().regex(/^\d{4}$/, "Ano inválido"),
  start_date: z.string().optional().nullable().or(z.literal("")),
  end_date: z.string().optional().nullable().or(z.literal("")),
  status: z.enum(["Publicado", "Rascunho", "Em revisão"]),
  member_ids: z.array(z.string()).optional(),
})

// Esquema para Exposições
export const exhibitionSchema = z.object({
  title: z.string().trim().min(3, "Título muito curto").max(200),
  slug: z
    .string()
    .trim()
    .min(3, "Endereço (slug) muito curto")
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "O endereço deve ter apenas letras minúsculas, números e hífens"),
  description: z.string().max(10000).optional().nullable(),
  cover_image: z.string().url("URL de capa inválida").optional().nullable().or(z.literal("")),
  status: z.enum(["Publicado", "Rascunho"]),
  asset_ids: z.array(z.string().uuid()).max(500),
})

// Esquema para Contato
export const contactSchema = z.object({
  name: z.string().trim().min(2, "Nome é obrigatório").max(120, "Nome muito longo"),
  email: z.string().trim().email("E-mail inválido").max(254, "E-mail muito longo"),
  category: z.string().trim().min(1, "Selecione uma categoria").max(60),
  subject: z.string().trim().min(5, "Assunto deve ter pelo menos 5 caracteres").max(200, "Assunto muito longo"),
  message: z.string().trim().min(10, "A mensagem deve ter pelo menos 10 caracteres").max(5000, "Mensagem muito longa (máx. 5000 caracteres)"),
})
