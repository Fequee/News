-- Comment forum backend for the news app.
-- Paste into Supabase: Dashboard -> SQL Editor -> New query -> Run.
-- Anyone (anon key) can read and post; nobody can edit or delete other people's comments.

create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  story_id    text not null check (char_length(story_id) between 1 and 64),
  parent_id   uuid references public.comments(id) on delete cascade,
  nickname    text not null check (char_length(nickname) between 1 and 32),
  avatar      text not null default '🙂' check (char_length(avatar) <= 8),
  body        text not null default '' check (char_length(body) <= 1000),
  gif_url     text check (gif_url is null or gif_url ~ '^https://media[0-9]*\.giphy\.com/'),
  flair       text check (flair is null or char_length(flair) <= 24),
  score       integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint has_content check (char_length(body) > 0 or gif_url is not null)
);

create index if not exists comments_story_idx on public.comments (story_id, created_at);

alter table public.comments enable row level security;

drop policy if exists "read comments" on public.comments;
create policy "read comments" on public.comments for select using (true);

drop policy if exists "post comments" on public.comments;
create policy "post comments" on public.comments for insert
  with check (score = 0);

-- Votes go through a function so clients can't set arbitrary scores.
create or replace function public.vote_comment(comment_id uuid, delta integer)
returns integer
language sql
security definer
set search_path = public
as $$
  update public.comments
     set score = score + greatest(-1, least(1, delta))
   where id = comment_id
  returning score;
$$;

grant execute on function public.vote_comment(uuid, integer) to anon, authenticated;

-- Live updates for new comments
alter publication supabase_realtime add table public.comments;
