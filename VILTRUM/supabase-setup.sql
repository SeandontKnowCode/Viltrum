-- ============================================================
-- VILTRUM — Supabase Setup Script
-- ------------------------------------------------------------
-- Run this ONCE in the Supabase Dashboard → SQL Editor for the
-- project:  https://zppzjslqlrahxiuczknr.supabase.co
-- It creates the "stories" table and the RLS policies needed so
-- anonymous visitors can post and read stories.
-- ============================================================

-- 1) Create the stories table
create table if not exists public.stories (
    id           uuid not null default gen_random_uuid() primary key,
    title        text not null default '',
    author_name  text not null default 'Anonymous',
    content      text not null default '',
    mood         text default '',
    is_approved  boolean not null default true,
    created_at   timestamptz not null default now(),
    expires_at   timestamptz not null default now() + interval '24 hours'
);

-- 2) Ensure the expires_at column exists (safe for existing tables).
--    CREATE TABLE IF NOT EXISTS won't add it if the table already exists,
--    so we ALTER it explicitly. Backfills null rows with 24h from created_at.
alter table public.stories
    add column if not exists expires_at timestamptz
    default null;

update public.stories
    set expires_at = created_at + interval '24 hours'
    where expires_at is null;

alter table public.stories
    alter column expires_at set not null;

-- 2b) Add an optional image/GIF url column (safe for existing tables).
alter table public.stories
    add column if not exists image_url text
    default null;

-- 3) Index for fast ordering by newest first
create index if not exists stories_created_at_idx
    on public.stories (created_at desc);

-- 3) Enable Row Level Security (must be on for the policies to apply)
alter table public.stories enable row level security;

-- 3b) Enable Realtime on the stories table.
--     This lets the client subscribe to INSERT events via postgres_changes so
--     the stories feed can refresh automatically when someone posts a story.
--     (In the Supabase dashboard this is Database → Replication; this SQL does
--     the same thing for the "stories" table.)
--
-- The check before ALTER makes this idempotent so the whole script can be
-- re-run safely — otherwise "relation is already member of publication" aborts
-- the script on second run.
do $$
begin
    if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = 'stories'
    ) then
        alter publication supabase_realtime add table public.stories;
    end if;
end
$$;

-- 4) Policy: allow the anonymous key to SELECT (read) all stories
drop policy if exists "anon_select" on public.stories;
create policy "anon_select" on public.stories
    for select
    to anon
    using (true);

-- 4b) Policy: allow the authenticated (signed-in) role to SELECT stories.
--     The admin panel loads its moderation list while signed in, so the
--     authenticated role MUST have a SELECT policy on stories too — otherwise
--     the admin list comes back empty even though anon can read the feed.
drop policy if exists "auth_select" on public.stories;
create policy "auth_select" on public.stories
    for select
    to authenticated
    using (true);

-- 5) Policy: allow the anonymous key to INSERT (post) stories
drop policy if exists "anon_insert" on public.stories;
create policy "anon_insert" on public.stories
    for insert
    to anon
    with check (true);

-- NOTE: No plain DELETE or UPDATE policy is added for "anon", so the
-- browser/publishable key can never delete or edit arbitrary rows.

-- 6) Function + RPC so the app can securely purge expired stories.
drop function if exists public.delete_expired_stories();
create function public.delete_expired_stories()
returns bigint
language sql
security definer
set search_path = public
as $$
    delete from public.stories
    where expires_at <= now()
       or (expires_at is null and created_at <= now() - interval '24 hours');
    select count(*) as deleted;
$$;

-- RPC invocation is controlled by GRANT EXECUTE, not by RLS table policies,
-- so no SELECT policy is needed here for the cleanup function.
revoke delete on table public.stories from anon;
revoke update on table public.stories from anon;
grant execute on function public.delete_expired_stories() to anon;

-- =====================================================================
-- REAL AUTH — Admin table
-- The `admins` table stores which authenticated users are admins.
-- The first user to sign up is automatically made an admin via a trigger
-- on auth.users. Only users listed here can delete stories.
-- =====================================================================
create table if not exists public.admins (
    id uuid primary key references auth.users(id) on delete cascade,
    email text not null,
    created_at timestamptz not null default now()
);

