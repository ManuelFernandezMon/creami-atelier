-- Creami Atelier — Esquema de base de datos para Supabase (Plan Gratuito)
-- Copia y pega este script en el SQL Editor de tu proyecto en https://supabase.com

create table if not exists public.creami_recipes (
  id text primary key,
  sync_code text not null default 'default',
  title text not null,
  subtitle text,
  program text not null,
  spin_mode text not null default 'Full',
  freeze_hours integer not null default 24,
  respin_count integer not null default 1,
  respin_liquid text,
  servings integer not null default 2,
  ingredients jsonb not null default '[]'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  macros jsonb not null default '{}'::jsonb,
  tags jsonb not null default '[]'::jsonb,
  rating integer not null default 0,
  is_favorite boolean not null default false,
  notes text,
  image_url text,
  source text not null default 'user',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_creami_recipes_sync_code
  on public.creami_recipes (sync_code);

-- Habilita Row Level Security (RLS)
alter table public.creami_recipes enable row level security;

-- Política abierta por sync_code para sincronización sencilla entre celular y PC sin login complejo
-- (Puedes restringirla con auth.uid() si luego deseas cuentas individuales)
drop policy if exists "Allow sync_code read/write" on public.creami_recipes;
create policy "Allow sync_code read/write"
  on public.creami_recipes
  for all
  using (true)
  with check (true);
