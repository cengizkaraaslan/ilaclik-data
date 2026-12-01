/**
 * TİTCK listelerinden ilaç kataloğu üretir → docs/ (GitHub Pages).
 *
 * Kaynaklar (ikisi de haftalık yayımlanır):
 *  - Ruhsatlı Beşeri Tıbbi Ürünler Listesi  (titck.gov.tr/dinamikmodul/85): barkod, ad, etkin madde, ATC
 *  - SKRS E-Reçete İlaç Listesi             (titck.gov.tr/dinamikmodul/43): aktif/pasif durumu, reçete türü
 *
 * Çıktılar:
 *  - docs/catalog.json     tam liste        { v, date, cols, rows }
 *  - docs/version.json     küçük sürüm bilgisi { v, date, count, minDelta }
 *  - docs/delta/<v>.json   (v-1 → v) farkı  { v, from, up, del }
 *
 * Liste değişmediyse hiçbir dosyaya dokunmaz. Kaynak bozuk görünüyorsa (satır sayısı sert
 * düştüyse) hata koduyla çıkar ve yayımlamaz.
 *
 * Yerel deneme için indirme atlanabilir, çıktı başka klasöre yazılabilir:
 *   RUHSAT_XLSX=... SKRS_XLSX=... OUT_DIR=... node scripts/build.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ExcelJS from 'exceljs';

import { clean, cleanGtin, COLS, diffRows, findCol, findXlsxLink, mergeSources, rxCode, sanityCheck } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : path.join(ROOT, 'docs');
const TMP = path.join(ROOT, '.tmp');
const KEEP_DELTAS = 12; // bundan eski sürümdeki telefonlar tam listeyi indirir

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const SOURCES = {
  ruhsat: { page: 'https://www.titck.gov.tr/dinamikmodul/85', hint: /ruhsat/i, env: 'RUHSAT_XLSX' },
  skrs: { page: 'https://www.titck.gov.tr/dinamikmodul/43', hint: /skrs|recet/i, env: 'SKRS_XLSX' },
};

async function fetchRetry(url, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
    }
  }
  throw new Error(`${url} indirilemedi: ${last?.message ?? last}`);
}

/** Kaynağın en yeni xlsx dosyasını indirir (ya da ortam değişkenindeki yerel dosyayı kullanır). */
async function obtain(key) {
  const src = SOURCES[key];
  const local = process.env[src.env];
  if (local) return { file: local, url: `yerel:${path.basename(local)}` };

  const html = await (await fetchRetry(src.page)).text();
  const url = findXlsxLink(html, src.hint);
  if (!url) throw new Error(`${src.page} sayfasında xlsx bağlantısı bulunamadı (sayfa yapısı değişmiş olabilir)`);
  const buf = Buffer.from(await (await fetchRetry(url)).arrayBuffer());
  await fs.mkdir(TMP, { recursive: true });
  const file = path.join(TMP, `${key}.xlsx`);
  await fs.writeFile(file, buf);
  console.log(`${key}: ${url} (${(buf.length / 1e6).toFixed(1)} MB)`);
  return { file, url };
}

function cellText(cell) {
  let v = cell.value;
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') v = v.text ?? v.result ?? (v.richText ? v.richText.map((x) => x.text).join('') : '');
  return clean(v);
}

/**
 * Sayfada başlık satırını (ilk 10 satır içinde `mustHave` sütunlarının hepsini içeren) bulur ve
 * altındaki satırları `pick` eşlemesine göre nesnelere çevirir.
 */
function readSheet(ws, wanted) {
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const headers = [];
    ws.getRow(r).eachCell({ includeEmpty: true }, (c, i) => (headers[i] = cellText(c)));
    const cols = {};
    let ok = true;
    for (const [field, needles] of Object.entries(wanted)) {
      cols[field] = findCol(Array.from(headers, (h) => h ?? ''), ...needles);
      if (cols[field] < 0 && field !== 'rx' && field !== 'ing') ok = false;
    }
    if (!ok) continue;
    const out = [];
    for (let i = r + 1; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      const get = (f) => (cols[f] >= 0 ? cellText(row.getCell(cols[f])) : '');
      const name = get('name');
      if (!name) continue;
      out.push({ gtin: cleanGtin(get('gtin')), name, ing: get('ing'), atc: get('atc').toUpperCase().replace(/\s/g, ''), rx: rxCode(get('rx')) });
    }
    return out;
  }
  throw new Error(`"${ws.name}" sayfasında beklenen başlıklar bulunamadı (dosya biçimi değişmiş olabilir)`);
}

