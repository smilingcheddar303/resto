-- Food map: members, places, comments and scores. Run once in a new Supabase project.
-- The first person to register becomes the owner, so register before sharing the link.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.members(
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check(char_length(name) between 1 and 40),
  role text not null default 'pending' check(role in('pending','viewer','commenter','editor','owner','blocked')),
  created_at timestamptz not null default now());
create unique index one_owner on public.members(role) where role='owner';
-- Kept apart from members so that only the owner can read emails.
create table public.requests(
  id uuid primary key references public.members(id) on delete cascade,
  email text not null, note text not null default '');
create table public.places(id text primary key check(char_length(id)<=64), data jsonb not null check(jsonb_typeof(data)='object' and pg_column_size(data)<60000));
create table public.comments(id text primary key check(char_length(id)<=64), data jsonb not null check(jsonb_typeof(data)='object' and char_length(data->>'text') between 1 and 4000));
create table public.scores(id uuid primary key references public.members(id) on delete cascade, data jsonb not null default '{}' check(jsonb_typeof(data)='object' and pg_column_size(data)<2000000));

create function private.role() returns text language sql stable security definer set search_path='' as
$$ select role from public.members where id=(select auth.uid()) $$;
create function private.rank() returns int language sql stable security definer set search_path='' as
$$ select case private.role() when 'owner' then 4 when 'editor' then 3 when 'commenter' then 2 when 'viewer' then 1 else 0 end $$;
create function private.register() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(7341);
  insert into public.members(id,name,role) values(new.id,
    coalesce(nullif(left(btrim(new.raw_user_meta_data->>'name'),40),''),'Friend'),
    case when exists(select 1 from public.members) then 'pending' else 'owner' end);
  insert into public.requests(id,email,note) values(new.id,coalesce(new.email,''),left(coalesce(new.raw_user_meta_data->>'note',''),200));
  return new;
end $$;
revoke all on all functions in schema private from public, anon;
grant execute on function private.role(), private.rank() to authenticated;
create trigger on_register after insert on auth.users for each row execute function private.register();

create function private.merge(a jsonb,b jsonb) returns jsonb language sql immutable set search_path='' as $$
  select case when jsonb_typeof(a)='object' and jsonb_typeof(b)='object' then
    (select coalesce(jsonb_object_agg(k,case when a ? k and b ? k then private.merge(a->k,b->k) when b ? k then b->k else a->k end),'{}')
     from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) x) else b end $$;
revoke all on function private.merge(jsonb,jsonb) from public, anon;
grant execute on function private.merge(jsonb,jsonb) to authenticated;
create function public.save_score(patch jsonb) returns void language sql security invoker set search_path='' as $$
  insert into public.scores as s(id,data) values((select auth.uid()),patch)
  on conflict(id) do update set data=private.merge(s.data,excluded.data) $$;
revoke all on function public.save_score(jsonb) from public, anon;
grant execute on function public.save_score(jsonb) to authenticated;

alter table public.members enable row level security;
alter table public.requests enable row level security;
alter table public.places enable row level security;
alter table public.comments enable row level security;
alter table public.scores enable row level security;
revoke all on public.members,public.requests,public.places,public.comments,public.scores from anon,authenticated;
grant select on public.members,public.requests,public.places,public.comments,public.scores to authenticated;
grant update(role) on public.members to authenticated;
grant insert,update,delete on public.places to authenticated;
grant insert,delete on public.comments to authenticated;
grant insert,update on public.scores to authenticated;

create policy "see yourself, other members, or everyone if owner" on public.members for select to authenticated
  using(id=(select auth.uid()) or (select private.rank())=4 or ((select private.rank())>0 and role not in('pending','blocked')));
create policy "owner sets roles" on public.members for update to authenticated
  using((select private.rank())=4 and role<>'owner') with check((select private.rank())=4 and role<>'owner');
create policy "owner reads requests" on public.requests for select to authenticated using((select private.rank())=4);
create policy "members read" on public.places for select to authenticated using((select private.rank())>0);
create policy "editors add" on public.places for insert to authenticated with check((select private.rank())>=3);
create policy "editors change" on public.places for update to authenticated using((select private.rank())>=3) with check((select private.rank())>=3);
create policy "editors delete" on public.places for delete to authenticated using((select private.rank())>=3);
create policy "members read" on public.comments for select to authenticated using((select private.rank())>0);
create policy "comment as yourself" on public.comments for insert to authenticated with check((select private.rank())>=2 and data->>'by'=(select auth.uid())::text);
create policy "delete own, or any as editor" on public.comments for delete to authenticated
  using((select private.rank())>=3 or ((select private.rank())=2 and data->>'by'=(select auth.uid())::text));
create policy "members read" on public.scores for select to authenticated using((select private.rank())>0);
create policy "rate as yourself" on public.scores for insert to authenticated with check((select private.rank())>=2 and id=(select auth.uid()));
create policy "change own ratings" on public.scores for update to authenticated using((select private.rank())>=2 and id=(select auth.uid())) with check((select private.rank())>=2 and id=(select auth.uid()));

alter publication supabase_realtime add table public.members,public.places,public.comments,public.scores;

-- Photos: a row per photo, and the picture itself in a private bucket at <member id>/<photo id>.jpg
create table public.photos(id text primary key check(id ~ '^[a-z0-9]{1,64}$'), data jsonb not null check(jsonb_typeof(data)='object' and pg_column_size(data)<2000 and data ? 'place'));
alter table public.photos enable row level security;
revoke all on public.photos from anon,authenticated;
grant select,insert,delete on public.photos to authenticated;
create policy "members read" on public.photos for select to authenticated using((select private.rank())>0);
create policy "add as yourself" on public.photos for insert to authenticated with check((select private.rank())>=2 and data->>'by'=(select auth.uid())::text);
create policy "delete own, or any as editor" on public.photos for delete to authenticated
  using((select private.rank())>=3 or ((select private.rank())=2 and data->>'by'=(select auth.uid())::text));
alter publication supabase_realtime add table public.photos;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('photos','photos',false,3145728,array['image/jpeg']);
create policy "members see photos" on storage.objects for select to authenticated using(bucket_id='photos' and (select private.rank())>0);
create policy "members add photos to their own folder" on storage.objects for insert to authenticated
  with check(bucket_id='photos' and (select private.rank())>=2 and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "delete own photos, or any as editor" on storage.objects for delete to authenticated
  using(bucket_id='photos' and ((select private.rank())>=3 or ((select private.rank())=2 and (storage.foldername(name))[1]=(select auth.uid())::text)));
