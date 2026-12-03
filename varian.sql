-- Jalankan sekali di Supabase SQL Editor
alter table public.varian_jual
  add column if not exists biaya_tambahan numeric not null default 0;
