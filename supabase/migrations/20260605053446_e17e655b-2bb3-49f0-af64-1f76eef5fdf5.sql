
CREATE TABLE public.karaoke_projects (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Untitled',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.karaoke_projects TO authenticated;
GRANT ALL ON public.karaoke_projects TO service_role;
ALTER TABLE public.karaoke_projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners manage their projects" ON public.karaoke_projects
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX karaoke_projects_user_idx ON public.karaoke_projects(user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER karaoke_projects_touch BEFORE UPDATE ON public.karaoke_projects
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
