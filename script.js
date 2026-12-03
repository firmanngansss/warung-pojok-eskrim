// ==================== STATE ====================
let dataStok = [];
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

const today = getTodayLocal();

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
async function loadDataFromSupabase() {
  try {
    // Load stok
    const { data: stokData, error: errStok } = await supabaseClient
      .from("stok")
      .select("*")
      .order("nama", { ascending: true });

    if (errStok) throw errStok;

    // Load penjualan + items (relasi)
    const { data: jualData, error: errJual } = await supabaseClient
      .from("penjualan")
      .select("*, penjualan_item(*)")
      .order("tanggal", { ascending: false });

    if (errJual) throw errJual;

    // Load stok masuk (history)
    const { data: masukData, error: errMasuk } = await supabaseClient
      .from("stok_masuk")
      .select("*")
      .order("tanggal", { ascending: false });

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
    const { data: hppData, error: errHpp } = await supabaseClient
      .from("hpp_ledger")
      .select("*")
      .order("tanggal", { ascending: false })
      .order("id", { ascending: false });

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
    const existing = dataStok.find(
      (item) => item.nama.toLowerCase() === nama.toLowerCase(),
    );

    let barangId;

    if (existing) {
      // === HITUNG HPP AVERAGE BARU ===
      const sisaLama = existing.stokAwal - existing.stokTerjual;
      const nilaiLama = sisaLama * existing.hargaBeli;
      const nilaiBaru = jumlah * hargaBeli;

      const stokBaru = existing.stokAwal + jumlah;
      const sisaBaru = sisaLama + jumlah;
      const hppAverageBaru =
        sisaBaru > 0 ? (nilaiLama + nilaiBaru) / sisaBaru : hargaBeli;

      const { error } = await supabaseClient
        .from("stok")
        .update({
          stok_awal: stokBaru,
          harga_beli: hppAverageBaru,
          harga_jual: hargaJual,
          nilai_stok: nilaiLama + nilaiBaru,
          tanggal_update: tanggal,
        })
        .eq("id", existing.id);

      if (error) throw error;
      barangId = existing.id;

      showAlert(
        `Stok "${nama}" +${jumlah} pcs!\n` +
          `HPP Average baru: ${formatRupiah(hppAverageBaru)}`,
      );
    } else {
      // Barang baru — HPP = harga beli pertama
      const { data, error } = await supabaseClient
        .from("stok")
        .insert({
          nama: nama,
          harga_beli: hargaBeli,
          harga_jual: hargaJual,
          stok_awal: jumlah,
          stok_terjual: 0,
          nilai_stok: jumlah * hargaBeli,
          tanggal_masuk: tanggal,
          tanggal_update: tanggal,
        })
        .select()
        .single();

      if (error) throw error;
      barangId = data.id;
      showAlert(`Barang "${nama}" berhasil ditambahkan!`);
    }

    // 1. Simpan ke history stok_masuk DULU (biar dapet ID-nya)
    const { data: stokMasukData, error: errMasuk } = await supabaseClient
      .from("stok_masuk")
      .insert({
        barang_id: barangId,
        nama_barang: nama,
        jumlah: jumlah,
        harga_beli: hargaBeli,
        harga_jual: hargaJual,
        tanggal: tanggal,
      })
      .select()
      .single();

    if (errMasuk) {
      console.warn("Gagal simpan history stok:", errMasuk);
    }

    // 2. Catat HPP keluar (pakai ID stok_masuk sebagai referensi)
    if (stokMasukData) {
      const totalBelanja = jumlah * hargaBeli;
      const { error: errHpp } = await supabaseClient.from("hpp_ledger").insert({
        tipe: "keluar",
        referensi_id: stokMasukData.id,
        referensi_tipe: "stok_masuk",
        keterangan: `Kulakan ${nama} x${jumlah}`,
        jumlah: totalBelanja,
        tanggal: tanggal,
      });

      if (errHpp) console.warn("Gagal catat HPP keluar:", errHpp);
    }

    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error simpan stok:", err);
    showAlert("Gagal menyimpan stok!", "error");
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
function tambahKeKeranjang(barangId, jumlah) {
  const barang = dataStok.find((b) => b.id === barangId);
  if (!barang) {
    showAlert("Barang tidak ditemukan!", "error");
    return;
  }

  const sisaStok = barang.stokAwal - barang.stokTerjual;
  const existingIdx = keranjang.findIndex((k) => k.barangId === barangId);
  const jumlahExisting = existingIdx >= 0 ? keranjang[existingIdx].jumlah : 0;
  const totalJumlah = jumlahExisting + jumlah;

  if (totalJumlah > sisaStok) {
    showAlert(
      `Stok tidak cukup! Sisa: ${sisaStok} pcs (sudah di keranjang: ${jumlahExisting})`,
      "error",
    );
    return;
  }

  if (existingIdx >= 0) {
    keranjang[existingIdx].jumlah = totalJumlah;
    keranjang[existingIdx].subtotalOmzet = totalJumlah * barang.hargaJual;
    keranjang[existingIdx].subtotalHpp = totalJumlah * barang.hargaBeli;
    keranjang[existingIdx].subtotalLaba =
      keranjang[existingIdx].subtotalOmzet - keranjang[existingIdx].subtotalHpp;
  } else {
    keranjang.push({
      barangId: barang.id,
      namaBarang: barang.nama,
      jumlah: jumlah,
      hargaJual: barang.hargaJual,
      hargaBeli: barang.hargaBeli,
      subtotalOmzet: jumlah * barang.hargaJual,
      subtotalHpp: jumlah * barang.hargaBeli,
      subtotalLaba: jumlah * (barang.hargaJual - barang.hargaBeli),
    });
  }

  renderKeranjang();
  showAlert(`${barang.nama} x${jumlah} ditambahkan ke keranjang`, "success");
}

function hapusDariKeranjang(barangId) {
  keranjang = keranjang.filter((k) => k.barangId !== barangId);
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
  const tbody = document.getElementById("tabelKeranjang");
  const countEl = document.getElementById("keranjangCount");

  if (keranjang.length === 0) {
    container.style.display = "none";
    return;
  }

  container.style.display = "block";
  countEl.textContent = keranjang.reduce((s, k) => s + k.jumlah, 0);

  tbody.innerHTML = keranjang
    .map(
      (k) => `
        <tr>
            <td><strong>${escapeHtml(k.namaBarang)}</strong></td>
            <td>${k.jumlah}</td>
            <td>${formatRupiah(k.hargaJual)}</td>
            <td>${formatRupiah(k.hargaBeli)}</td>
            <td>${formatRupiah(k.subtotalOmzet)}</td>
            <td>
                <button class="btn btn-danger btn-small" onclick="hapusDariKeranjang(${k.barangId})">✖</button>
            </td>
        </tr>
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
    const totalOmzet = keranjang.reduce((s, k) => s + k.subtotalOmzet, 0);
    const totalHpp = keranjang.reduce((s, k) => s + k.subtotalHpp, 0);
    const totalLaba = totalOmzet - totalHpp;
    const jumlahItem = keranjang.reduce((s, k) => s + k.jumlah, 0);

    // Generate kode nota
    const tanggalKode = tanggal.replace(/-/g, "");
    const { data: notaHariItu, error: errNota } = await supabaseClient
      .from("penjualan")
      .select("kode_nota")
      .eq("tanggal", tanggal);

    if (errNota) throw errNota;

    // Pakai nomor terbesar + 1, supaya tidak kembar setelah ada nota dihapus
    const nomorTerbesar = (notaHariItu || []).reduce(
      (max, p) => Math.max(max, parseInt(p.kode_nota.split("-").pop(), 10) || 0),
      0,
    );

    const nomorUrut = String(nomorTerbesar + 1).padStart(3, "0");
    const kodeNota = `TRX-${tanggalKode}-${nomorUrut}`;

    // 1. Insert header penjualan
    const { data: headerData, error: errHeader } = await supabaseClient
      .from("penjualan")
      .insert({
        kode_nota: kodeNota,
        tanggal: tanggal,
        total_omzet: totalOmzet,
        total_hpp: totalHpp,
        total_laba: totalLaba,
        jumlah_item: jumlahItem,
      })
      .select()
      .single();

    if (errHeader) throw errHeader;

    // 2. Insert semua item
    const itemsToInsert = keranjang.map((k) => ({
      penjualan_id: headerData.id,
      barang_id: k.barangId,
      nama_barang: k.namaBarang,
      jumlah: k.jumlah,
      harga_jual: k.hargaJual,
      harga_beli: k.hargaBeli,
      subtotal_omzet: k.subtotalOmzet,
      subtotal_hpp: k.subtotalHpp,
      subtotal_laba: k.subtotalLaba,
    }));

    const { error: errItems } = await supabaseClient
      .from("penjualan_item")
      .insert(itemsToInsert);

    if (errItems) throw errItems;

    // 3. Update stok_terjual + nilai_stok
    for (const k of keranjang) {
      const barang = dataStok.find((b) => b.id === k.barangId);
      if (!barang) continue;

      const stokTerjualBaru = barang.stokTerjual + k.jumlah;
      const sisaBaru = barang.stokAwal - stokTerjualBaru;
      const nilaiStokBaru = sisaBaru * barang.hargaBeli; // ← HPP avg × sisa

      const { error: errStok } = await supabaseClient
        .from("stok")
        .update({
          stok_terjual: stokTerjualBaru,
          nilai_stok: nilaiStokBaru,
        })
        .eq("id", barang.id);

      if (errStok) console.warn("Gagal update stok:", errStok);
    }

    // 4. Catat HPP masuk dari penjualan
    for (const k of keranjang) {
      const { error: errHpp } = await supabaseClient.from("hpp_ledger").insert({
        tipe: "masuk",
        referensi_id: headerData.id,
        referensi_tipe: "penjualan",
        keterangan: `Jual ${k.namaBarang} x${k.jumlah}`,
        jumlah: k.subtotalHpp,
        tanggal: tanggal,
      });

      if (errHpp) console.warn("Gagal catat HPP masuk:", errHpp);
    }

    showAlert(
      `Transaksi ${kodeNota} berhasil! Total: ${formatRupiah(totalOmzet)}`,
    );
    keranjang = [];
    renderKeranjang();
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error simpan transaksi:", err);
    showAlert("Gagal menyimpan transaksi!", "error");
  } finally {
    sedangMenyimpan = false;
    if (tombol) tombol.disabled = false;
  }
}

// ==================== HAPUS PENJUALAN ====================
async function hapusPenjualan(id) {
  if (!confirm("Yakin hapus transaksi ini? Stok akan dikembalikan.")) return;

  try {
    const penjualan = dataPenjualan.find((p) => p.id === id);
    if (!penjualan) throw new Error("Data tidak ditemukan");

    // 1. Kembalikan stok & nilai stok
    for (const item of penjualan.items) {
      if (!item.barangId) continue;

      const barang = dataStok.find((b) => b.id === item.barangId);
      if (barang) {
        const stokTerjualBaru = Math.max(0, barang.stokTerjual - item.jumlah);
        const sisaBaru = barang.stokAwal - stokTerjualBaru;
        const nilaiStokBaru = sisaBaru * barang.hargaBeli;

        await supabaseClient
          .from("stok")
          .update({
            stok_terjual: stokTerjualBaru,
            nilai_stok: nilaiStokBaru,
          })
          .eq("id", barang.id);
      }
    }

    // 2. Hapus entry HPP masuk terkait
    const { error: errHpp } = await supabaseClient
      .from("hpp_ledger")
      .delete()
      .eq("referensi_tipe", "penjualan")
      .eq("referensi_id", id);

    if (errHpp) console.warn("Gagal hapus HPP entry:", errHpp);

    // 3. Hapus header penjualan
    const { error } = await supabaseClient
      .from("penjualan")
      .delete()
      .eq("id", id);

    if (error) throw error;

    showAlert("Transaksi berhasil dihapus!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error hapus:", err);
    showAlert("Gagal menghapus transaksi!", "error");
  }
}

// ==================== RENDER ====================
function renderAll() {
  renderDashboard();
  renderTabelStok();
  renderTabelStokMasuk();
  renderTabelPenjualan();
  renderTabelLaporan();
  renderHppRealtime(); // ← BARU
  renderTabelHpp(); // ← BARU
  renderDropdownBarang();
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
            <button class="btn btn-danger btn-small" onclick="hapusStok(${item.id})">Hapus</button>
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
    const item = dataStokMasuk.find((m) => m.id === id);
    if (!item) throw new Error("Data tidak ditemukan");

    // Tolak kalau sebagian barang dari kulakan ini sudah terjual
    const barangTerkait = dataStok.find((b) => b.id === item.barangId);

    // Barang sudah dihapus: riwayat yang pernah ada penjualannya harus tetap ada
    const pernahTerjual = dataPenjualan.some((p) =>
      p.items.some(
        (i) =>
          (item.barangId && i.barangId === item.barangId) ||
          i.namaBarang.toLowerCase() === item.namaBarang.toLowerCase(),
      ),
    );
    if (!barangTerkait && pernahTerjual) {
      showAlert(
        "Tidak bisa dihapus: barang ini pernah terjual, riwayat modalnya harus disimpan.",
        "error",
      );
      return;
    }

    if (barangTerkait) {
      const sisa = barangTerkait.stokAwal - barangTerkait.stokTerjual;
      if (item.jumlah > sisa) {
        showAlert(
          `Tidak bisa dihapus: kulakan ${item.jumlah} pcs, sisa stok tinggal ${sisa} pcs.`,
          "error",
        );
        return;
      }
    }

    // 1. Recalculate HPP Average kalau barang masih ada
    if (item.barangId) {
      const barang = dataStok.find((b) => b.id === item.barangId);
      if (barang) {
        const sisaLama = barang.stokAwal - barang.stokTerjual;
        const nilaiDikurangi = item.jumlah * item.hargaBeli;
        const sisaBaru = sisaLama - item.jumlah;
        const stokAwalBaru = barang.stokAwal - item.jumlah;
        const nilaiStokBaru = Math.max(0, barang.nilaiStok - nilaiDikurangi);
        const hppBaru = sisaBaru > 0 ? nilaiStokBaru / sisaBaru : 0;

        await supabaseClient
          .from("stok")
          .update({
            stok_awal: stokAwalBaru,
            nilai_stok: nilaiStokBaru,
            harga_beli: hppBaru,
          })
          .eq("id", barang.id);
      }
    }

    // 2. Hapus entry HPP keluar terkait (pakai referensi_id = id stok_masuk)
    const { error: errHpp } = await supabaseClient
      .from("hpp_ledger")
      .delete()
      .eq("referensi_tipe", "stok_masuk")
      .eq("referensi_id", id);

    if (errHpp) console.warn("Gagal hapus HPP entry:", errHpp);

    // 3. Hapus dari history stok_masuk
    const { error } = await supabaseClient
      .from("stok_masuk")
      .delete()
      .eq("id", id);

    if (error) throw error;

    showAlert("Riwayat stok masuk & HPP disesuaikan!");
    await loadDataFromSupabase();
  } catch (err) {
    console.error("Error hapus stok masuk:", err);
    showAlert("Gagal menghapus riwayat!", "error");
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
            <td><strong>${p.kodeNota}</strong></td>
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

  if (dataPenjualan.length === 0) {
    tbody.innerHTML = "";
    empty.style.display = "block";
    return;
  }

  empty.style.display = "none";

  const laporan = {};
  dataPenjualan.forEach((p) => {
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

  const sorted = Object.values(laporan).sort(
    (a, b) => new Date(b.tanggal) - new Date(a.tanggal),
  );

  const grandTotal = sorted.reduce(
    (acc, l) => {
      acc.transaksi += l.transaksi;
      acc.omzet += l.omzet;
      acc.hpp += l.hpp;
      acc.laba += l.laba;
      return acc;
    },
    { transaksi: 0, omzet: 0, hpp: 0, laba: 0 },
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
            </tr>
        `;
    })
    .join("");

  const totalMargin =
    grandTotal.omzet > 0 ? (grandTotal.laba / grandTotal.omzet) * 100 : 0;
  html += `
        <tr class="total-row">
            <td><strong>🎯 TOTAL SEMUA</strong></td>
            <td><strong>${grandTotal.transaksi} transaksi</strong></td>
            <td><strong>${formatRupiah(grandTotal.omzet)}</strong></td>
            <td><strong>${formatRupiah(grandTotal.hpp)}</strong></td>
            <td class="${grandTotal.laba >= 0 ? "profit-positive" : "profit-negative"}"><strong>${formatRupiah(grandTotal.laba)}</strong></td>
            <td><strong>${totalMargin.toFixed(1)}%</strong></td>
        </tr>
    `;

  tbody.innerHTML = html;
}

function renderDropdownBarang() {
  const select = document.getElementById("pilihBarang");
  if (!select) return;

  const currentValue = select.value;
  select.innerHTML = '<option value="">-- Pilih Barang --</option>';

  dataStok.forEach((item) => {
    const sisa = item.stokAwal - item.stokTerjual;
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = `${item.nama} (Sisa: ${sisa} pcs) - ${formatRupiah(item.hargaJual)}`;
    option.disabled = sisa <= 0;
    select.appendChild(option);
  });

  if (currentValue) select.value = currentValue;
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

// ==================== EXPORT EXCEL ====================
function getFilteredData() {
  const periode = document.getElementById("filterPeriode").value;
  const today = getTodayLocal();

  let dataFiltered = [...dataPenjualan];

  if (periode === "today") {
    dataFiltered = dataFiltered.filter((p) => p.tanggal === today);
  } else if (periode === "7days") {
    const tgl = new Date();
    tgl.setDate(tgl.getDate() - 7);
    const batas = tgl.toISOString().split("T")[0];
    dataFiltered = dataFiltered.filter((p) => p.tanggal >= batas);
  } else if (periode === "30days") {
    const tgl = new Date();
    tgl.setDate(tgl.getDate() - 30);
    const batas = tgl.toISOString().split("T")[0];
    dataFiltered = dataFiltered.filter((p) => p.tanggal >= batas);
  } else if (periode === "custom") {
    const mulai = document.getElementById("filterMulai").value;
    const akhir = document.getElementById("filterAkhir").value;
    if (mulai) dataFiltered = dataFiltered.filter((p) => p.tanggal >= mulai);
    if (akhir) dataFiltered = dataFiltered.filter((p) => p.tanggal <= akhir);
  }

  return dataFiltered;
}

function exportKeExcel() {
  try {
    if (typeof XLSX === "undefined") {
      showAlert("Library Excel belum ter-load. Cek koneksi internet!", "error");
      return;
    }

    const dataFiltered = getFilteredData();

    if (dataFiltered.length === 0) {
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
      ["Total Transaksi", dataFiltered.length],
      ["Total Omzet", totalOmzet],
      ["Total HPP", totalHpp],
      ["Total Laba", totalLaba],
      ["Margin (%)", Number(margin.toFixed(2))],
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
    const stokMasukData = dataStokMasuk.map((m) => ({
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
    const hppData = sortedHpp.map((h) => {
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
    XLSX.utils.book_append_sheet(wb, wsStok, "Stok");
    XLSX.utils.book_append_sheet(wb, wsStokMasuk, "Stok Masuk");
    XLSX.utils.book_append_sheet(wb, wsHpp, "Mutasi HPP");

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

  // Form Tambah Item ke Keranjang
  document
    .getElementById("formTambahItem")
    .addEventListener("submit", function (e) {
      e.preventDefault();

      const barangId = parseInt(document.getElementById("pilihBarang").value);
      const jumlah = parseInt(document.getElementById("jumlahJual").value);

      if (!barangId || isNaN(jumlah) || jumlah < 1) {
        showAlert("Pilih barang & isi jumlah dengan benar!", "error");
        return;
      }

      tambahKeKeranjang(barangId, jumlah);
      document.getElementById("jumlahJual").value = "";
      document.getElementById("pilihBarang").value = "";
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
    });
  }

  // Initial load
  loadDataFromSupabase();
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

  let saldo = 0;
  const rows = sorted
    .map((h) => {
      const isMasuk = h.tipe === "masuk" || h.tipe === "manual_masuk";
      const jumlah = Number(h.jumlah);

      saldo += isMasuk ? jumlah : -jumlah;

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
                <td><strong>${formatRupiah(saldo)}</strong></td>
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
