/**
 * Takviye (gıda takviyesi / sporcu besini) barkod kataloğu → docs/takviye/ (GitHub Pages).
 *
 * Kaynak: çok markalı bir takviye mağazasının herkese açık ürün sayfaları. Site haritasındaki
 * ürünler YAVAŞÇA gezilir; her sayfadan barkod, ad, marka ve kategori okunur. Yalnızca mağazanın
 * "Vitamin ve Sağlık" kategorisindeki ürünler kataloğa alınır (kozmetik, bakım vb. alınmaz).
 *
 * Siteye yük olmaması için:
 *  - Her ürün sayfası bir kez açılır; sonuç data/takviye-state.json'da saklanır.
 *  - Sonraki çalıştırmalarda yalnız YENİ ürünler ve uzun süredir bakılmamış takviyeler açılır.
 *  - İstekler arasında bekleme vardır; engellenme belirtisinde (art arda hata) iş durur ve
 *    hiçbir şey yayımlanmaz.
 *
 * Çıktılar (ilaç kataloğuyla aynı düzen; uygulama aynı fark mantığını kullanır):
 *  - docs/takviye/catalog.json    { v, date, cols, rows }
 *  - docs/takviye/version.json    { v, date, count, minDelta }
 *  - docs/takviye/delta/<v>.json  { v, from, up, del }
 *
 * Ortam değişkenleri (deneme için): MAX_PAGES, BUDGET_MIN, DELAY_MS, OUT_DIR, STATE_FILE
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { diffRows } from './lib.mjs';
import { parseBreadcrumb, parseProductPage, parseSitemap, supplementCategory } from './takviye-lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : path.join(ROOT, 'docs', 'takviye');
const STATE = process.env.STATE_FILE ? path.resolve(process.env.STATE_FILE) : path.join(ROOT, 'data', 'takviye-state.json');

const SITE = 'https://vitaminbox.com.tr';
const SITEMAP = `${SITE}/products.xml`;
const UA = 'Mozilla/5.0 (compatible; ilaclik-katalog/1.0; haftalik urun barkod listesi)';
export const COLS = ['gtin', 'name', 'brand', 'cat'];

const DELAY_MS = Number(process.env.DELAY_MS ?? 700);
const BUDGET_MS = Number(process.env.BUDGET_MIN ?? 150) * 60000;
const MAX_PAGES = Number(process.env.MAX_PAGES ?? 1e9);
/** Kataloğa alınmış bir ürün bu kadar gün sonra yeniden okunur (ad/barkod değişmiş olabilir). */
const REFRESH_DAYS = 45;
const REFRESH_MAX = 300;
const KEEP_DELTAS = 12;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);
const daysSince = (d) => (Date.now() - Date.parse(`${d}T00:00:00Z`)) / 86400000;

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xml' }, signal: AbortSignal.timeout(40000) });
  return { status: res.status, text: res.ok ? await res.text() : '' };
}