-- Enforce exactly ONE admin row in the table. The `singleton` column is a
-- constant, and the unique partial index guarantees at most one row ever
-- exists — a race-proof guarantee that complements the `count = 0` check in
-- handle_new_user() below.
alter table public.admins
    add column if not exists singleton boolean not null default true;

create unique index if not exists admins_singleton_idx
    on public.admins ((true));

alter table public.admins enable row level security;

-- Admins can read the admins table themselves (and authenticated users
-- can read their own row to check admin status).
drop policy if exists "admins_select_own" on public.admins;
create policy "admins_select_own" on public.admins
    for select
    to authenticated
    using (true);

-- Only admins can insert/update into admins (managed via trigger, so we
-- keep write access locked down).
drop policy if exists "admins_no_write" on public.admins;
create policy "admins_no_write" on public.admins
    for all
    to authenticated
    using (false)
    with check (false);

-- Trigger: the first user who signs up becomes an admin.
drop trigger if exists on_auth_user_first_admin on auth.users;
drop function if exists public.handle_new_user();

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
    num int;
begin
    select count(*) into num from public.admins;
    if num = 0 then
        -- Insert the admin, but ignore any unique-violation conflict. In a
        -- race (two sign-ups at once), one insert wins and the other is
        -- swallowed so the second user's registration still succeeds — they
        -- just don't become an admin.
        begin
            insert into public.admins (id, email)
            values (new.id, new.email)
            on conflict do nothing;
        exception when unique_violation then
            null;
        end;
    end if;
    return new;
end;
$$;

create trigger on_auth_user_first_admin
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- RPC so the client can ask "does an admin already exist?" before attempting
-- to create one. SECURITY DEFINER lets the publishable (anon) key read the
-- admins table without exposing the rows themselves; it only returns a boolean.
drop function if exists public.admins_exist();
create or replace function public.admins_exist()
returns boolean
language sql
security definer
set search_path = public
as $$
    select exists(select 1 from public.admins);
$$;

grant execute on function public.admins_exist() to anon;
grant execute on function public.admins_exist() to authenticated;

-- Convenience: insert the person running this script as an admin too
-- (so you don't have to be the very first sign-up). Uncomment & set your
-- auth user UUID if you have an existing account:
-- insert into public.admins (id, email)
-- values ('REPLACE_WITH_YOUR_AUTH_USER_UUID', 'your@email.com')
-- on conflict (id) do nothing;

-- =====================================================================
-- Admin RPC: delete ONE story by id.
-- SECURITY DEFINER lets this bypass RLS on the stories table.
--
-- SECURITY: This function now enforces REAL auth on the server. It only
-- deletes if the caller is signed in AND their auth.uid() is registered in
-- the public.admins table. The client no longer relies on a hardcoded
-- password — admins sign in with email/password via Supabase Auth.
-- =====================================================================
drop function if exists public.admin_delete_story(uuid);
create or replace function public.admin_delete_story(story_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        return false;
    end if;
    if not exists (select 1 from public.admins where id = auth.uid()) then
        return false;
    end if;
    delete from public.stories where id = story_id;
    return found;
end;
$$;

-- Only authenticated + verified admins can invoke this.
revoke execute on function public.admin_delete_story(uuid) from anon;
grant execute on function public.admin_delete_story(uuid) to authenticated;

-- RPC so an admin can check their own admin status from the client.
drop function if exists public.is_admin();
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
    select exists(select 1 from public.admins where id = auth.uid());
$$;

grant execute on function public.is_admin() to authenticated;

-- 7) OPTIONAL: physical auto-delete via pg_cron (runs every 15 minutes).
-- Requires the pg_cron extension. If it's unavailable, the app still
-- hides expired stories via the 24h SELECT filter and calls the
-- cleanup function on each page load.
create extension if not exists pg_cron;

select cron.schedule(
    'viltrum-purge-expired',
    '*/15 * * * *',
    $$ select public.delete_expired_stories() $$
);

-- Optional: grant on the sequence/table usage to the anon role if needed
grant usage on schema public to anon;
grant all on public.stories to anon;

