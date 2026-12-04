-- KUNCI DATABASE: hanya akun pemilik yang boleh membaca dan mengubah data.
-- Urutan: perbaikan.sql -> penyesuaian.sql -> keamanan.sql
-- 1) Buat dulu akunmu di Authentication > Users.
-- 2) Ganti GANTI_EMAIL_KAMU di bawah dengan email akun itu, lalu Run.
do $$
declare
  v_email text := 'GANTI_EMAIL_KAMU';
  v_uid uuid;
  t text;
  p record;
begin
  select id into v_uid from auth.users where lower(email) = lower(v_email);
  if v_uid is null then
    raise exception 'Akun dengan email % belum ada', v_email;
  end if;

  foreach t in array array['stok', 'stok_masuk', 'penjualan', 'penjualan_item',
    'hpp_ledger', 'varian_jual', 'penyesuaian_stok', 'penjualan_lama', 'penjualan_backup']
  loop
    continue when to_regclass('public.' || t) is null;
    execute format('alter table public.%I enable row level security', t);

    for p in select policyname from pg_policies
             where schemaname = 'public' and tablename = t
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;

    execute format('revoke all on public.%I from anon', t);

    -- Tabel lama tidak dipakai aplikasi: ditutup total
    continue when t in ('penjualan_lama', 'penjualan_backup');

    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy hanya_pemilik on public.%I for all to authenticated
         using ((select auth.uid()) = %L::uuid)
         with check ((select auth.uid()) = %L::uuid)', t, v_uid, v_uid);
  end loop;
end $$;

notify pgrst, 'reload schema';
