-- =====================================================================
-- Elevate Estates — Scene Video Studio
-- Run once in Supabase → SQL Editor (website project).
-- Creates: vs_agents, vs_templates, vs_submissions, 2 storage buckets,
-- and row-level security so agents only see their own submissions.
-- =====================================================================

-- ---------- Agents (one row per Supabase Auth user) -------------------
create table if not exists public.vs_agents (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null default '',
  area       text default '',
  whatsapp   text default '',
  role      text not null default 'agent' check (role in ('agent','admin')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Auto-create the agent row when you add a user in Authentication → Users.
-- Put their name in "User metadata" as {"full_name":"Rami Haddad","area":"Hadath"}.
create or replace function public.vs_handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.vs_agents (user_id, full_name, area)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)),
          coalesce(new.raw_user_meta_data->>'area',''))
  on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists vs_on_auth_user_created on auth.users;
create trigger vs_on_auth_user_created
  after insert on auth.users
  for each row execute function public.vs_handle_new_user();

-- Backfill users that already exist
insert into public.vs_agents (user_id, full_name)
select id, split_part(email,'@',1) from auth.users
on conflict (user_id) do nothing;

create or replace function public.vs_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.vs_agents
                 where user_id = auth.uid() and role = 'admin' and active);
$$;

-- ---------- Templates -------------------------------------------------
-- config = { music, music_choices[], music_volume, keep_clip_sound, voiceover, lang ('ar'|'en'), slots:[...] }
-- each slot: { id, label, kind, required, duration, overlay, caption, caption_ar, transition, sfx, motion }
create table if not exists public.vs_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text default '',
  active      boolean not null default true,
  sort_order  int not null default 0,
  config      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Submissions ----------------------------------------------
