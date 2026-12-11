-- =============================================================================
-- Endurecimento de segurança (auditoria P0)
--
-- Toda escrita do app passa pelo backend com a service role (que ignora RLS),
-- então as políticas abaixo valem para quem usa a chave pública (anon) ou uma
-- sessão comum direto na API do Supabase.
-- =============================================================================

-- 1. site_settings: ninguém além da service role escreve
DROP POLICY IF EXISTS "Allow authenticated update access" ON public.site_settings;

-- 2. analytics_events: só o backend grava (logAnalyticsEvent usa service role) e só o backend lê
DROP POLICY IF EXISTS "Enable insert for anonymous users" ON public.analytics_events;
DROP POLICY IF EXISTS "Enable read access for authenticated admins only" ON public.analytics_events;

-- 3. projects: leitura pública apenas do que está publicado
DROP POLICY IF EXISTS "Leitura pública de projetos" ON public.projects;
CREATE POLICY "Leitura pública de projetos publicados" ON public.projects
  FOR SELECT USING (status = 'Publicado');

-- 4. newsletter_broadcasts: RLS ligado e sem políticas = só service role (garantia explícita)
ALTER TABLE public.newsletter_broadcasts ENABLE ROW LEVEL SECURITY;

-- 5. members: e-mail e telefone pessoais não ficam disponíveis pela chave pública.
--    O site continua lendo pelo backend (service role), que não é afetado.
REVOKE SELECT ON public.members FROM anon, authenticated;
GRANT SELECT (id, name, role, bio, avatar, tags, instagram, linkedin, lattes_url, created_at)
  ON public.members TO anon, authenticated;

-- 6. projects: alinhar o CHECK de status com o formulário do painel ("Em revisão")
--    e garantir a coluna excerpt usada pelo app.
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS excerpt TEXT;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_status_check;
ALTER TABLE public.projects ADD CONSTRAINT projects_status_check
  CHECK (status IN ('Ativo', 'Concluído', 'Em Desenvolvimento', 'Publicado', 'Rascunho', 'Em revisão'));

-- 7. Storage: apenas imagens (sem SVG) e no máximo 5 MB por arquivo nos buckets públicos
UPDATE storage.buckets
SET
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'],
  file_size_limit = 5242880
WHERE id IN ('avatars', 'blog-media', 'site-assets');

NOTIFY pgrst, 'reload schema';