async function readJson(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function main() {
  const started = Date.now();
  const sm = await get(SITEMAP);
  if (sm.status !== 200) throw new Error(`site haritası okunamadı: HTTP ${sm.status}`);
  const paths = parseSitemap(sm.text).map((u) => new URL(u.loc).pathname);
  if (paths.length < 500) throw new Error(`site haritası şüpheli derecede kısa: ${paths.length}`);
  const inSitemap = new Set(paths);

  // Durum: yol → { k: 1 (takviye, kataloğa alındı) | 0 (alınmadı), d: son bakılan gün, rows?: satırlar }
  const state = (await readJson(STATE))?.pages ?? {};
  let removed = 0;
  for (const p of Object.keys(state)) {
    if (!inSitemap.has(p)) {
      delete state[p];
      removed++;
    }
  }

  const fresh = paths.filter((p) => !state[p]);
  const stale = paths.filter((p) => state[p]?.k === 1 && daysSince(state[p].d) > REFRESH_DAYS).slice(0, REFRESH_MAX);
  const todo = [...fresh, ...stale].slice(0, MAX_PAGES);
  console.log(`site haritası ${paths.length} ürün | yeni ${fresh.length}, tazelenecek ${stale.length}, kaldırılan ${removed} | bu çalıştırmada açılacak: ${todo.length}`);

  let ok = 0;
  let failed = 0;
  let streak = 0;
  let kept = 0;
  let stoppedEarly = false;
  for (const p of todo) {
    if (Date.now() - started > BUDGET_MS) {
      stoppedEarly = true;
      break;
    }
    let r;
    try {
      r = await get(SITE + p);
    } catch (e) {
      r = { status: 0, text: '' };
    }
    if (r.status === 200) {
      ok++;
      streak = 0;
      const product = parseProductPage(r.text);
      const cat = product ? supplementCategory(parseBreadcrumb(r.text)) : null;
      if (product && cat !== null) {
        state[p] = { k: 1, d: today(), rows: product.barcodes.map((g) => [g, product.name, product.brand, cat]) };
        kept++;
      } else {
        state[p] = { k: 0, d: today() };
      }
    } else if (r.status === 404 || r.status === 410) {
      streak = 0;
      state[p] = { k: 0, d: today() };
    } else {
      failed++;
      streak++;
      // Engellenme belirtisi: art arda çok hata ya da yüksek hata oranı → dur, yayımlama.
      if (streak >= 15 || (ok + failed >= 60 && failed / (ok + failed) > 0.3)) {
        throw new Error(`siteye erişim bozuldu (son durum HTTP ${r.status}; ${failed} hata / ${ok + failed} istek). Yayımlanmadı.`);
      }
    }
    await sleep(DELAY_MS);
  }
  const remaining = paths.filter((p) => !state[p]).length;
  console.log(`açılan ${ok + failed} (başarılı ${ok}, hata ${failed}) | bu çalıştırmada kataloğa giren ${kept} | henüz bakılmamış ${remaining}${stoppedEarly ? ' (süre doldu, kalanı sonraki çalıştırmada)' : ''}`);

  await fs.mkdir(path.dirname(STATE), { recursive: true });
  await fs.writeFile(STATE, JSON.stringify({ updated: today(), pages: state }));

  // Katalog satırları: barkoda göre tekil (ilk gelen kalır) ve sıralı.
  const map = new Map();
  for (const p of paths) {
    for (const row of state[p]?.rows ?? []) if (!map.has(row[0])) map.set(row[0], row);
  }
  const rows = [...map.values()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  await fs.mkdir(path.join(OUT, 'delta'), { recursive: true });
  const prev = await readJson(path.join(OUT, 'catalog.json'));
  const prevRows = prev?.rows ?? [];
  if (prevRows.length > 200 && rows.length < prevRows.length * 0.7) {
    throw new Error(`kayıt sayısı sert düştü (${prevRows.length} → ${rows.length}). Yayımlanmadı.`);
  }
  if (rows.length === 0) {
    console.log('Kataloğa girecek ürün yok; yayımlanmadı.');
    return;
  }
  const delta = diffRows(prevRows, rows);
  if (prev && delta.up.length === 0 && delta.del.length === 0) {
    console.log(`Değişiklik yok (${rows.length} ürün); katalog dosyalarına dokunulmadı.`);
    return;
  }

  const v = (prev?.v ?? 0) + 1;
  await fs.writeFile(path.join(OUT, 'catalog.json'), JSON.stringify({ v, date: today(), cols: COLS, rows }));
  if (prev) await fs.writeFile(path.join(OUT, 'delta', `${v}.json`), JSON.stringify({ v, from: prev.v, up: delta.up, del: delta.del }));
  const versions = (await fs.readdir(path.join(OUT, 'delta')))
    .filter((f) => /^\d+\.json$/.test(f))
    .map((f) => parseInt(f, 10))
    .sort((a, b) => a - b);
  for (const old of versions.filter((n) => n <= v - KEEP_DELTAS)) await fs.rm(path.join(OUT, 'delta', `${old}.json`));
  const keptDeltas = versions.filter((n) => n > v - KEEP_DELTAS);
  await fs.writeFile(
    path.join(OUT, 'version.json'),
    JSON.stringify({ v, date: today(), count: rows.length, minDelta: keptDeltas.length ? keptDeltas[0] - 1 : v }),
  );

  const brands = new Map();
  for (const r of rows) brands.set(r[2] || '(marka yok)', (brands.get(r[2] || '(marka yok)') ?? 0) + 1);
  const top = [...brands].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${k}(${n})`).join(', ');
  console.log(`Takviye kataloğu sürüm ${v}: ${rows.length} barkod, ${brands.size} marka, +${delta.up.length} / -${delta.del.length}`);
  console.log(`En çok ürünü olan markalar: ${top}`);
}

main().catch((e) => {
  console.error(String(e?.message ?? e));
  process.exit(1);
});
