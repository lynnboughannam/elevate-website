-- =====================================================================
-- Elevate Estates — Video Studio: saved drafts
-- Run once in Supabase → SQL Editor (website project), after video-studio.sql.
-- A draft keeps the agent's settings (template, listing, cuts, subtitles,
-- sounds, captions, music) so they can come back and finish later. The video
-- clips themselves stay on the agent's phone, in the browser, never here.
-- =====================================================================

create table if not exists public.vs_drafts (
  id          uuid primary key default gen_random_uuid(),
  agent_id    uuid not null default auth.uid() references public.vs_agents(user_id) on delete cascade,
  title       text default '',
  ref_number  text default '',
  template_id uuid references public.vs_templates(id) on delete set null,
  thumb       text,                                   -- small JPEG data URL for the list
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists vs_drafts_agent_idx on public.vs_drafts(agent_id, updated_at desc);

drop trigger if exists vs_drafts_touch on public.vs_drafts;
create trigger vs_drafts_touch before update on public.vs_drafts
  for each row execute function public.vs_touch();

-- Each agent sees and changes only their own drafts. Drafts are private:
-- admins see videos only once they are submitted.
alter table public.vs_drafts enable row level security;
drop policy if exists vs_drafts_own on public.vs_drafts;
create policy vs_drafts_own on public.vs_drafts for all to authenticated
  using (agent_id = auth.uid()) with check (agent_id = auth.uid());
