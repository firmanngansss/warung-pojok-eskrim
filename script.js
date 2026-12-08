// ==================== STATE ====================
let dataStok = [];
let dataVarian = [];
let dataPenyesuaian = [];
let dataPenjualan = [];
let keranjang = [];
let dataStokMasuk = [];
let dataHppLedger = [];
let saldoHpp = 0;

// ==================== TANGGAL HARI INI ====================
function getTodayLocal() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60 * 1000);
  return local.toISOString().split("T")[0];
}

let today = getTodayLocal();

// ==================== UTILITIES ====================
function formatRupiah(angka) {
  return "Rp " + Math.round(angka).toLocaleString("id-ID");
}

function escapeHtml(str) {
  return String(str).replace(
    /[&<>"']/g,
    (m) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[m],
  );
}

function showAlert(message, type = "success") {
  const alertEl =
    type === "success"
      ? document.getElementById("alertSuccess")
      : document.getElementById("alertError");
  alertEl.textContent = message;
  alertEl.classList.add("show");
  setTimeout(() => alertEl.classList.remove("show"), 3000);
}

function formatTanggal(tanggal) {
  const [y, m, d] = tanggal.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// ==================== HITUNG SALDO HPP ====================
function hitungSaldoHpp() {
  let masuk = 0;
  let keluar = 0;

  dataHppLedger.forEach((h) => {
    if (h.tipe === "masuk" || h.tipe === "manual_masuk") {
      masuk += Number(h.jumlah);
    } else {
      keluar += Number(h.jumlah);
    }
  });

  saldoHpp = masuk - keluar;
  return { masuk, keluar, saldo: saldoHpp };
}

// ==================== LOAD DATA DARI SUPABASE ====================
// Supabase membatasi jumlah baris per query, jadi diambil bertahap sampai habis
async function ambilSemua(buatQuery) {
  const semua = [];
  while (true) {
    const { data, error } = await buatQuery().range(
      semua.length,
      semua.length + 999,
    );
    if (error) return { data: null, error };
    if (!data || data.length === 0) return { data: semua, error: null };
    semua.push(...data);
  }
}

async function loadDataFromSupabase() {
  try {
    // Load stok
    const { data: stokData, error: errStok } = await ambilSemua(() =>
      supabaseClient
        .from("stok")
        .select("*")
        .order("nama", { ascending: true })
        .order("id", { ascending: true }),
    );

    if (errStok) throw errStok;

    // Load penjualan + items (relasi)
    const { data: jualData, error: errJual } = await ambilSemua(() =>
      supabaseClient
        .from("penjualan")
        .select("*, penjualan_item(*)")
        .order("tanggal", { ascending: false })
        .order("id", { ascending: false }),
    );

    if (errJual) throw errJual;

    // Load stok masuk (history)
    const { data: masukData, error: errMasuk } = await ambilSemua(() =>
      supabaseClient
        .from("stok_masuk")
        .select("*")
        .order("tanggal", { ascending: false })
        .order("id", { ascending: false }),
    );

    if (errMasuk) throw errMasuk;

    dataStokMasuk = (masukData || []).map((m) => ({
      id: m.id,
      barangId: m.barang_id,
      namaBarang: m.nama_barang,
      jumlah: m.jumlah,
      hargaBeli: m.harga_beli,
      hargaJual: m.harga_jual,
      tanggal: m.tanggal,
    }));

    dataStok = (stokData || []).map((s) => ({
      id: s.id,
      nama: s.nama,
      hargaBeli: s.harga_beli,
      hargaJual: s.harga_jual,
      stokAwal: s.stok_awal,
      stokTerjual: s.stok_terjual,
      nilaiStok: s.nilai_stok || 0,
      tanggalMasuk: s.tanggal_masuk,
      tanggalUpdate: s.tanggal_update,
    }));

    dataPenjualan = (jualData || []).map((p) => ({
      id: p.id,
      kodeNota: p.kode_nota,
      tanggal: p.tanggal,
      totalOmzet: p.total_omzet,
      totalHpp: p.total_hpp,
      totalLaba: p.total_laba,
      jumlahItem: p.jumlah_item,
      items: (p.penjualan_item || []).map((i) => ({
        id: i.id,
        barangId: i.barang_id,
        namaBarang: i.nama_barang,
        jumlah: i.jumlah,
        hargaJual: i.harga_jual,
        hargaBeli: i.harga_beli,
        subtotalOmzet: i.subtotal_omzet,
        subtotalHpp: i.subtotal_hpp,
        subtotalLaba: i.subtotal_laba,
      })),
    }));

    // Load HPP ledger
    const { data: hppData, error: errHpp } = await ambilSemua(() =>
      supabaseClient
        .from("hpp_ledger")
        .select("*")
        .order("tanggal", { ascending: false })
        .order("id", { ascending: false }),
    );

    if (errHpp) throw errHpp;

    dataHppLedger = (hppData || []).map((h) => ({
      id: h.id,
      tipe: h.tipe,
      referensiId: h.referensi_id,
      referensiTipe: h.referensi_tipe,
      keterangan: h.keterangan,
      jumlah: h.jumlah,
      tanggal: h.tanggal,
    }));

    // Load varian jual (kalau gagal, aplikasi tetap jalan tanpa varian)
    const { data: varianData, error: errVarian } = await ambilSemua(() =>
      supabaseClient
        .from("varian_jual")
        .select("*")
        .order("urutan", { ascending: true })
        .order("id", { ascending: true }),
    );

    if (errVarian) console.warn("Gagal memuat varian:", errVarian);

    dataVarian = (varianData || []).map((v) => ({
      id: v.id,
      barangId: v.barang_id,
      nama: v.nama_varian,
      hargaJual: Number(v.harga_jual),
      biayaTambahan: Number(v.biaya_tambahan || 0),
      urutan: v.urutan || 0,
    }));

    // Load penyesuaian stok (gagal kalau penyesuaian.sql belum dijalankan)
    const { data: sesuaiData, error: errSesuai } = await ambilSemua(() =>
      supabaseClient
        .from("penyesuaian_stok")
        .select("*")
        .order("tanggal", { ascending: false })
        .order("id", { ascending: false }),
    );

    if (errSesuai) console.warn("Gagal memuat penyesuaian:", errSesuai);

    dataPenyesuaian = (sesuaiData || []).map((a) => ({
      id: a.id,
      namaBarang: a.nama_barang,
      jenis: a.jenis,
      jumlah: a.jumlah,
      nilai: Number(a.nilai),
      catatan: a.catatan || "",
      tanggal: a.tanggal,
    }));

    hitungSaldoHpp();

    renderAll();
  } catch (err) {
    console.error("Error load data:", err);
    showAlert("Gagal memuat data dari server!", "error");
  }
}

// ==================== SIMPAN STOK ====================
let sedangMenyimpanStok = false;

async function simpanStok(nama, hargaBeli, hargaJual, jumlah, tanggal) {
  if (sedangMenyimpanStok) return;

  const tombol = document.querySelector('#formStok button[type="submit"]');
  sedangMenyimpanStok = true;
  if (tombol) tombol.disabled = true;

  try {
    const { data, error } = await supabaseClient.rpc("simpan_stok", {
      p_nama: nama,
      p_harga_beli: hargaBeli,
      p_harga_jual: hargaJual,
      p_jumlah: jumlah,
      p_tanggal: tanggal,
    });

    if (error) throw error;

    showAlert(
      data.baru
        ? `Barang "${nama}" berhasil ditambahkan!`
        : `Stok "${nama}" +${jumlah} pcs!\nHPP Average baru: ${formatRupiah(data.hpp)}`,
    );

    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error simpan stok:", err);
    showAlert(`Gagal menyimpan stok: ${err.message}`, "error");
  } finally {
    sedangMenyimpanStok = false;
    if (tombol) tombol.disabled = false;
  }
}

// ==================== HAPUS STOK ====================
async function hapusStok(id) {
  if (
    !confirm(
      "Yakin ingin menghapus barang ini dari daftar stok?\n\n" +
        "✅ Riwayat stok masuk & penjualan TETAP tersimpan sebagai arsip laporan.",
    )
  )
    return;

  try {
    const { error: errVarian } = await supabaseClient
      .from("varian_jual")
      .delete()
      .eq("barang_id", id);

    if (errVarian) throw errVarian;

    const { error } = await supabaseClient.from("stok").delete().eq("id", id);

    if (error) throw error;
    showAlert("Barang berhasil dihapus dari daftar!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error hapus stok:", err);
    showAlert("Gagal menghapus barang!", "error");
  }
}

// ==================== KERANJANG ====================
function tambahKeKeranjang(barangId, jumlah, varianId) {
  const barang = dataStok.find((b) => b.id === barangId);
  if (!barang) {
    showAlert("Barang tidak ditemukan!", "error");
    return;
  }

  const daftarVarian = dataVarian.filter((v) => v.barangId === barangId);
  const varian = daftarVarian.find((v) => v.id === varianId);
  if (daftarVarian.length > 0 && !varian) {
    showAlert("Pilih varian dulu!", "error");
    return;
  }

  // Semua varian memakai stok yang sama
  const sisaStok = barang.stokAwal - barang.stokTerjual;
  const diKeranjang = jumlahPerBarang(keranjang).get(barangId) || 0;

  if (diKeranjang + jumlah > sisaStok) {
    showAlert(
      `Stok tidak cukup! Sisa: ${sisaStok} pcs (sudah di keranjang: ${diKeranjang})`,
      "error",
    );
    return;
  }

  const kunci = `${barangId}-${varian ? varian.id : 0}`;
  const nama = varian ? `${barang.nama} - ${varian.nama}` : barang.nama;
  const hargaJual = varian ? varian.hargaJual : barang.hargaJual;
  // HPP per porsi = HPP rata-rata bahan + biaya tambahan varian
  const hargaBeli =
    Number(barang.hargaBeli) + (varian ? varian.biayaTambahan : 0);

  let baris = keranjang.find((k) => k.kunci === kunci);
  if (!baris) {
    baris = { kunci, barangId, varianId: varian ? varian.id : null, namaBarang: nama, jumlah: 0, hargaJual, hargaBeli };
    keranjang.push(baris);
  }
  baris.jumlah += jumlah;
  baris.subtotalOmzet = baris.jumlah * baris.hargaJual;
  baris.subtotalHpp = baris.jumlah * baris.hargaBeli;
  baris.subtotalLaba = baris.subtotalOmzet - baris.subtotalHpp;

  renderKeranjang();
  showAlert(`${nama} x${jumlah} ditambahkan ke keranjang`, "success");
}

// Total jumlah per barang (beberapa varian bisa memakai barang yang sama)
function jumlahPerBarang(items) {
  const total = new Map();
  items.forEach((i) => {
    if (!i.barangId) return;
    total.set(i.barangId, (total.get(i.barangId) || 0) + i.jumlah);
  });
  return total;
}

function hapusDariKeranjang(kunci) {
  keranjang = keranjang.filter((k) => k.kunci !== kunci);
  renderKeranjang();
}

function kosongkanKeranjang() {
  if (keranjang.length === 0) return;
  if (!confirm("Yakin kosongkan keranjang?")) return;
  keranjang = [];
  renderKeranjang();
}

function renderKeranjang() {
  const container = document.getElementById("keranjangContainer");
  const daftar = document.getElementById("daftarKeranjang");
  const countEl = document.getElementById("keranjangCount");

  renderKartuBarang(); // perbarui tanda jumlah di kartu

  if (keranjang.length === 0) {
    container.style.display = "none";
    return;
  }

  container.style.display = "block";
  countEl.textContent = keranjang.reduce((s, k) => s + k.jumlah, 0);

  daftar.innerHTML = keranjang
    .map(
      (k) => `
        <div class="item-keranjang">
            <div class="item-info">
                <strong>${escapeHtml(k.namaBarang)}</strong>
                <small>${k.jumlah} × ${formatRupiah(k.hargaJual)}</small>
            </div>
            <span>${formatRupiah(k.subtotalOmzet)}</span>
            <button type="button" class="hapus-item" aria-label="Hapus ${escapeHtml(k.namaBarang)}" onclick="hapusDariKeranjang('${k.kunci}')">✖</button>
        </div>
    `,
    )
    .join("");

  const totalOmzet = keranjang.reduce((s, k) => s + k.subtotalOmzet, 0);
  const totalHpp = keranjang.reduce((s, k) => s + k.subtotalHpp, 0);
  const totalLaba = totalOmzet - totalHpp;

  document.getElementById("kTotalOmzet").textContent = formatRupiah(totalOmzet);
  document.getElementById("kTotalHpp").textContent = formatRupiah(totalHpp);
  const labaEl = document.getElementById("kTotalLaba");
  labaEl.textContent = formatRupiah(totalLaba);
  labaEl.className = totalLaba >= 0 ? "profit-positive" : "profit-negative";
}

// ==================== SIMPAN TRANSAKSI (MULTI-ITEM) ====================
let sedangMenyimpan = false;

async function simpanTransaksi() {
  if (sedangMenyimpan) return;

  if (keranjang.length === 0) {
    showAlert("Keranjang masih kosong!", "error");
    return;
  }

  const tanggal = document.getElementById("tanggalJual").value;
  if (!tanggal) {
    showAlert("Tanggal transaksi belum diisi!", "error");
    return;
  }

  const tombol = document.querySelector('button[onclick="simpanTransaksi()"]');
  sedangMenyimpan = true;
  if (tombol) tombol.disabled = true;

  try {
    // Harga, HPP, stok, dan nomor nota dihitung database dalam satu paket
    const { data, error } = await supabaseClient.rpc("simpan_penjualan", {
      p_tanggal: tanggal,
      p_items: keranjang.map((k) => ({
        barang_id: k.barangId,
        varian_id: k.varianId,
        jumlah: k.jumlah,
      })),
    });

    if (error) throw error;

    showAlert(
      `Transaksi ${data.kode_nota} berhasil! Total: ${formatRupiah(data.total_omzet)}`,
    );
    keranjang = [];
    renderKeranjang();
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error simpan transaksi:", err);
    showAlert(`Gagal menyimpan transaksi: ${err.message}`, "error");
  } finally {
    sedangMenyimpan = false;
    if (tombol) tombol.disabled = false;
  }
}

// ==================== HAPUS PENJUALAN ====================
async function hapusPenjualan(id) {
  if (!confirm("Yakin hapus transaksi ini? Stok akan dikembalikan.")) return;

  try {
    const { error } = await supabaseClient.rpc("hapus_penjualan", { p_id: id });
    if (error) throw error;

    showAlert("Transaksi berhasil dihapus!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error hapus:", err);
    showAlert(`Gagal menghapus transaksi: ${err.message}`, "error");
  }
}

// ==================== RENDER ====================
function renderAll() {
  renderDashboard();
  renderTabelStok();
  renderTabelStokMasuk();
  renderTabelPenyesuaian();
  renderTabelPenjualan();
  renderTabelLaporan();
  renderHppRealtime(); // ← BARU
  renderTabelHpp(); // ← BARU
  renderKartuBarang();
}

function renderDashboard() {
  const totalOmzet = dataPenjualan.reduce(
    (sum, p) => sum + Number(p.totalOmzet),
    0,
  );
  const totalHpp = dataPenjualan.reduce(
    (sum, p) => sum + Number(p.totalHpp),
    0,
  );
  const totalLaba = totalOmzet - totalHpp;
  const totalStok = dataStok.reduce(
    (sum, item) => sum + (item.stokAwal - item.stokTerjual),
    0,
  );

  const omzetHariIni = dataPenjualan
    .filter((p) => p.tanggal === today)
    .reduce((sum, p) => sum + Number(p.totalOmzet), 0);
  const hppHariIni = dataPenjualan
    .filter((p) => p.tanggal === today)
    .reduce((sum, p) => sum + Number(p.totalHpp), 0);
  const labaHariIni = omzetHariIni - hppHariIni;

  document.getElementById("totalOmzet").textContent = formatRupiah(totalOmzet);
  document.getElementById("totalLaba").textContent = formatRupiah(totalLaba);
  document.getElementById("totalHpp").textContent = formatRupiah(totalHpp);
  document.getElementById("totalStok").textContent = totalStok + " pcs";

  document.getElementById("omzetHariIni").textContent =
    "Hari ini: " + formatRupiah(omzetHariIni);
  document.getElementById("labaHariIni").textContent =
    "Hari ini: " + formatRupiah(labaHariIni);
  document.getElementById("hppHariIni").textContent =
    "Hari ini: " + formatRupiah(hppHariIni);
}

function renderTabelStok() {
  const tbody = document.getElementById("tabelStok");
  const empty = document.getElementById("emptyStok");

  if (dataStok.length === 0) {
    tbody.innerHTML = "";
    empty.style.display = "block";
    return;
  }

  empty.style.display = "none";
  tbody.innerHTML = dataStok
    .map((item) => {
      const sisa = item.stokAwal - item.stokTerjual;
      let status, badgeClass;

      if (sisa <= 0) {
        status = "Habis";
        badgeClass = "badge-danger";
      } else if (sisa <= 5) {
        status = "Menipis";
        badgeClass = "badge-warning";
      } else {
        status = "Tersedia";
        badgeClass = "badge-success";
      }

      return `
    <tr>
        <td><strong>${escapeHtml(item.nama)}</strong></td>
        <td>${formatRupiah(item.hargaBeli)}</td>
        <td>${formatRupiah(item.hargaJual)}</td>
        <td>${item.stokAwal}</td>
        <td>${item.stokTerjual}</td>
        <td><strong>${sisa}</strong></td>
        <td>${formatRupiah(item.nilaiStok || 0)}</td>
        <td><span class="badge ${badgeClass}">${status}</span></td>
        <td>
            <div class="aksi-stok">
              <button class="btn btn-primary btn-small" onclick="bukaModalVarian(${item.id})">Varian (${dataVarian.filter((v) => v.barangId === item.id).length})</button>
              <button class="btn btn-success btn-small" onclick="bukaModalSesuai(${item.id})">Sesuaikan</button>
              <button class="btn btn-danger btn-small" onclick="hapusStok(${item.id})">Hapus</button>
            </div>
        </td>
    </tr>
`;
    })
    .join("");
}

function renderTabelStokMasuk() {
  const tbody = document.getElementById("tabelStokMasuk");
  const empty = document.getElementById("emptyStokMasuk");

  if (!tbody) return;

  if (dataStokMasuk.length === 0) {
    tbody.innerHTML = "";
    empty.style.display = "block";
    return;
  }

  empty.style.display = "none";

  tbody.innerHTML = dataStokMasuk
    .map((m) => {
      const totalBelanja = m.jumlah * m.hargaBeli;
      const barangMasihAda =
        m.barangId && dataStok.some((b) => b.id === m.barangId);

      const tandaHapus = barangMasihAda
        ? ""
        : ' <span style="color:#999; font-size:0.8em; font-style:italic;">(barang dihapus)</span>';

      return `
        <tr>
          <td>${formatTanggal(m.tanggal)}</td>
          <td><strong>${escapeHtml(m.namaBarang)}</strong>${tandaHapus}</td>
          <td>${m.jumlah} pcs</td>
          <td>${formatRupiah(m.hargaBeli)}</td>
          <td>${formatRupiah(m.hargaJual)}</td>
          <td><strong>${formatRupiah(totalBelanja)}</strong></td>
          <td>
            <button class="btn btn-danger btn-small" onclick="hapusStokMasuk(${m.id})">Hapus</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

async function hapusStokMasuk(id) {
  if (!confirm("Yakin hapus riwayat ini? Stok & HPP Average akan disesuaikan."))
    return;

  try {
    // Pengecekan dan hitung ulang HPP dilakukan di database
    const { error } = await supabaseClient.rpc("hapus_stok_masuk", {
      p_id: id,
    });
    if (error) throw error;

    showAlert("Riwayat stok masuk & HPP disesuaikan!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error hapus stok masuk:", err);
    showAlert(`Gagal menghapus riwayat: ${err.message}`, "error");
  }
}

function renderTabelPenjualan() {
  const tbody = document.getElementById("tabelPenjualan");
  const empty = document.getElementById("emptyPenjualan");

  if (dataPenjualan.length === 0) {
    tbody.innerHTML = "";
    empty.style.display = "block";
    return;
  }

  empty.style.display = "none";

  tbody.innerHTML = dataPenjualan
    .map(
      (p) => `
        <tr>
            <td>${formatTanggal(p.tanggal)}</td>
            <td>
                <strong>${p.kodeNota}</strong>
                ${p.items.map((i) => `<br><small>${escapeHtml(i.namaBarang)} x${i.jumlah}</small>`).join("")}
            </td>
            <td>${p.jumlahItem} item</td>
            <td>${formatRupiah(p.totalOmzet)}</td>
            <td>${formatRupiah(p.totalHpp)}</td>
            <td class="${p.totalLaba >= 0 ? "profit-positive" : "profit-negative"}">${formatRupiah(p.totalLaba)}</td>
            <td>
                <button class="btn btn-danger btn-small" onclick="hapusPenjualan(${p.id})">Hapus</button>
            </td>
        </tr>
    `,
    )
    .join("");
}

function renderTabelLaporan() {
  const tbody = document.getElementById("tabelLaporan");
  const empty = document.getElementById("emptyLaporan");

  const penjualanPeriode = getFilteredData();

  const sesuaiPeriode = dataPenyesuaian.filter((a) => dalamRentang(a.tanggal));

  if (penjualanPeriode.length === 0 && sesuaiPeriode.length === 0) {
    tbody.innerHTML = "";
    empty.style.display = "block";
    return;
  }

  empty.style.display = "none";

  const laporan = {};
  penjualanPeriode.forEach((p) => {
    if (!laporan[p.tanggal]) {
      laporan[p.tanggal] = {
        tanggal: p.tanggal,
        transaksi: 0,
        omzet: 0,
        hpp: 0,
        laba: 0,
      };
    }
    laporan[p.tanggal].transaksi += 1;
    laporan[p.tanggal].omzet += Number(p.totalOmzet);
    laporan[p.tanggal].hpp += Number(p.totalHpp);
    laporan[p.tanggal].laba += Number(p.totalLaba); // FIXED: totalLaba, bukan laba
  });

  sesuaiPeriode.forEach((a) => {
    laporan[a.tanggal] = laporan[a.tanggal] || {
      tanggal: a.tanggal,
      transaksi: 0,
      omzet: 0,
      hpp: 0,
      laba: 0,
    };
    laporan[a.tanggal].rugi = (laporan[a.tanggal].rugi || 0) + a.nilai;
  });

  const sorted = Object.values(laporan).sort(
    (a, b) => new Date(b.tanggal) - new Date(a.tanggal),
  );

  const grandTotal = sorted.reduce(
    (acc, l) => {
      acc.transaksi += l.transaksi;
      acc.omzet += l.omzet;
      acc.hpp += l.hpp;
      acc.laba += l.laba;
      acc.rugi += l.rugi || 0;
      return acc;
    },
    { transaksi: 0, omzet: 0, hpp: 0, laba: 0, rugi: 0 },
  );

  let html = sorted
    .map((l) => {
      const margin = l.omzet > 0 ? (l.laba / l.omzet) * 100 : 0;
      return `
            <tr>
                <td><strong>${formatTanggal(l.tanggal)}</strong></td>
                <td>${l.transaksi} transaksi</td>
                <td class="omzet-cell">${formatRupiah(l.omzet)}</td>
                <td class="hpp-cell">${formatRupiah(l.hpp)}</td>
                <td class="${l.laba >= 0 ? "profit-positive" : "profit-negative"}">${formatRupiah(l.laba)}</td>
                <td>${margin.toFixed(1)}%</td>
                <td class="hpp-cell">${formatRupiah(l.rugi || 0)}</td>
                <td class="${l.laba - (l.rugi || 0) >= 0 ? "profit-positive" : "profit-negative"}">${formatRupiah(l.laba - (l.rugi || 0))}</td>
            </tr>
        `;
    })
    .join("");

  const totalMargin =
    grandTotal.omzet > 0 ? (grandTotal.laba / grandTotal.omzet) * 100 : 0;
  html += `
        <tr class="total-row">
            <td><strong>🎯 TOTAL PERIODE</strong></td>
            <td><strong>${grandTotal.transaksi} transaksi</strong></td>
            <td><strong>${formatRupiah(grandTotal.omzet)}</strong></td>
            <td><strong>${formatRupiah(grandTotal.hpp)}</strong></td>
            <td class="${grandTotal.laba >= 0 ? "profit-positive" : "profit-negative"}"><strong>${formatRupiah(grandTotal.laba)}</strong></td>
            <td><strong>${totalMargin.toFixed(1)}%</strong></td>
            <td><strong>${formatRupiah(grandTotal.rugi)}</strong></td>
            <td class="${grandTotal.laba - grandTotal.rugi >= 0 ? "profit-positive" : "profit-negative"}"><strong>${formatRupiah(grandTotal.laba - grandTotal.rugi)}</strong></td>
        </tr>
    `;

  tbody.innerHTML = html;
}

// ==================== KARTU BARANG (KASIR) ====================
let barangDipilih = null; // barang bervarian yang pilihannya sedang dibuka

function renderKartuBarang() {
  const grid = document.getElementById("daftarKartu");
  if (!grid) return;

  const diKeranjang = jumlahPerBarang(keranjang);

  grid.innerHTML = dataStok.length
    ? dataStok
        .map((item) => {
          const sisa = item.stokAwal - item.stokTerjual;
          const punyaVarian = dataVarian.some((v) => v.barangId === item.id);
          const jumlah = diKeranjang.get(item.id);
          const kelasStok = sisa <= 0 ? "habis" : sisa <= 5 ? "menipis" : "";
          return `
        <button type="button" class="kartu-barang${barangDipilih === item.id ? " dipilih" : ""}"
            onclick="pilihKartu(${item.id})" ${sisa <= 0 ? "disabled" : ""}>
            <strong>${escapeHtml(item.nama)}</strong>
            <span class="harga">${punyaVarian ? "Pilih varian ›" : formatRupiah(item.hargaJual)}</span>
            <span class="sisa ${kelasStok}">${sisa <= 0 ? "Habis" : `Sisa ${sisa} pcs`}</span>
            ${jumlah ? `<span class="tanda">${jumlah}</span>` : ""}
        </button>`;
        })
        .join("")
    : '<p class="kartu-kosong">Belum ada barang. Input stok masuk dulu.</p>';

  renderPilihanVarian();
}

function renderPilihanVarian() {
  const kotak = document.getElementById("pilihanVarian");
  const barang = dataStok.find((b) => b.id === barangDipilih);
  const daftar = dataVarian.filter((v) => v.barangId === barangDipilih);

  if (!barang || daftar.length === 0) {
    kotak.style.display = "none";
    return;
  }

  kotak.style.display = "flex";
  kotak.innerHTML =
    `<p>Varian ${escapeHtml(barang.nama)}:</p>` +
    daftar
      .map(
        (v) =>
          `<button type="button" onclick="tambahDariKartu(${barang.id}, ${v.id})">${escapeHtml(v.nama)} · ${formatRupiah(v.hargaJual)}</button>`,
      )
      .join("");
}

function pilihKartu(barangId) {
  if (dataVarian.some((v) => v.barangId === barangId)) {
    barangDipilih = barangDipilih === barangId ? null : barangId;
    renderKartuBarang();
    return;
  }
  tambahDariKartu(barangId);
}

function tambahDariKartu(barangId, varianId) {
  const input = document.getElementById("jumlahJual");
  const jumlah = Number(input.value);

  if (!Number.isInteger(jumlah) || jumlah < 1) {
    showAlert("Isi jumlah dengan benar!", "error");
    return;
  }

  barangDipilih = null;
  tambahKeKeranjang(barangId, jumlah, varianId);
  input.value = "1";
  renderKartuBarang();
}

// ==================== KELOLA VARIAN ====================
let varianBarangId = null;
let sedangMenyimpanVarian = false;

function pesanVarian(teks) {
  document.getElementById("varianPesan").textContent = teks;
}

function bukaModalVarian(barangId) {
  varianBarangId = barangId;
  document.getElementById("formVarian").reset();
  pesanVarian("");
  renderDaftarVarian();
  document.getElementById("modalVarian").style.display = "flex";
}

function tutupModalVarian() {
  document.getElementById("modalVarian").style.display = "none";
}

function renderDaftarVarian() {
  const barang = dataStok.find((b) => b.id === varianBarangId);
  if (!barang) return;

  document.getElementById("varianNamaBarang").textContent =
    `${barang.nama} (HPP bahan: ${formatRupiah(barang.hargaBeli)})`;

  const daftar = dataVarian.filter((v) => v.barangId === varianBarangId);
  document.getElementById("tabelVarian").innerHTML = daftar.length
    ? daftar
        .map(
          (v) => `
        <tr>
          <td><strong>${escapeHtml(v.nama)}</strong></td>
          <td>${formatRupiah(v.hargaJual)}</td>
          <td>${formatRupiah(v.biayaTambahan)}</td>
          <td><button type="button" class="btn btn-danger btn-small" onclick="hapusVarian(${v.id})">Hapus</button></td>
        </tr>`,
        )
        .join("")
    : '<tr><td colspan="4">Belum ada varian.</td></tr>';
}

async function simpanVarian(nama, hargaJual, biayaTambahan) {
  if (sedangMenyimpanVarian) return;

  const barang = dataStok.find((b) => b.id === varianBarangId);
  if (!barang) return;

  const daftar = dataVarian.filter((v) => v.barangId === barang.id);
  if (!nama || !(hargaJual > 0) || !(biayaTambahan >= 0)) {
    pesanVarian("Isi nama dan harga dengan benar.");
    return;
  }
  if (daftar.some((v) => v.nama.toLowerCase() === nama.toLowerCase())) {
    pesanVarian("Nama varian sudah ada.");
    return;
  }
  if (hargaJual < Number(barang.hargaBeli) + biayaTambahan) {
    pesanVarian("Harga jual di bawah modal (HPP bahan + biaya tambahan).");
    return;
  }

  sedangMenyimpanVarian = true;
  try {
    const { error } = await supabaseClient.from("varian_jual").insert({
      barang_id: barang.id,
      nama_varian: nama,
      harga_jual: hargaJual,
      biaya_tambahan: biayaTambahan,
      urutan: daftar.reduce((max, v) => Math.max(max, v.urutan), 0) + 1,
    });

    if (error) throw error;

    document.getElementById("formVarian").reset();
    pesanVarian(`Varian "${nama}" tersimpan.`);
    await loadDataFromSupabase();
    renderDaftarVarian();
  } catch (err) {
    console.error("Error simpan varian:", err);
    pesanVarian("Gagal menyimpan: " + err.message);
  } finally {
    sedangMenyimpanVarian = false;
  }
}

async function hapusVarian(id) {
  if (!confirm("Yakin hapus varian ini? Riwayat penjualan tetap tersimpan."))
    return;

  try {
    const { error } = await supabaseClient
      .from("varian_jual")
      .delete()
      .eq("id", id);

    if (error) throw error;

    keranjang = keranjang.filter((k) => k.kunci !== `${varianBarangId}-${id}`);
    renderKeranjang();
    pesanVarian("Varian dihapus.");
    await loadDataFromSupabase();
    renderDaftarVarian();
  } catch (err) {
    console.error("Error hapus varian:", err);
    pesanVarian("Gagal menghapus: " + err.message);
  }
}

// ==================== TAB SWITCHING ====================
function switchTab(tabName, el) {
  document
    .querySelectorAll(".tab")
    .forEach((t) => t.classList.remove("active"));
  document
    .querySelectorAll(".tab-content")
    .forEach((t) => t.classList.remove("active"));

  el.classList.add("active");
  document.getElementById("tab-" + tabName).classList.add("active");
}

// ==================== PENYESUAIAN STOK ====================
const LABEL_JENIS = {
  rusak: "Rusak / cair",
  kedaluwarsa: "Kedaluwarsa",
  konsumsi: "Konsumsi sendiri",
  opname: "Stok opname",
};
let sesuaiBarangId = null;
let sedangMenyesuaikan = false;

function bukaModalSesuai(barangId) {
  const barang = dataStok.find((b) => b.id === barangId);
  if (!barang) return;
  sesuaiBarangId = barangId;
  document.getElementById("formSesuai").reset();
  document.getElementById("sesuaiTanggal").value = getTodayLocal();
  document.getElementById("sesuaiNamaBarang").textContent =
    `${barang.nama} (sisa di sistem: ${barang.stokAwal - barang.stokTerjual} pcs)`;
  document.getElementById("sesuaiPesan").textContent = "";
  gantiLabelSesuai();
  document.getElementById("modalSesuai").style.display = "flex";
}

function tutupModalSesuai() {
  document.getElementById("modalSesuai").style.display = "none";
}

function gantiLabelSesuai() {
  const opname = document.getElementById("sesuaiJenis").value === "opname";
  document.getElementById("sesuaiLabelJumlah").textContent = opname
    ? "Jumlah fisik di rak (hasil hitung)"
    : "Jumlah yang berkurang";
}

async function simpanPenyesuaian() {
  if (sedangMenyesuaikan) return;
  sedangMenyesuaikan = true;

  try {
    const { error } = await supabaseClient.rpc("sesuaikan_stok", {
      p_barang_id: sesuaiBarangId,
      p_jenis: document.getElementById("sesuaiJenis").value,
      p_jumlah: parseInt(document.getElementById("sesuaiJumlah").value),
      p_tanggal: document.getElementById("sesuaiTanggal").value,
      p_catatan: document.getElementById("sesuaiCatatan").value,
    });
    if (error) throw error;

    tutupModalSesuai();
    showAlert("Penyesuaian stok tersimpan!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error penyesuaian:", err);
    document.getElementById("sesuaiPesan").textContent =
      "Gagal menyimpan: " + err.message;
  } finally {
    sedangMenyesuaikan = false;
  }
}

async function hapusPenyesuaian(id) {
  if (!confirm("Batalkan penyesuaian ini? Stok akan dikembalikan.")) return;

  try {
    const { error } = await supabaseClient.rpc("hapus_penyesuaian", {
      p_id: id,
    });
    if (error) throw error;

    showAlert("Penyesuaian dibatalkan!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error batal penyesuaian:", err);
    showAlert(`Gagal membatalkan: ${err.message}`, "error");
  }
}

function renderTabelPenyesuaian() {
  const tbody = document.getElementById("tabelPenyesuaian");
  document.getElementById("emptyPenyesuaian").style.display =
    dataPenyesuaian.length ? "none" : "block";

  tbody.innerHTML = dataPenyesuaian
    .map(
      (a) => `
        <tr>
            <td>${formatTanggal(a.tanggal)}</td>
            <td><strong>${escapeHtml(a.namaBarang)}</strong></td>
            <td>${LABEL_JENIS[a.jenis]}<br><small>${escapeHtml(a.catatan)}</small></td>
            <td>${a.jumlah > 0 ? "-" : "+"}${Math.abs(a.jumlah)} pcs</td>
            <td class="${a.nilai > 0 ? "profit-negative" : "profit-positive"}">${formatRupiah(a.nilai)}</td>
            <td><button class="btn btn-danger btn-small" onclick="hapusPenyesuaian(${a.id})">Batal</button></td>
        </tr>`,
    )
    .join("");
}

// Ganti tanggal default kalau halaman dibiarkan terbuka lewat tengah malam
function cekGantiHari() {
  const sekarang = getTodayLocal();
  if (sekarang === today) return;
  ["tanggalStok", "tanggalJual"].forEach((id) => {
    const input = document.getElementById(id);
    if (input.value === today) input.value = sekarang;
  });
  today = sekarang;
  renderDashboard();
}

// ==================== LOGIN ====================
// Yang melindungi data adalah aturan RLS di database (keamanan.sql)
function tampilkanAplikasi(sudahLogin) {
  document.getElementById("layarLogin").style.display = sudahLogin
    ? "none"
    : "flex";
  document.getElementById("aplikasi").style.display = sudahLogin
    ? "block"
    : "none";
}

async function cekLogin() {
  const { data } = await supabaseClient.auth.getSession();
  tampilkanAplikasi(!!data.session);
  if (data.session) await loadDataFromSupabase();
}

async function masuk(e) {
  e.preventDefault();
  const pesan = document.getElementById("loginPesan");
  pesan.textContent = "Memeriksa...";

  const { error } = await supabaseClient.auth.signInWithPassword({
    email: document.getElementById("loginEmail").value.trim(),
    password: document.getElementById("loginPassword").value,
  });

  if (error) {
    pesan.textContent = "Gagal masuk: " + error.message;
    return;
  }

  pesan.textContent = "";
  document.getElementById("formLogin").reset();
  await cekLogin();
}

async function keluar() {
  await supabaseClient.auth.signOut();
  location.reload(); // bersihkan data yang masih ada di layar
}

// ==================== EXPORT EXCEL ====================
function tanggalMundur(hari) {
  const d = new Date();
  d.setDate(d.getDate() - hari);
  const lokal = new Date(d.getTime() - d.getTimezoneOffset() * 60 * 1000);
  return lokal.toISOString().split("T")[0];
}

// Rentang tanggal sesuai pilihan periode ("" artinya tanpa batas)
function getRentang() {
  const periode = document.getElementById("filterPeriode").value;
  const hariIni = getTodayLocal();

  if (periode === "today") return { mulai: hariIni, akhir: hariIni };
  // "7 hari terakhir" sudah termasuk hari ini
  if (periode === "7days") return { mulai: tanggalMundur(6), akhir: hariIni };
  if (periode === "30days") return { mulai: tanggalMundur(29), akhir: hariIni };
  if (periode === "custom") {
    return {
      mulai: document.getElementById("filterMulai").value,
      akhir: document.getElementById("filterAkhir").value,
    };
  }
  return { mulai: "", akhir: "" };
}

function dalamRentang(tanggal) {
  const { mulai, akhir } = getRentang();
  return (!mulai || tanggal >= mulai) && (!akhir || tanggal <= akhir);
}

function getFilteredData() {
  return dataPenjualan.filter((p) => dalamRentang(p.tanggal));
}

function exportKeExcel() {
  try {
    if (typeof XLSX === "undefined") {
      showAlert("Library Excel belum ter-load. Cek koneksi internet!", "error");
      return;
    }

    const dataFiltered = getFilteredData();

    const masukFiltered = dataStokMasuk.filter((m) => dalamRentang(m.tanggal));
    const adaMutasi = dataHppLedger.some((h) => dalamRentang(h.tanggal));

    const sesuaiFiltered = dataPenyesuaian.filter((a) => dalamRentang(a.tanggal));
    const totalRugi = sesuaiFiltered.reduce((s, a) => s + a.nilai, 0);

    if (
      dataFiltered.length === 0 &&
      masukFiltered.length === 0 &&
      sesuaiFiltered.length === 0 &&
      !adaMutasi
    ) {
      showAlert("Tidak ada data untuk di-export!", "error");
      return;
    }

    // SHEET 1: RINGKASAN
    const totalOmzet = dataFiltered.reduce(
      (s, p) => s + Number(p.totalOmzet),
      0,
    );
    const totalHpp = dataFiltered.reduce((s, p) => s + Number(p.totalHpp), 0);
    const totalLaba = totalOmzet - totalHpp;
    const margin = totalOmzet > 0 ? (totalLaba / totalOmzet) * 100 : 0;

    const ringkasanData = [
      ["RINGKASAN LAPORAN WARUNG"],
      [],
      ["Periode", `${getRentang().mulai || "awal"} s/d ${getRentang().akhir || "sekarang"}`],
      ["Total Transaksi", dataFiltered.length],
      ["Total Omzet", totalOmzet],
      ["Total HPP", totalHpp],
      ["Total Laba", totalLaba],
      ["Margin (%)", Number(margin.toFixed(2))],
      ["Kerugian / Penyesuaian Stok", totalRugi],
      ["Laba Bersih", totalLaba - totalRugi],
      [],
      ["Dicetak pada", new Date().toLocaleString("id-ID")],
    ];
    const wsRingkasan = XLSX.utils.aoa_to_sheet(ringkasanData);
    wsRingkasan["!cols"] = [{ wch: 25 }, { wch: 22 }];

    // SHEET 2: DETAIL PENJUALAN (per item)
    const detailData = [];
    dataFiltered.forEach((p) => {
      p.items.forEach((item) => {
        detailData.push({
          "Kode Nota": p.kodeNota,
          Tanggal: p.tanggal,
          Barang: item.namaBarang,
          Jumlah: item.jumlah,
          "Harga Jual": Number(item.hargaJual),
          "Subtotal Omzet": Number(item.subtotalOmzet),
          HPP: Number(item.subtotalHpp),
          Laba: Number(item.subtotalLaba),
        });
      });
    });
    const wsDetail = XLSX.utils.json_to_sheet(detailData);
    wsDetail["!cols"] = [
      { wch: 20 },
      { wch: 12 },
      { wch: 25 },
      { wch: 8 },
      { wch: 12 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
    ];

    // SHEET 3: LAPORAN HARIAN
    const laporan = {};
    dataFiltered.forEach((p) => {
      if (!laporan[p.tanggal]) {
        laporan[p.tanggal] = { transaksi: 0, omzet: 0, hpp: 0, laba: 0 };
      }
      laporan[p.tanggal].transaksi += 1;
      laporan[p.tanggal].omzet += Number(p.totalOmzet);
      laporan[p.tanggal].hpp += Number(p.totalHpp);
      laporan[p.tanggal].laba += Number(p.totalLaba); // FIXED
    });

    const harianData = Object.entries(laporan)
      .sort((a, b) => new Date(b[0]) - new Date(a[0]))
      .map(([tanggal, l]) => ({
        Tanggal: tanggal,
        Transaksi: l.transaksi,
        Omzet: l.omzet,
        HPP: l.hpp,
        Laba: l.laba,
        "Margin (%)":
          l.omzet > 0 ? Number(((l.laba / l.omzet) * 100).toFixed(2)) : 0,
      }));
    const wsHarian = XLSX.utils.json_to_sheet(harianData);
    wsHarian["!cols"] = [
      { wch: 12 },
      { wch: 10 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 12 },
    ];

    // SHEET 4: STOK
    const stokData = dataStok.map((item) => {
      const sisa = item.stokAwal - item.stokTerjual;
      let status = "Tersedia";
      if (sisa <= 0) status = "Habis";
      else if (sisa <= 5) status = "Menipis";

      return {
        "Nama Barang": item.nama,
        HPP: Number(item.hargaBeli),
        "Harga Jual": Number(item.hargaJual),
        "Stok Awal": item.stokAwal,
        Terjual: item.stokTerjual,
        "Sisa Stok": sisa,
        Status: status,
      };
    });
    const wsStok = XLSX.utils.json_to_sheet(stokData);
    wsStok["!cols"] = [
      { wch: 25 },
      { wch: 12 },
      { wch: 12 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 12 },
    ];

    // SHEET 5: STOK MASUK (history)
    const stokMasukData = masukFiltered.map((m) => ({
      Tanggal: m.tanggal,
      "Nama Barang": m.namaBarang,
      Jumlah: m.jumlah,
      "Harga Beli": Number(m.hargaBeli),
      "Harga Jual": Number(m.hargaJual),
      "Total Belanja": Number(m.jumlah * m.hargaBeli),
    }));
    const wsStokMasuk = XLSX.utils.json_to_sheet(stokMasukData);
    wsStokMasuk["!cols"] = [
      { wch: 12 },
      { wch: 25 },
      { wch: 8 },
      { wch: 12 },
      { wch: 12 },
      { wch: 14 },
    ];

    // SHEET 6: MUTASI HPP
    const sortedHpp = [...dataHppLedger].sort((a, b) => {
      const tglCompare = a.tanggal.localeCompare(b.tanggal);
      return tglCompare !== 0 ? tglCompare : a.id - b.id;
    });

    let saldoBerjalan = 0;
    const semuaMutasi = sortedHpp.map((h) => {
      const isMasuk = h.tipe === "masuk" || h.tipe === "manual_masuk";
      saldoBerjalan += isMasuk ? Number(h.jumlah) : -Number(h.jumlah);

      return {
        Tanggal: h.tanggal,
        Tipe: h.tipe,
        Keterangan: h.keterangan,
        Masuk: isMasuk ? Number(h.jumlah) : 0,
        Keluar: !isMasuk ? Number(h.jumlah) : 0,
        Saldo: saldoBerjalan,
      };
    });
    // Saldo dihitung dari seluruh riwayat, baru dipotong sesuai periode
    const hppData = semuaMutasi.filter((h) => dalamRentang(h.Tanggal));
    const wsHpp = XLSX.utils.json_to_sheet(hppData);
    wsHpp["!cols"] = [
      { wch: 12 },
      { wch: 15 },
      { wch: 30 },
      { wch: 12 },
      { wch: 12 },
      { wch: 14 },
    ];

    // GABUNG
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, wsRingkasan, "Ringkasan");
    XLSX.utils.book_append_sheet(wb, wsDetail, "Detail Penjualan");
    XLSX.utils.book_append_sheet(wb, wsHarian, "Laporan Harian");
    XLSX.utils.book_append_sheet(wb, wsStok, "Stok Saat Ini");
    XLSX.utils.book_append_sheet(wb, wsStokMasuk, "Stok Masuk");
    XLSX.utils.book_append_sheet(wb, wsHpp, "Mutasi HPP");

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sesuaiFiltered.map((a) => ({
          Tanggal: a.tanggal,
          "Nama Barang": a.namaBarang,
          Jenis: LABEL_JENIS[a.jenis],
          "Stok Berkurang": a.jumlah,
          Kerugian: a.nilai,
          Catatan: a.catatan,
        })),
      ),
      "Penyesuaian",
    );

    const namaFile = `laporan-warung-${getTodayLocal()}.xlsx`;
    XLSX.writeFile(wb, namaFile);

    showAlert(`Export berhasil! File: ${namaFile}`);
  } catch (err) {
    console.error("Error export Excel:", err);
    showAlert("Gagal export Excel! Cek Console untuk detail.", "error");
  }
}

// ==================== EVENT LISTENERS ====================
document.addEventListener("DOMContentLoaded", () => {
  // Set tanggal default
  document.getElementById("tanggalStok").value = today;
  document.getElementById("tanggalJual").value = today;

  // Form Stok
  document
    .getElementById("formStok")
    .addEventListener("submit", async function (e) {
      e.preventDefault();

      const nama = document.getElementById("namaBarang").value.trim();
      const hargaBeli = parseFloat(document.getElementById("hargaBeli").value);
      const hargaJual = parseFloat(document.getElementById("hargaJual").value);
      const jumlah = parseInt(document.getElementById("jumlahStok").value);
      const tanggal = document.getElementById("tanggalStok").value;

      if (
        !nama ||
        isNaN(hargaBeli) ||
        isNaN(hargaJual) ||
        isNaN(jumlah) ||
        hargaBeli < 0 ||
        jumlah < 1
      ) {
        showAlert("Mohon isi semua data dengan benar!", "error");
        return;
      }

      if (hargaJual < hargaBeli) {
        showAlert(
          "Harga jual tidak boleh lebih rendah dari harga beli!",
          "error",
        );
        return;
      }

      await simpanStok(nama, hargaBeli, hargaJual, jumlah, tanggal);
      this.reset();
      document.getElementById("tanggalStok").value = today;
    });

  document.getElementById("formVarian").addEventListener("submit", (e) => {
    e.preventDefault();
    const biaya = document.getElementById("varianBiaya").value;
    simpanVarian(
      document.getElementById("varianNama").value.trim(),
      parseFloat(document.getElementById("varianHarga").value),
      biaya === "" ? 0 : parseFloat(biaya),
    );
  });

  // Filter Custom Toggle
  const filterPeriode = document.getElementById("filterPeriode");
  if (filterPeriode) {
    filterPeriode.addEventListener("change", function () {
      const mulai = document.getElementById("filterMulai");
      const akhir = document.getElementById("filterAkhir");
      if (this.value === "custom") {
        mulai.style.display = "inline-block";
        akhir.style.display = "inline-block";
      } else {
        mulai.style.display = "none";
        akhir.style.display = "none";
      }
      renderTabelLaporan();
    });
    ["filterMulai", "filterAkhir"].forEach((id) =>
      document.getElementById(id).addEventListener("change", renderTabelLaporan),
    );
  }

  document.getElementById("formSesuai").addEventListener("submit", (e) => {
    e.preventDefault();
    simpanPenyesuaian();
  });
  document
    .getElementById("sesuaiJenis")
    .addEventListener("change", gantiLabelSesuai);
  setInterval(cekGantiHari, 60 * 1000);

  // Data baru dimuat setelah login
  document.getElementById("formLogin").addEventListener("submit", masuk);
  cekLogin();
});

// ==================== MODAL HPP ====================
function bukaModalHpp() {
  const modal = document.getElementById("modalHpp");
  modal.style.display = "flex";
  document.getElementById("hppTanggalManual").value = today;
  document.getElementById("formHppManual").reset();
  document.getElementById("hppTanggalManual").value = today;
}

function tutupModalHpp() {
  document.getElementById("modalHpp").style.display = "none";
}

// Form submit
document.addEventListener("DOMContentLoaded", () => {
  const formHpp = document.getElementById("formHppManual");
  if (formHpp) {
    formHpp.addEventListener("submit", async function (e) {
      e.preventDefault();

      const tipe = document.getElementById("hppTipeManual").value;
      const jumlah = parseFloat(
        document.getElementById("hppJumlahManual").value,
      );
      const keterangan = document
        .getElementById("hppKeteranganManual")
        .value.trim();
      const tanggal = document.getElementById("hppTanggalManual").value;

      if (!jumlah || jumlah < 1 || !keterangan || !tanggal) {
        showAlert("Mohon isi semua data dengan benar!", "error");
        return;
      }

      try {
        const { error } = await supabaseClient.from("hpp_ledger").insert({
          tipe: tipe,
          referensi_tipe: "manual",
          keterangan: keterangan,
          jumlah: jumlah,
          tanggal: tanggal,
        });

        if (error) throw error;

        showAlert(`Mutasi HPP berhasil dicatat!`);
        tutupModalHpp();
        await loadDataFromSupabase();
      } catch (err) {
        console.error("Error input manual HPP:", err);
        showAlert("Gagal mencatat mutasi HPP!", "error");
      }
    });
  }
});

async function hapusHppManual(id) {
  if (!confirm("Yakin hapus mutasi manual ini?")) return;

  try {
    const { error } = await supabaseClient
      .from("hpp_ledger")
      .delete()
      .eq("id", id);

    if (error) throw error;
    showAlert("Mutasi HPP berhasil dihapus!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error hapus HPP manual:", err);
    showAlert("Gagal menghapus mutasi!", "error");
  }
}

function renderHppRealtime() {
  const { masuk, keluar, saldo } = hitungSaldoHpp();

  const saldoEl = document.getElementById("saldoHpp");
  const statusEl = document.getElementById("hppStatus");
  const card = document.querySelector(".stat-card.hpp-realtime");

  if (!saldoEl) return;

  saldoEl.textContent = formatRupiah(saldo);

  if (saldo < 0) {
    card.classList.add("minus");
    statusEl.classList.add("warning");
    statusEl.textContent = `⚠️ Minus! Kamu nombok ${formatRupiah(Math.abs(saldo))}`;
  } else {
    card.classList.remove("minus");
    statusEl.classList.remove("warning");
    statusEl.textContent = `Masuk: ${formatRupiah(masuk)} | Keluar: ${formatRupiah(keluar)}`;
  }
}

function renderTabelHpp() {
  const tbody = document.getElementById("tabelHpp");
  const empty = document.getElementById("emptyHpp");
  if (!tbody) return;

  const filterEl = document.getElementById("filterHppTipe");
  const filter = filterEl ? filterEl.value : "all";

  let dataFiltered = [...dataHppLedger];

  if (filter === "masuk") {
    dataFiltered = dataFiltered.filter((h) => h.tipe === "masuk");
  } else if (filter === "keluar") {
    dataFiltered = dataFiltered.filter((h) => h.tipe === "keluar");
  } else if (filter === "manual") {
    dataFiltered = dataFiltered.filter((h) => h.tipe.startsWith("manual"));
  }

  if (dataFiltered.length === 0) {
    tbody.innerHTML = "";
    empty.style.display = "block";
    document.getElementById("hppTotalMasuk").textContent = "Rp 0";
    document.getElementById("hppTotalKeluar").textContent = "Rp 0";
    document.getElementById("hppTotalSaldo").textContent = "Rp 0";
    return;
  }

  empty.style.display = "none";

  // Sort ascending untuk hitung saldo per baris
  const sorted = [...dataFiltered].sort((a, b) => {
    const tglCompare = a.tanggal.localeCompare(b.tanggal);
    return tglCompare !== 0 ? tglCompare : a.id - b.id;
  });

  // Saldo per baris dihitung dari seluruh riwayat, bukan hanya baris yang tampil
  let saldo = 0;
  const saldoPerBaris = new Map();
  [...dataHppLedger]
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.id - b.id)
    .forEach((h) => {
      const arah = h.tipe === "masuk" || h.tipe === "manual_masuk" ? 1 : -1;
      saldo += arah * Number(h.jumlah);
      saldoPerBaris.set(h.id, saldo);
    });

  const rows = sorted
    .map((h) => {
      const isMasuk = h.tipe === "masuk" || h.tipe === "manual_masuk";
      const jumlah = Number(h.jumlah);

      const saldoBaris = saldoPerBaris.get(h.id);

      const isManual = h.tipe.startsWith("manual");
      const badgeClass = isMasuk
        ? isManual
          ? "tipe-manual"
          : "tipe-masuk"
        : isManual
          ? "tipe-manual"
          : "tipe-keluar";
      const badgeLabel = isManual ? "Manual" : isMasuk ? "Jual" : "Kulakan";

      const aksi = isManual
        ? `<button class="btn btn-danger btn-small" onclick="hapusHppManual(${h.id})">Hapus</button>`
        : '<span style="color:#999; font-size:0.8em;">—</span>';

      return `
            <tr>
                <td>${formatTanggal(h.tanggal)}</td>
                <td>
                    <span class="tipe-badge ${badgeClass}">${badgeLabel}</span>
                    ${escapeHtml(h.keterangan)}
                </td>
                <td style="color:#10b981;">${isMasuk ? formatRupiah(jumlah) : "—"}</td>
                <td style="color:#ef4444;">${!isMasuk ? formatRupiah(jumlah) : "—"}</td>
                <td><strong>${formatRupiah(saldoBaris)}</strong></td>
                <td>${aksi}</td>
            </tr>
        `;
    })
    .reverse();

  tbody.innerHTML = rows.join("");

  // Update summary
  const { masuk, keluar, saldo: totalSaldo } = hitungSaldoHpp();
  document.getElementById("hppTotalMasuk").textContent = formatRupiah(masuk);
  document.getElementById("hppTotalKeluar").textContent = formatRupiah(keluar);
  const saldoEl = document.getElementById("hppTotalSaldo");
  saldoEl.textContent = formatRupiah(totalSaldo);
  saldoEl.style.color = totalSaldo < 0 ? "#ef4444" : "#333";
  saldoEl.style.fontWeight = "bold";
}

// Filter listener
document.addEventListener("DOMContentLoaded", () => {
  const filterHpp = document.getElementById("filterHppTipe");
  if (filterHpp) {
    filterHpp.addEventListener("change", renderTabelHpp);
  }
});