create table if not exists public.vs_submissions (
  id            uuid primary key default gen_random_uuid(),
  agent_id      uuid not null default auth.uid() references public.vs_agents(user_id) on delete cascade,
  agent_name    text default '',
  template_id   uuid references public.vs_templates(id) on delete set null,
  template_name text default '',
  ref_number    text default '',
  listing       jsonb not null default '{}'::jsonb,
  video_path    text,
  thumb_path    text,
  duration_s    numeric,
  size_bytes    bigint,
  status        text not null default 'pending'
                check (status in ('pending','approved','changes','rejected')),
  review_note   text default '',
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists vs_submissions_agent_idx  on public.vs_submissions(agent_id, created_at desc);
create index if not exists vs_submissions_status_idx on public.vs_submissions(status, created_at desc);

create or replace function public.vs_touch()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists vs_templates_touch on public.vs_templates;
create trigger vs_templates_touch before update on public.vs_templates
  for each row execute function public.vs_touch();
drop trigger if exists vs_submissions_touch on public.vs_submissions;
create trigger vs_submissions_touch before update on public.vs_submissions
  for each row execute function public.vs_touch();

-- Agents may resubmit (replace video, back to pending) but never approve themselves.
create or replace function public.vs_guard_submission()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.vs_is_admin() then return new; end if;
  if new.status <> 'pending' then
    raise exception 'Only an admin can change the review status';
  end if;
  new.agent_id    := old.agent_id;
  new.review_note := old.review_note;
  new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at;
  return new;
end $$;
drop trigger if exists vs_submissions_guard on public.vs_submissions;
create trigger vs_submissions_guard before update on public.vs_submissions
  for each row execute function public.vs_guard_submission();

-- ---------- Row-level security ---------------------------------------
alter table public.vs_agents      enable row level security;
alter table public.vs_templates   enable row level security;
alter table public.vs_submissions enable row level security;

drop policy if exists vs_agents_read on public.vs_agents;
create policy vs_agents_read on public.vs_agents for select to authenticated
  using (user_id = auth.uid() or public.vs_is_admin());
drop policy if exists vs_agents_admin on public.vs_agents;
create policy vs_agents_admin on public.vs_agents for all to authenticated
  using (public.vs_is_admin()) with check (public.vs_is_admin());

drop policy if exists vs_templates_read on public.vs_templates;
create policy vs_templates_read on public.vs_templates for select to authenticated
  using (active or public.vs_is_admin());
drop policy if exists vs_templates_admin on public.vs_templates;
create policy vs_templates_admin on public.vs_templates for all to authenticated
  using (public.vs_is_admin()) with check (public.vs_is_admin());

drop policy if exists vs_sub_read on public.vs_submissions;
create policy vs_sub_read on public.vs_submissions for select to authenticated
  using (agent_id = auth.uid() or public.vs_is_admin());
drop policy if exists vs_sub_insert on public.vs_submissions;
create policy vs_sub_insert on public.vs_submissions for insert to authenticated
  with check (agent_id = auth.uid() and status = 'pending');
drop policy if exists vs_sub_update on public.vs_submissions;
create policy vs_sub_update on public.vs_submissions for update to authenticated
  using (agent_id = auth.uid() or public.vs_is_admin());
drop policy if exists vs_sub_delete on public.vs_submissions;
create policy vs_sub_delete on public.vs_submissions for delete to authenticated
  using (public.vs_is_admin() or (agent_id = auth.uid() and status <> 'approved'));

-- ---------- Storage ---------------------------------------------------
-- vs-assets  : public  — your music, sound effects, transition clips
-- vs-renders : private — finished agent videos (signed links only)
insert into storage.buckets (id, name, public, file_size_limit)
values ('vs-assets','vs-assets', true, 52428800)
on conflict (id) do update set public = true;
insert into storage.buckets (id, name, public, file_size_limit)
values ('vs-renders','vs-renders', false, 52428800)
on conflict (id) do update set public = false;

drop policy if exists vs_assets_read on storage.objects;
create policy vs_assets_read on storage.objects for select
  using (bucket_id = 'vs-assets');
drop policy if exists vs_assets_write on storage.objects;
create policy vs_assets_write on storage.objects for all to authenticated
  using (bucket_id = 'vs-assets' and public.vs_is_admin())
  with check (bucket_id = 'vs-assets' and public.vs_is_admin());

-- Agents write only inside their own folder: vs-renders/<user_id>/...
drop policy if exists vs_renders_read on storage.objects;
create policy vs_renders_read on storage.objects for select to authenticated
  using (bucket_id = 'vs-renders' and
         ((storage.foldername(name))[1] = auth.uid()::text or public.vs_is_admin()));
drop policy if exists vs_renders_insert on storage.objects;
create policy vs_renders_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'vs-renders' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists vs_renders_update on storage.objects;
create policy vs_renders_update on storage.objects for update to authenticated
  using (bucket_id = 'vs-renders' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists vs_renders_delete on storage.objects;
create policy vs_renders_delete on storage.objects for delete to authenticated
  using (bucket_id = 'vs-renders' and
         ((storage.foldername(name))[1] = auth.uid()::text or public.vs_is_admin()));

-- ---------- Starter templates ----------------------------------------
insert into public.vs_templates (name, description, sort_order, config)
select * from (values
 ('Signature Tour', 'Full walkthrough: listing card up front, you on camera at the end — 35–45s', 1, '{
   "music": null, "music_choices": [], "lang": "ar", "music_volume": 0.55, "keep_clip_sound": false, "voiceover": "optional",
   "slots": [
    {"id":"intro","label":"Introduction","kind":"clip","required":true,"duration":4,"overlay":"listing","caption":"","caption_ar":"","transition":"fade","sfx":"builtin:chime","motion":"push"},
    {"id":"living","label":"Living room","kind":"clip","required":false,"duration":3.5,"overlay":"caption","caption":"Living","caption_ar":"المعيشة","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"kitchen","label":"Kitchen","kind":"clip","required":true,"duration":3.5,"overlay":"caption","caption":"Kitchen","caption_ar":"المطبخ","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"bedrooms","label":"Bedrooms","kind":"clip","required":true,"duration":4,"overlay":"caption","caption":"Bedrooms","caption_ar":"غرف النوم","transition":"wipe","sfx":"builtin:swoosh","motion":"push"},
    {"id":"bathroom","label":"Bathroom","kind":"clip","required":false,"duration":3,"overlay":"caption","caption":"Bathroom","caption_ar":"الحمّام","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"terrace","label":"Terrace","kind":"clip","required":false,"duration":3.5,"overlay":"caption","caption":"Terrace","caption_ar":"التراس","transition":"leak","sfx":"builtin:swoosh","motion":"push"},
    {"id":"view","label":"View","kind":"clip","required":false,"duration":4,"overlay":"caption","caption":"The view","caption_ar":"المنظر","transition":"zoom","sfx":"builtin:shimmer","motion":"push"},
    {"id":"agentcta","label":"Call to action (you on camera)","kind":"clip","required":true,"duration":10,"fit_clip":true,"sound":true,"overlay":"agent","caption":"Send me the reference on WhatsApp","caption_ar":"ابعتلي رقم المرجع على واتساب","transition":"fade","sfx":"none","motion":"none"},
    {"id":"cta","label":"Ending","kind":"cta","required":true,"duration":3.5,"overlay":"none","caption":"Find your next space.","caption_ar":"لاقي مساحتك الجديدة.","transition":"fade","sfx":"builtin:chime","motion":"none"}
   ]}'::jsonb),
 ('Quick 15s', 'Short teaser: hook, 3 rooms, you on camera', 2, '{
   "music": null, "music_choices": [], "lang": "ar", "music_volume": 0.6, "keep_clip_sound": false, "voiceover": "off",
   "slots": [
    {"id":"intro","label":"Hook shot","kind":"clip","required":true,"duration":3,"overlay":"listing","caption":"","caption_ar":"","transition":"fade","sfx":"builtin:chime","motion":"push"},
    {"id":"s1","label":"Best room","kind":"clip","required":true,"duration":2.5,"overlay":"caption","caption":"","caption_ar":"","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"s2","label":"Kitchen","kind":"clip","required":true,"duration":2.5,"overlay":"caption","caption":"Kitchen","caption_ar":"المطبخ","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"s3","label":"View / terrace","kind":"clip","required":true,"duration":3,"overlay":"caption","caption":"","caption_ar":"","transition":"zoom","sfx":"builtin:shimmer","motion":"push"},
    {"id":"agentcta","label":"Call to action (you on camera)","kind":"clip","required":true,"duration":6,"fit_clip":true,"sound":true,"overlay":"agent","caption":"Send me the reference on WhatsApp","caption_ar":"ابعتلي رقم المرجع على واتساب","transition":"fade","sfx":"none","motion":"none"},
    {"id":"cta","label":"Ending","kind":"cta","required":true,"duration":3,"overlay":"none","caption":"One reference. One call. Done.","caption_ar":"رقم واحد. اتصال واحد. وخلصت.","transition":"fade","sfx":"builtin:chime","motion":"none"}
   ]}'::jsonb),
 ('Commercial Space', 'Offices, shops, warehouses', 3, '{
   "music": null, "music_choices": [], "lang": "ar", "music_volume": 0.5, "keep_clip_sound": false, "voiceover": "optional",
   "slots": [
    {"id":"title","label":"Title card","kind":"title","required":true,"duration":2.5,"overlay":"none","caption":"","caption_ar":"","transition":"fade","sfx":"builtin:chime","motion":"none"},
    {"id":"exterior","label":"Exterior / entrance","kind":"clip","required":true,"duration":3.5,"overlay":"listing","caption":"","caption_ar":"","transition":"fade","sfx":"builtin:swoosh","motion":"push"},
    {"id":"main","label":"Main space","kind":"clip","required":true,"duration":4,"overlay":"caption","caption":"Main space","caption_ar":"المساحة الرئيسية","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"extra","label":"Extra rooms","kind":"clip","required":false,"duration":3,"overlay":"caption","caption":"","caption_ar":"","transition":"wipe","sfx":"builtin:swoosh","motion":"push"},
    {"id":"access","label":"Access & parking","kind":"clip","required":false,"duration":3,"overlay":"caption","caption":"Access & parking","caption_ar":"المدخل والموقف","transition":"slide","sfx":"builtin:swoosh","motion":"push"},
    {"id":"agentcta","label":"Call to action (you on camera)","kind":"clip","required":true,"duration":10,"fit_clip":true,"sound":true,"overlay":"agent","caption":"Send me the reference on WhatsApp","caption_ar":"ابعتلي رقم المرجع على واتساب","transition":"fade","sfx":"none","motion":"none"},
    {"id":"cta","label":"Ending","kind":"cta","required":true,"duration":3.5,"overlay":"none","caption":"Find your next space.","caption_ar":"لاقي مساحتك الجديدة.","transition":"fade","sfx":"builtin:chime","motion":"none"}
   ]}'::jsonb)
) as t(name, description, sort_order, config)
where not exists (select 1 from public.vs_templates);

-- ---------- Make yourself admin (edit the email) ----------------------
-- update public.vs_agents set role = 'admin'
-- where user_id = (select id from auth.users where email = 'you@elevateestateslb.com');
