-- Meu Amor - Couple App Schema, RLS Policies, Storage & Realtime

-- 1. Couple Members (caps membership to exactly 2 accounts: 'ele' and 'ela')
create table if not exists public.couple_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  partner_key text not null unique check (partner_key in ('ele', 'ela')),
  display_name text not null,
  created_at timestamptz not null default now()
);

alter table public.couple_members enable row level security;

drop policy if exists "couple_members_select_own" on public.couple_members;
create policy "couple_members_select_own"
  on public.couple_members for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "couple_members_insert_own" on public.couple_members;
create policy "couple_members_insert_own"
  on public.couple_members for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "couple_members_update_own" on public.couple_members;
create policy "couple_members_update_own"
  on public.couple_members for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 2. Measurements & Style Profile ('ela' and 'ele')
create table if not exists public.couple_measurements (
  id text primary key check (id in ('ela', 'ele')),
  display_name text not null default '',
  top_size text not null default '',
  jacket_size text not null default '',
  bottom_size text not null default '',
  shorts_size text not null default '',
  dress_or_shirt_size text not null default '',
  shoe_size text not null default '',
  flipflop_size text not null default '',
  shoe_notes text not null default '',
  ring_size text not null default '',
  height_cm smallint,
  shoulder_cm smallint,
  bust_chest_cm smallint,
  waist_cm smallint,
  hip_cm smallint,
  wrist_cm numeric(4,1),
  foot_cm numeric(4,1),
  jewelry_metal text not null default '',
  fav_colors text not null default '',
  avoid_colors text not null default '',
  fav_perfumes text not null default '',
  fav_brands text not null default '',
  extra_notes text not null default '',
  wishlist jsonb not null default '[]'::jsonb,
  avatar_path text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create index if not exists couple_measurements_updated_by_idx
  on public.couple_measurements (updated_by);

insert into public.couple_measurements (id, display_name)
values ('ela', 'Ela'), ('ele', 'Ele')
on conflict (id) do nothing;

alter table public.couple_measurements enable row level security;

drop policy if exists "couple_measurements_select" on public.couple_measurements;
create policy "couple_measurements_select"
  on public.couple_measurements for select
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "couple_measurements_insert" on public.couple_measurements;
create policy "couple_measurements_insert"
  on public.couple_measurements for insert
  to authenticated
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "couple_measurements_update" on public.couple_measurements;
create policy "couple_measurements_update"
  on public.couple_measurements for update
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "couple_measurements_delete" on public.couple_measurements;
create policy "couple_measurements_delete"
  on public.couple_measurements for delete
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

-- 3. Long-distance Meetups Planner
create table if not exists public.meetups (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  start_date date not null,
  end_date date,
  city text not null default '',
  traveler text not null default 'nos' check (traveler in ('ele', 'ela', 'nos')),
  notes text not null default '',
  is_completed boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meetups_start_date_idx on public.meetups (start_date);
create index if not exists meetups_created_by_idx on public.meetups (created_by);

alter table public.meetups enable row level security;

drop policy if exists "meetups_select" on public.meetups;
create policy "meetups_select"
  on public.meetups for select
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "meetups_insert" on public.meetups;
create policy "meetups_insert"
  on public.meetups for insert
  to authenticated
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "meetups_update" on public.meetups;
create policy "meetups_update"
  on public.meetups for update
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "meetups_delete" on public.meetups;
create policy "meetups_delete"
  on public.meetups for delete
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

-- 4. Meetup Shared Checklists (Plans & Packing)
create table if not exists public.meetup_items (
  id uuid primary key default gen_random_uuid(),
  meetup_id uuid not null references public.meetups(id) on delete cascade,
  category text not null check (category in ('plano', 'mala')),
  text text not null,
  done boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists meetup_items_meetup_id_idx on public.meetup_items (meetup_id);
create index if not exists meetup_items_created_by_idx on public.meetup_items (created_by);

alter table public.meetup_items enable row level security;

drop policy if exists "meetup_items_select" on public.meetup_items;
create policy "meetup_items_select"
  on public.meetup_items for select
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "meetup_items_insert" on public.meetup_items;
create policy "meetup_items_insert"
  on public.meetup_items for insert
  to authenticated
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "meetup_items_update" on public.meetup_items;
create policy "meetup_items_update"
  on public.meetup_items for update
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "meetup_items_delete" on public.meetup_items;
create policy "meetup_items_delete"
  on public.meetup_items for delete
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

-- 5. A-Z Gift Challenge Showcase (separate 26-letter alphabets for 'ele' and 'ela')
create table if not exists public.az_gifts (
  owner_key text not null default 'ele' check (owner_key in ('ele', 'ela')),
  letter char(1) not null check (letter ~ '^[A-Z]$'),
  gift_name text not null default '',
  given_by text check (given_by in ('ele', 'ela')),
  given_date date,
  memory_note text not null default '',
  photo_path text,
  is_completed boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (owner_key, letter)
);

create index if not exists az_gifts_updated_by_idx on public.az_gifts (updated_by);

insert into public.az_gifts (owner_key, letter)
select owner, chr(n)
from unnest(array['ele', 'ela']) as owner
cross join generate_series(65, 90) as n
on conflict (owner_key, letter) do nothing;

alter table public.az_gifts enable row level security;

drop policy if exists "az_gifts_select" on public.az_gifts;
create policy "az_gifts_select"
  on public.az_gifts for select
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "az_gifts_insert" on public.az_gifts;
create policy "az_gifts_insert"
  on public.az_gifts for insert
  to authenticated
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "az_gifts_update" on public.az_gifts;
create policy "az_gifts_update"
  on public.az_gifts for update
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())))
  with check (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "az_gifts_delete" on public.az_gifts;
create policy "az_gifts_delete"
  on public.az_gifts for delete
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

-- 6. Real-Time Affection Pings ("Tô com Saudade")
create table if not exists public.affection_pings (
  id uuid primary key default gen_random_uuid(),
  sender_key text not null check (sender_key in ('ele', 'ela')),
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('saudade', 'pensei', 'abraco', 'te_amo', 'boa_noite', 'ligar', 'forte', 'custom')),
  message text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists affection_pings_created_at_idx
  on public.affection_pings (created_at desc);
create index if not exists affection_pings_sender_user_id_idx
  on public.affection_pings (sender_user_id);

alter table public.affection_pings enable row level security;

drop policy if exists "affection_pings_select" on public.affection_pings;
create policy "affection_pings_select"
  on public.affection_pings for select
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

drop policy if exists "affection_pings_insert" on public.affection_pings;
create policy "affection_pings_insert"
  on public.affection_pings for insert
  to authenticated
  with check (
    sender_user_id = (select auth.uid())
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  );

drop policy if exists "affection_pings_delete" on public.affection_pings;
create policy "affection_pings_delete"
  on public.affection_pings for delete
  to authenticated
  using (exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid())));

