-- Jalankan seluruh isi file ini sekali di Supabase SQL Editor.
-- Aman dijalankan ulang. Tidak menghapus data.

alter table public.varian_jual
  add column if not exists biaya_tambahan numeric not null default 0;
-- HPP bahan saja (tanpa biaya tambahan varian), dipakai saat batal jual
alter table public.penjualan_item
  add column if not exists hpp_bahan numeric;

create or replace function public.simpan_stok(
  p_nama text, p_harga_beli numeric, p_harga_jual numeric,
  p_jumlah int, p_tanggal date
) returns jsonb language plpgsql set search_path = public as $$
declare
  b stok%rowtype;
  v_sisa int;
  v_nilai numeric;
  v_hpp numeric;
  v_masuk_id bigint;
  v_baru boolean := false;
begin
  if coalesce(trim(p_nama), '') = '' or p_harga_beli is null or p_harga_beli <= 0
     or p_harga_jual is null or p_harga_jual <= 0
     or p_jumlah is null or p_jumlah <= 0 or p_tanggal is null then
    raise exception 'Data stok tidak lengkap atau tidak valid';
  end if;

  perform pg_advisory_xact_lock(hashtext('stok:' || lower(trim(p_nama))));
  select * into b from stok where lower(nama) = lower(trim(p_nama))
    order by id limit 1 for update;

  if found then
    v_sisa := b.stok_awal - b.stok_terjual;
    v_nilai := v_sisa * b.harga_beli + p_jumlah * p_harga_beli;
    v_hpp := v_nilai / (v_sisa + p_jumlah);
    update stok set stok_awal = stok_awal + p_jumlah, harga_beli = v_hpp,
      harga_jual = p_harga_jual, nilai_stok = v_nilai, tanggal_update = p_tanggal
      where id = b.id;
    if not found then raise exception 'Tidak diizinkan mengubah stok (cek RLS)'; end if;
  else
    v_baru := true;
    v_hpp := p_harga_beli;
    insert into stok (nama, harga_beli, harga_jual, stok_awal, stok_terjual,
                      nilai_stok, tanggal_masuk, tanggal_update)
    values (trim(p_nama), v_hpp, p_harga_jual, p_jumlah, 0,
            p_jumlah * p_harga_beli, p_tanggal, p_tanggal)
    returning * into b;
  end if;

  insert into stok_masuk (barang_id, nama_barang, jumlah, harga_beli, harga_jual, tanggal)
  values (b.id, b.nama, p_jumlah, p_harga_beli, p_harga_jual, p_tanggal)
  returning id into v_masuk_id;

  insert into hpp_ledger (tipe, referensi_id, referensi_tipe, keterangan, jumlah, tanggal)
  values ('keluar', v_masuk_id, 'stok_masuk',
          format('Kulakan %s x%s', b.nama, p_jumlah), p_jumlah * p_harga_beli, p_tanggal);

  return jsonb_build_object('baru', v_baru, 'hpp', v_hpp);
end $$;

