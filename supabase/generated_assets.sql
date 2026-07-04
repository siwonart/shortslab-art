create extension if not exists "pgcrypto";

create table if not exists public.shortslab_generated_assets (
  id uuid primary key default gen_random_uuid(),
  user_id text,
  email text,
  device_id text,
  type text not null check (type in ('image', 'video')),
  model text,
  prompt text,
  input_image_url text,
  result_url text,
  thumbnail_url text,
  status text not null default 'pending' check (status in ('pending', 'running', 'succeeded', 'failed')),
  task_id text,
  credits_used numeric not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shortslab_generated_assets_email_created_idx
  on public.shortslab_generated_assets (email, created_at desc);

create index if not exists shortslab_generated_assets_device_created_idx
  on public.shortslab_generated_assets (device_id, created_at desc);

create index if not exists shortslab_generated_assets_task_idx
  on public.shortslab_generated_assets (task_id);

insert into storage.buckets (id, name, public)
values ('shortslab-generated-assets', 'shortslab-generated-assets', true)
on conflict (id) do update set public = excluded.public;