-- 6b. Web Push Subscriptions per device & partner
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  partner_key text not null check (partner_key in ('ele', 'ela')),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx
  on public.push_subscriptions (user_id);
create index if not exists push_subscriptions_partner_key_idx
  on public.push_subscriptions (partner_key);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select" on public.push_subscriptions;
create policy "push_subscriptions_select"
  on public.push_subscriptions for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  );

drop policy if exists "push_subscriptions_insert" on public.push_subscriptions;
create policy "push_subscriptions_insert"
  on public.push_subscriptions for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.couple_members cm
      where cm.user_id = (select auth.uid())
        and cm.partner_key = push_subscriptions.partner_key
    )
  );

drop policy if exists "push_subscriptions_update" on public.push_subscriptions;
create policy "push_subscriptions_update"
  on public.push_subscriptions for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.couple_members cm
      where cm.user_id = (select auth.uid())
        and cm.partner_key = push_subscriptions.partner_key
    )
  );

drop policy if exists "push_subscriptions_delete" on public.push_subscriptions;
create policy "push_subscriptions_delete"
  on public.push_subscriptions for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- 6c. Private VAPID keypair (accessible only by service_role / Edge Functions)
create table if not exists public.web_push_vapid (
  id smallint primary key default 1 check (id = 1),
  subject text not null,
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);

alter table public.web_push_vapid enable row level security;

drop policy if exists "web_push_vapid_service_role_only" on public.web_push_vapid;
create policy "web_push_vapid_service_role_only"
  on public.web_push_vapid for all
  to service_role
  using (true)
  with check (true);

-- 7. Grants (revoke from anon, allow authenticated governed by RLS)
revoke all on public.couple_members, public.couple_measurements, public.meetups, public.meetup_items, public.az_gifts, public.affection_pings, public.push_subscriptions from anon;
grant select, insert, update, delete on public.couple_members, public.couple_measurements, public.meetups, public.meetup_items, public.az_gifts, public.affection_pings, public.push_subscriptions to authenticated;
revoke all on public.web_push_vapid from public, anon, authenticated;
grant all on public.web_push_vapid to service_role;

-- 8. Realtime Publication
do $$
declare
  tbl text;
  tables_list text[] := array[
    'couple_measurements',
    'meetups',
    'meetup_items',
    'az_gifts',
    'affection_pings'
  ];
begin
  foreach tbl in array tables_list loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

-- 9. Private Storage Bucket for A-Z Gift Photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'couple-media',
  'couple-media',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "couple_media_select" on storage.objects;
create policy "couple_media_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'couple-media'
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  );

drop policy if exists "couple_media_insert" on storage.objects;
create policy "couple_media_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'couple-media'
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  );

drop policy if exists "couple_media_update" on storage.objects;
create policy "couple_media_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'couple-media'
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  )
  with check (
    bucket_id = 'couple-media'
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  );

drop policy if exists "couple_media_delete" on storage.objects;
create policy "couple_media_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'couple-media'
    and exists (select 1 from public.couple_members cm where cm.user_id = (select auth.uid()))
  );