-- p_items: [{"barang_id":1,"varian_id":null,"jumlah":2}, ...]
create or replace function public.simpan_penjualan(p_tanggal date, p_items jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  it record;
  b stok%rowtype;
  vr varian_jual%rowtype;
  v_id bigint;
  v_kode text;
  v_nomor int;
  v_nama text;
  v_jual numeric;
  v_hpp numeric;
  t_omzet numeric := 0;
  t_hpp numeric := 0;
  t_item int := 0;
begin
  if p_tanggal is null or p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang atau tanggal kosong';
  end if;

  perform pg_advisory_xact_lock(hashtext('nota:' || p_tanggal::text));
  select coalesce(max(substring(kode_nota from '(\d+)$')::int), 0) + 1 into v_nomor
    from penjualan where tanggal = p_tanggal;
  v_kode := 'TRX-' || to_char(p_tanggal, 'YYYYMMDD') || '-' ||
            case when v_nomor < 1000 then lpad(v_nomor::text, 3, '0') else v_nomor::text end;

  insert into penjualan (kode_nota, tanggal, total_omzet, total_hpp, total_laba, jumlah_item)
  values (v_kode, p_tanggal, 0, 0, 0, 0) returning id into v_id;

  for it in
    select * from jsonb_to_recordset(p_items)
      as x(barang_id bigint, varian_id bigint, jumlah int)
    order by barang_id
  loop
    if it.jumlah is null or it.jumlah <= 0 then raise exception 'Jumlah tidak valid'; end if;

    select * into b from stok where id = it.barang_id for update;
    if not found then raise exception 'Barang di keranjang sudah tidak ada'; end if;
    if it.jumlah > b.stok_awal - b.stok_terjual then
      raise exception 'Stok % tidak cukup, sisa %', b.nama, b.stok_awal - b.stok_terjual;
    end if;

    if it.varian_id is not null then
      select * into vr from varian_jual where id = it.varian_id and barang_id = b.id;
      if not found then raise exception 'Varian % sudah tidak ada', b.nama; end if;
      v_nama := b.nama || ' - ' || vr.nama_varian;
      v_jual := vr.harga_jual;
      v_hpp := b.harga_beli + vr.biaya_tambahan;
    else
      if exists (select 1 from varian_jual where barang_id = b.id) then
        raise exception 'Pilih varian untuk %', b.nama;
      end if;
      v_nama := b.nama;
      v_jual := b.harga_jual;
      v_hpp := b.harga_beli;
    end if;

    insert into penjualan_item (penjualan_id, barang_id, nama_barang, jumlah, harga_jual,
      harga_beli, hpp_bahan, subtotal_omzet, subtotal_hpp, subtotal_laba)
    values (v_id, b.id, v_nama, it.jumlah, v_jual, v_hpp, b.harga_beli,
      it.jumlah * v_jual, it.jumlah * v_hpp, it.jumlah * (v_jual - v_hpp));

    update stok set stok_terjual = stok_terjual + it.jumlah,
      nilai_stok = (stok_awal - stok_terjual - it.jumlah) * harga_beli
      where id = b.id;
    if not found then raise exception 'Tidak diizinkan mengubah stok (cek RLS)'; end if;

    insert into hpp_ledger (tipe, referensi_id, referensi_tipe, keterangan, jumlah, tanggal)
    values ('masuk', v_id, 'penjualan', format('Jual %s x%s', v_nama, it.jumlah),
            it.jumlah * v_hpp, p_tanggal);

    t_omzet := t_omzet + it.jumlah * v_jual;
    t_hpp := t_hpp + it.jumlah * v_hpp;
    t_item := t_item + it.jumlah;
  end loop;

  update penjualan set total_omzet = t_omzet, total_hpp = t_hpp,
    total_laba = t_omzet - t_hpp, jumlah_item = t_item where id = v_id;
  if not found then raise exception 'Tidak diizinkan mengubah penjualan (cek RLS)'; end if;

  return jsonb_build_object('kode_nota', v_kode, 'total_omzet', t_omzet);
end $$;

create or replace function public.hapus_penjualan(p_id bigint)
returns void language plpgsql set search_path = public as $$
declare
  it record;
  b stok%rowtype;
  v_sisa int;
  v_nilai numeric;
begin
  perform 1 from penjualan where id = p_id for update;
  if not found then raise exception 'Transaksi tidak ditemukan'; end if;

  -- Barang kembali dengan HPP saat dijual, lalu dirata-ratakan lagi
  for it in
    select barang_id, sum(jumlah)::int as jumlah,
           sum(jumlah * coalesce(hpp_bahan, harga_beli)) as nilai
    from penjualan_item where penjualan_id = p_id and barang_id is not null
    group by barang_id order by barang_id
  loop
    select * into b from stok where id = it.barang_id for update;
    continue when not found;
    v_sisa := b.stok_awal - b.stok_terjual;
    v_nilai := v_sisa * b.harga_beli + it.nilai;
    update stok set stok_terjual = greatest(stok_terjual - it.jumlah, 0),
      harga_beli = v_nilai / (v_sisa + it.jumlah), nilai_stok = v_nilai
      where id = b.id;
    if not found then raise exception 'Tidak diizinkan mengubah stok (cek RLS)'; end if;
  end loop;

  delete from hpp_ledger where referensi_tipe = 'penjualan' and referensi_id = p_id;
  delete from penjualan_item where penjualan_id = p_id;
  delete from penjualan where id = p_id;
  if not found then raise exception 'Tidak diizinkan menghapus transaksi (cek RLS)'; end if;
end $$;

create or replace function public.hapus_stok_masuk(p_id bigint)
returns void language plpgsql set search_path = public as $$
declare
  m stok_masuk%rowtype;
  b stok%rowtype;
  ev record;
  q int := 0;
  v_hpp numeric := 0;
  v_sisa int;
begin
  select * into m from stok_masuk where id = p_id for update;
  if not found then raise exception 'Riwayat tidak ditemukan'; end if;

  select * into b from stok where id = m.barang_id for update;
  if found then
    v_sisa := b.stok_awal - b.stok_terjual - m.jumlah;
    if v_sisa < 0 then
      raise exception 'Tidak bisa dihapus: kulakan % pcs, sisa stok tinggal % pcs',
        m.jumlah, b.stok_awal - b.stok_terjual;
    end if;
  elsif exists (select 1 from penjualan_item
                where barang_id = m.barang_id or lower(nama_barang) = lower(m.nama_barang)) then
    raise exception 'Tidak bisa dihapus: barang ini pernah terjual, riwayat modalnya harus disimpan';
  end if;

  delete from hpp_ledger where referensi_tipe = 'stok_masuk' and referensi_id = p_id;
  delete from stok_masuk where id = p_id;
  if not found then raise exception 'Tidak diizinkan menghapus riwayat (cek RLS)'; end if;

  if b.id is null then return; end if;

  -- Hitung ulang HPP rata-rata seolah kulakan yang dihapus tidak pernah ada
  for ev in
    select created_at, 1 as jenis, id, jumlah, harga_beli
      from stok_masuk where barang_id = b.id
    union all
    select p.created_at, 2, i.id, i.jumlah, null
      from penjualan_item i join penjualan p on p.id = i.penjualan_id
      where i.barang_id = b.id
    order by 1, 2, 3
  loop
    if ev.jenis = 1 then
      v_hpp := (q * v_hpp + ev.jumlah * ev.harga_beli) / (q + ev.jumlah);
      q := q + ev.jumlah;
    else
      q := greatest(q - ev.jumlah, 0);
    end if;
  end loop;

  update stok set stok_awal = stok_awal - m.jumlah, harga_beli = v_hpp,
    nilai_stok = v_sisa * v_hpp where id = b.id;
  if not found then raise exception 'Tidak diizinkan mengubah stok (cek RLS)'; end if;
end $$;

-- Supaya API Supabase langsung mengenali fungsi baru
notify pgrst, 'reload schema';
