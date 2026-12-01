// Saf (ağ/dosya kullanmayan) yardımcılar — scripts/lib.test.mjs ile test edilir.

/** Katalog satırı sütun sırası. Uygulama (lib/catalog-sync.ts) aynı sırayı bekler. */
export const COLS = ['gtin', 'name', 'ing', 'atc', 'rx', 'st'];

/** Reçete türü → tek harf. Normal reçete boş bırakılır (dosya küçük kalsın). */
const RX = { normal: '', kirmizi: 'K', yesil: 'Y', mor: 'M', turuncu: 'T' };

const SEP = '\u0001';

const fold = (s) =>
  String(s ?? '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ç/g, 'c')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();

export function rxCode(text) {
  return RX[fold(text)] ?? '';
}

/** Barkodu temizler; 12-14 haneli değilse null. */
export function cleanGtin(raw) {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length >= 12 && d.length <= 14 ? d : null;
}

export const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Başlık satırında, verilen anahtarlardan biriyle BAŞLAYAN sütunun indeksini bulur. */
export function findCol(headers, ...needles) {
  const hs = headers.map(fold);
  for (const n of needles.map(fold)) {
    const i = hs.findIndex((h) => h.startsWith(n));
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * Ruhsat listesi (temel) + SKRS aktif/pasif listelerini barkoda göre birleştirir.
 * - ruhsat: [{gtin,name,ing,atc}]
 * - aktif/pasif: [{gtin,name,ing,atc,rx}]
 * Dönüş: gtin'e göre sıralı satır dizisi (COLS sırasında).
 */
export function mergeSources(ruhsat, aktif, pasif) {
  const map = new Map();
  for (const r of ruhsat) {
    if (!r.gtin || !r.name) continue;
    if (!map.has(r.gtin)) map.set(r.gtin, { gtin: r.gtin, name: r.name, ing: r.ing ?? '', atc: r.atc ?? '', rx: '', st: '' });
  }
  // Pasif önce, aktif sonra: iki listede de olan ürün "aktif" kalır.
  for (const p of pasif) {
    const cur = p.gtin ? map.get(p.gtin) : null;
    if (!cur) continue; // ruhsatı olmayan pasif ürünleri kataloğa almıyoruz
    cur.rx = p.rx ?? '';
    cur.st = 'p';
    if (!cur.atc && p.atc) cur.atc = p.atc;
  }
  for (const a of aktif) {
    if (!a.gtin || !a.name) continue;
    const cur = map.get(a.gtin);
    if (cur) {
      cur.rx = a.rx ?? '';
      cur.st = 'a';
      if (!cur.atc && a.atc) cur.atc = a.atc;
      if (!cur.ing && a.ing) cur.ing = a.ing;
    } else {
      map.set(a.gtin, { gtin: a.gtin, name: a.name, ing: a.ing ?? '', atc: a.atc ?? '', rx: a.rx ?? '', st: 'a' });
    }
  }
  return [...map.values()]
    .sort((x, y) => (x.gtin < y.gtin ? -1 : x.gtin > y.gtin ? 1 : 0))
    .map((o) => COLS.map((c) => o[c]));
}

/** İki satır kümesi arasındaki fark: eklenen/değişen satırlar + silinen barkodlar. */
export function diffRows(oldRows, newRows) {
  const old = new Map(oldRows.map((r) => [r[0], r.join(SEP)]));
  const seen = new Set();
  const up = [];
  for (const r of newRows) {
    seen.add(r[0]);
    if (old.get(r[0]) !== r.join(SEP)) up.push(r);
  }
  const del = [];
  for (const k of old.keys()) if (!seen.has(k)) del.push(k);
  return { up, del };
}

/** Farkı satır kümesine uygular (uygulamadaki mantığın eşi; testte tutarlılık için). */
export function applyDelta(rows, delta) {
  const map = new Map(rows.map((r) => [r[0], r]));
  for (const k of delta.del ?? []) map.delete(k);
  for (const r of delta.up ?? []) map.set(r[0], r);
  return [...map.values()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

/**
 * Yeni liste yayımlanabilir mi? Kaynak bozuk/yarım geldiyse (satır sayısı sert düştüyse)
 * yayımlamayız; uygulamalar eldeki listeyle devam eder.
 */
export function sanityCheck(oldCount, newCount) {
  if (newCount < 5000) return `çok az kayıt (${newCount})`;
  if (oldCount > 0 && newCount < oldCount * 0.9) return `kayıt sayısı yüzde 10'dan fazla düştü (${oldCount} → ${newCount})`;
  return null;
}

/** Sayfa HTML'inden en yeni (ilk) .xlsx bağlantısını bulur; `hint` eşleşen varsa onu yeğler. */
export function findXlsxLink(html, hint) {
  const links = [...html.matchAll(/href="([^"]+\.xlsx)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  const mod = links.filter((l) => /dynamicModulesAttachment/i.test(l));
  return mod.find((l) => hint.test(l)) ?? mod[0] ?? null;
}