function sheetBy(wb, re) {
  const ws = wb.worksheets.find((s) => re.test(s.name.toLocaleLowerCase('tr-TR')));
  if (!ws) throw new Error(`Sayfa bulunamadı: ${re} (mevcut: ${wb.worksheets.map((s) => s.name).join(', ')})`);
  return ws;
}

async function readJson(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

const writeJson = (file, data) => fs.writeFile(file, JSON.stringify(data));

async function main() {
  const [ruhsatSrc, skrsSrc] = [await obtain('ruhsat'), await obtain('skrs')];

  const wbR = new ExcelJS.Workbook();
  await wbR.xlsx.readFile(ruhsatSrc.file);
  const ruhsat = readSheet(wbR.worksheets[0], {
    gtin: ['barkod'],
    name: ['ürün adı', 'ilaç adı'],
    ing: ['etkin madde', 'etken madde'],
    atc: ['atc kodu'],
  });

  const wbS = new ExcelJS.Workbook();
  await wbS.xlsx.readFile(skrsSrc.file);
  const skrsCols = { gtin: ['barkod'], name: ['ilaç adı', 'ürün adı'], ing: ['atc adı'], atc: ['atc kodu'], rx: ['reçete'] };
  const aktif = readSheet(sheetBy(wbS, /^aktif/), skrsCols);
  const pasif = readSheet(sheetBy(wbS, /^pasif ürün/), skrsCols);

  const rows = mergeSources(ruhsat, aktif, pasif);
  console.log(`ruhsat ${ruhsat.length}, skrs aktif ${aktif.length}, pasif ${pasif.length} → katalog ${rows.length}`);

  await fs.mkdir(path.join(OUT, 'delta'), { recursive: true });
  const prev = await readJson(path.join(OUT, 'catalog.json'));
  const prevRows = prev?.rows ?? [];

  const problem = sanityCheck(prevRows.length, rows.length);
  if (problem) {
    console.error(`YAYIMLANMADI: ${problem}`);
    process.exit(1);
  }

  const delta = diffRows(prevRows, rows);
  if (prev && delta.up.length === 0 && delta.del.length === 0) {
    console.log('Değişiklik yok; dosyalara dokunulmadı.');
    return;
  }

  const v = (prev?.v ?? 0) + 1;
  const date = new Date().toISOString().slice(0, 10);
  await writeJson(path.join(OUT, 'catalog.json'), { v, date, cols: COLS, rows });
  if (prev) await writeJson(path.join(OUT, 'delta', `${v}.json`), { v, from: prev.v, up: delta.up, del: delta.del });

  // Eski farkları temizle; elde kalan en eski farkın "from" sürümü = minDelta.
  const files = (await fs.readdir(path.join(OUT, 'delta'))).filter((f) => /^\d+\.json$/.test(f));
  const versions = files.map((f) => parseInt(f, 10)).sort((a, b) => a - b);
  for (const old of versions.filter((n) => n <= v - KEEP_DELTAS)) await fs.rm(path.join(OUT, 'delta', `${old}.json`));
  const kept = versions.filter((n) => n > v - KEEP_DELTAS);
  const minDelta = kept.length ? kept[0] - 1 : v;

  await writeJson(path.join(OUT, 'version.json'), { v, date, count: rows.length, minDelta });
  await fs.writeFile(path.join(OUT, '.nojekyll'), '');
  console.log(`Sürüm ${v} yayımlandı: ${rows.length} ürün, +${delta.up.length} eklenen/değişen, -${delta.del.length} silinen.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
