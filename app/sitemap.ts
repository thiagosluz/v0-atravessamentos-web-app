import { MetadataRoute } from 'next'
import { getProjectIds } from "@/lib/actions/projects"
import { getBlogPostSlugs } from "@/lib/actions/blog-posts"
import { getExhibitions } from "@/lib/actions/exhibitions"

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = 'https://coletivoatravessamentos.com.br'

  // Páginas Estáticas
  const routes = [
    '',
    '/projetos',
    '/diario',
    '/exposicoes',
    '/acervo',
    '/contato',
  ].map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: route === '' ? 1 : 0.8,
  }))

  // Páginas de Projetos
  const projectIds = await getProjectIds()
  const projectRoutes = projectIds.map((id) => ({
    url: `${baseUrl}/projetos/${id}`,
    lastModified: new Date(),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }))

  // Páginas do Diário (Blog)
  const blogSlugs = await getBlogPostSlugs()
  const blogRoutes = blogSlugs.map((slug) => ({
    url: `${baseUrl}/diario/${slug}`,
    lastModified: new Date(),
    changeFrequency: 'weekly' as const,
    priority: 0.6,
  }))

  // Exposições publicadas
  const exhibitions = (await getExhibitions()).filter((e: any) => e.status === 'Publicado')
  const exhibitionRoutes = exhibitions.map((e: any) => ({
    url: `${baseUrl}/exposicoes/${e.slug}`,
    lastModified: e.updated_at ? new Date(e.updated_at) : new Date(),
    changeFrequency: 'monthly' as const,
    priority: 0.7,
  }))

  // getProjectIds e getBlogPostSlugs já retornam apenas itens publicados
  return [...routes, ...projectRoutes, ...blogRoutes, ...exhibitionRoutes]
}
