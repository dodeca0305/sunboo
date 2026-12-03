// 資産所在地ウィジェットの合成ブラウザQA。実コンポーネントを/private/tmpの隔離フィクスチャへwebpackで束ね、
// 外部通信を全遮断したChromiumで操作する。認証・本番・.envには触れない。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const REPO = process.cwd();
const require = createRequire(path.join(REPO, 'package.json'));
const webpack = require('next/dist/compiled/webpack/webpack').webpack;
// 既定値は従来どおり。並行作業の衝突回避や証跡の保存先指定のためだけに上書きできる。
const FIX = process.env.ASSET_QA_FIXTURE || '/private/tmp/sunboo-asset-destination-fixture';
const OUT = process.env.ASSET_QA_OUT || path.join(REPO, 'test-results');
rmSync(FIX, { recursive: true, force: true });
mkdirSync(FIX, { recursive: true });
mkdirSync(OUT, { recursive: true });

// 最小のTS変換ローダー（型検査なし）。
writeFileSync(path.join(FIX, 'loader.cjs'), `const ts=require(${JSON.stringify(path.join(REPO, 'node_modules/typescript'))});
module.exports=function(src){return ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2019,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;};`);
writeFileSync(path.join(FIX, 'entry.tsx'), `import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import AssetSubmissionDestination from '@/components/AssetSubmissionDestination';
function App(){const [d,setD]=useState(false);return <div style={{padding:16}}>
<button id="toggle" onClick={()=>setD(!d)}>toggle</button>
<div id="w1"><AssetSubmissionDestination disabled={d}/></div>
<div id="w2"><AssetSubmissionDestination/></div></div>;}
createRoot(document.getElementById('root')!).render(<App/>);`);
writeFileSync(path.join(FIX, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:sans-serif}.form-input{border:1px solid #333;padding:4px}.btn-secondary{border:1px solid #333;padding:4px 8px;margin:4px 0}</style><div id="root"></div><script src="bundle.js"></script>');

await new Promise((resolve, reject) => webpack({
  mode: 'development', devtool: false, context: REPO, entry: path.join(FIX, 'entry.tsx'),
  output: { path: FIX, filename: 'bundle.js' },
  resolve: { extensions: ['.tsx', '.ts', '.js'], alias: { '@': path.join(REPO, 'src') }, modules: [path.join(REPO, 'node_modules')] },
  resolveLoader: { modules: [path.join(REPO, 'node_modules')] },
  module: { rules: [{ test: /\.tsx?$/, use: path.join(FIX, 'loader.cjs') }] },
}, (err, stats) => err ? reject(err) : stats.hasErrors() ? reject(new Error(stats.toString('errors-only'))) : resolve()));

// 見た目の文言全体を複製せず、所在地に応じた確認結果と未完了の範囲を検証。
// 2026-12-03にR9手引・掲載用紙を確認した6市（63区）。期待値は画面コードから読まず、ここで独立に持つ。
const SIX_R9 = {
  北九州市: { wards: 7, pdf: 'https://www.city.kitakyushu.lg.jp/files/000820838.pdf', pages: '9ページ', items: 2, scope: /自社用紙で電算申告/, cond: /市の申告書を一緒に提出/ },
  千葉市: { wards: 6, pdf: 'https://www.city.chiba.jp/zaiseikyoku/zeimu/tobushizei/hojin/documents/r9syoukyakusisanntebiki.pdf', pages: '7ページ', items: 3, scope: /電算処理で全資産/, cond: /所有者コード（11桁）/ },
  静岡市: { wards: 3, pdf: 'https://www.city.shizuoka.lg.jp/documents/49644/reiwa9tebiki.pdf', pages: '13～14ページ', items: 3, scope: /独自用紙・電算処理/, cond: /整理番号を転記/ },
  名古屋市: { wards: 16, pdf: 'https://www.city.nagoya.jp/_res/projects/default_project/_page_/001/011/956/r9sinnkokunotebiki.pdf', pages: '11ページ', items: 2, scope: /独自様式/, cond: /二次元コード.*電子申告では同封不要/ },
  大阪市: { wards: 24, pdf: 'https://www.city.osaka.lg.jp/zaisei/cmsfiles/contents/0000004/4501/R9shinkokunotebiki.pdf', pages: '7～8ページ', items: 3, scope: /一般申告・電算処理/, cond: /ハガキが届いている場合.*申告書に添付.*A4横の第26号様式.*手引8ページ.*別途計算書/s },
  堺市: { wards: 7, pdf: 'https://www.city.sakai.lg.jp/benri/download/download_shimin/mokuteki/kurashi/zeikin/koteishisan/syoukyakushishanshinkoku.files/r9shinkokutebiki.pdf', pages: '10～11ページ', items: 3, scope: /一般申告・電算処理/, cond: /条項別の集計表.*可能な限り/s, linkName: '手引 10・11ページ（PDF・別タブ）' },
};
const R9_PREP_CITIES = ['札幌市', '京都市', '新潟市', ...Object.keys(SIX_R9)];
function assertFormGuidance(text, city) {
  assert.match(text, city === '札幌市' ? /2026\/11\/27確認/ : city === '京都市' ? /2026\/11\/28確認/ : city === '新潟市' || SIX_R9[city] ? /2026\/12\/03確認/ : /2026\/11\/25確認/);
  assert.doesNotMatch(text, /公開を確認できていません|提出準備完了|令和9年度の様式を使えます/);
  if (city === '大阪市') {
    assert.match(text, /令和9年度は、市が現在掲載している申告用紙を使います。手引と記入方法を確認できます/);
    assert.doesNotMatch(text, /使えるか確認中|年度欄は空欄|令和8年度|令和9年度用を確認中|旧用紙|どの用紙でも|令和10/);
  } else if (city === '新潟市') {
    assert.ok(text.includes(NIIGATA_R9.notice));
    assert.doesNotMatch(text, /使えるか確認中|年度欄は空欄|令和8年度|旧用紙|どの用紙でも|使えます|令和10|2026\/11\/25確認/);
  } else if (SIX_R9[city]) {
    assert.match(text, /令和9年度の手引と、市が掲載している申告用紙を確認できます/);
    assert.doesNotMatch(text, /使えるか確認中|年度欄は空欄|令和8年度|旧用紙|どの用紙でも|使えます|令和10/);
  } else if (city === '京都市') {
    assert.match(text, /令和9年度の手引と、市が掲載している申告用紙を確認できます/);
    assert.doesNotMatch(text, /使えるか確認中|年度欄は空欄|令和8年度|2026\/11\/2[57]確認|旧用紙|どの用紙でも/);
  } else if (city === '札幌市') {
    assert.match(text, /令和9年度の手引.*申告用紙を確認できます/);
    assert.doesNotMatch(text, /使えるか確認中|令和8年度/);
  } else if (city === '横浜市') {
    assert.match(text, /現行の申告書・明細書で準備できます/);
    assert.match(text, /令和9年度の手引は確認中/);
    assert.doesNotMatch(text, /年度欄は空欄|入力済み|届いていなければ|令和8年度/);
  } else if (city === '岡山市') {
    assert.match(text, /Excelには年度「8」が入力済み/);
    assert.match(text, /令和9年度の利用方法を確認中/);
    assert.doesNotMatch(text, /年度欄は空欄|準備できます|届いていなければ/);
  } else if (city === '仙台市') {
    assert.match(text, /申告書が届いていなければ.*入手案内/);
    assert.match(text, /令和9年度の案内は確認中/);
    assert.doesNotMatch(text, /年度欄は空欄|準備できます|入力済み/);
  } else {
    assert.match(text, /年度欄は空欄/);
    assert.match(text, /令和9年度に使えるか確認中/);
    assert.doesNotMatch(text, /準備できます|入力済み|届いていなければ|令和8年度/);
  }
}

const browser = await chromium.launch({ headless: true });
// 期待値は画面コードの鏡ではなく、別ファイル（SQLパッチ・公開マスタSQL）から読む。
const PATCH = readFileSync(path.join(REPO, 'scripts/sql/20261119-designated-cities-stage1.sql'), 'utf8');
const GEO = readFileSync(path.join(REPO, 'supabase/migration_designated_cities_geography.sql'), 'utf8');
const STAGE1 = ['仙台市', 'さいたま市', '千葉市'].map((city) => {
  const m = PATCH.match(new RegExp(`\\('${city}', '\\d+', '\\d+', '([^']+)', '([^']+)',\\s*'([^']+)', '([^']+)',\\s*'([^']+)'`));
  assert.ok(m, city);
  const [, office, postal, address, phone, url] = m;
  const wards = [...GEO.matchAll(new RegExp(`'(\\d{6})','${city}([^']+)'`, 'g'))].map((x) => [x[1], x[2]]);
  return { city, office, postal, address, phone, url, wards };
});
assert.deepEqual(STAGE1.map((c) => c.wards.length), [5, 10, 6]);
// 第2弾（横浜市・川崎市・相模原市）：窓口・URLは第2弾SQLパッチ、区コード・区名は公開マスタSQLから読む。
const PATCH2 = readFileSync(path.join(REPO, 'scripts/sql/20261119-designated-cities-stage2.sql'), 'utf8');
const STAGE2_NOTE = {
  横浜市: '資産がある区ごとに書類を用意し、この提出先へ出します。',
  川崎市: '資産がある区ごとに書類を用意します。電話は川崎区・幸区が1321、その他5区が1322です。',
  相模原市: '資産がある区ごとに書類を用意し、この提出先へ郵送します。',
};
const STAGE2 = ['横浜市', '川崎市', '相模原市'].map((city) => {
  const m = PATCH2.match(new RegExp(`\\('${city}', ARRAY\\[[^\\]]+\\], '14', '([^']+)', '([^']+)',\\s*'([^']+)', '([^']+)',\\s*'([^']+)'`));
  assert.ok(m, city);
  const [, office, postal, address, phone, url] = m;
  const snap = PATCH2.match(new RegExp(`'(\\{"patch":"designated-cities-stage2-20261119"[^']*"form_page_url":"([^"]+)"[^']*\\})'::jsonb`, 'g')).find((x) => x.includes(url));
  assert.ok(snap, city + ' snapshot');
  const formUrl = snap.match(/"form_page_url":"([^"]+)"/)[1];
  assert.notEqual(formUrl, url); // 様式案内の遷移先は公式ページURLと別
  const wards = [...GEO.matchAll(new RegExp(`'(\\d{6})','${city}([^']+)'`, 'g'))].map((x) => [x[1], x[2]]);
  return { city, office, postal, address, phone, url, formUrl, note: STAGE2_NOTE[city], wards };
});
assert.deepEqual(STAGE2.map((c) => c.wards.length), [18, 7, 3]);
assert.equal(STAGE2[1].formUrl, 'https://www.city.kawasaki.jp/230/page/0000053635.html');
assert.equal(STAGE2[1].phone, '044-200-1321／044-200-1322');
// 第3弾（新潟市・静岡市・浜松市）：窓口・URLは第3弾SQLパッチ、区コード・区名は公開マスタSQLから読む。
// 様式案内の遷移先は3市とも公式ページURLと同じで正しい（別URLを要求しない）。
const PATCH3 = readFileSync(path.join(REPO, 'scripts/sql/20261119-designated-cities-stage3.sql'), 'utf8');
const STAGE3_NOTE = {
  新潟市: '資産がある区ごとに書類を用意し、この提出先へ出します。区役所・出張所では受け付けていません。',
  静岡市: '資産がある区ごとに書類を用意し、この提出先へ出します。',
  浜松市: '資産がある区ごとに書類を用意し、郵送はこの提出先へ出します。',
};
const STAGE3 = ['新潟市', '静岡市', '浜松市'].map((city) => {
  const m = PATCH3.match(new RegExp(`\\('${city}', ARRAY\\[[^\\]]+\\], '\\d+', '([^']+)', '([^']+)',\\s*'([^']+)', '([^']+)',\\s*'([^']+)'`));
  assert.ok(m, city);
  const [, office, postal, address, phone, url] = m;
  const snap = PATCH3.match(/'(\{"patch":"designated-cities-stage3-20261119"[^']*\})'::jsonb/g).find((x) => x.includes(`"contact_filing_url":"${url}"`));
  assert.ok(snap, city + ' snapshot');
  const formUrl = snap.match(/"form_page_url":"([^"]+)"/)[1];
  const wards = [...GEO.matchAll(new RegExp(`'(\\d{6})','${city}([^']+)'`, 'g'))].map((x) => [x[1], x[2]]);
  return { city, office, postal, address, phone, url, formUrl, note: STAGE3_NOTE[city], wards };
});
assert.deepEqual(STAGE3.map((c) => c.wards.length), [8, 3, 3]);
assert.equal(STAGE3[0].phone, '025-226-2277');
// 新潟市の様式案内の遷移先は令和9年度の市の案内ページ（2026-12-03確認）。窓口の公式URL（電子申請）とは別。DBの窓口値は変更しない。
const NIIGATA_R9 = {
  form: 'https://www.city.niigata.lg.jp/kurashi/zei/siraberu/koteishisan/sinkoku.html',
  pdf: 'https://www.city.niigata.lg.jp/kurashi/zei/siraberu/koteishisan/sinkoku.files/2027TEBIKIZENTAI.pdf.pdf',
  pdfLabel: '令和9年度手引 10・11・18・22ページ（PDF・別タブ）',
  notice: '令和9年度の手引を確認できます。申告用紙は市の案内から入手してください（2026/12/03確認）。',
  items: [/一般方式の初回は申告書と全資産の明細.*翌年以降は増減・訂正/, /電算申告は評価額等を計算し、毎年、申告書と全資産明細.*増減明細も提出できれば添付/, /特例の初回申告は、特例適用申告書と必要な添付書類/, /控えのコピーが使える案内は修正申告用です。翌年度の申告に使えるという意味ではありません/],
};
STAGE3[0].formUrl = NIIGATA_R9.form;
assert.notEqual(STAGE3[0].formUrl, STAGE3[0].url);
assert.deepEqual(STAGE3[2].wards.map((w) => w[1]), ['中央区', '浜名区', '天竜区']);
// 第4弾（名古屋市・京都市・大阪市）：窓口・URLは第4弾SQLパッチ、区コード・区名は公開マスタSQLから読む（別ファイルの独立期待値）。
// 名古屋のみ様式案内URLが公式ページと別。京都・大阪は同じで正しい。
const PATCH4 = readFileSync(path.join(REPO, 'scripts/sql/20261119-designated-cities-stage4.sql'), 'utf8');
const STAGE4_NOTE = {
  名古屋市: '資産がある区ごとに書類を用意し、金山市税事務所へ出します。2026年4月から全区の窓口が集約されています。',
  京都市: '資産がある区ごとに書類を用意し、この提出先へ出します。区役所・支所・出張所では受け付けていません。',
  大阪市: '資産がある区ごとに書類を用意し、郵送はこの提出先へ出します。区役所では受け付けていません。',
};
const STAGE4 = ['名古屋市', '京都市', '大阪市'].map((city) => {
  const m = PATCH4.match(new RegExp(`\\('${city}', ARRAY\\[[^\\]]+\\], '\\d+', '([^']+)', '([^']+)',\\s*'([^']+)', '([^']+)',\\s*'([^']+)'`));
  assert.ok(m, city);
  const [, office, postal, address, phone, url] = m;
  const snap = PATCH4.match(/'(\{"patch":"designated-cities-stage4-20261119"[^']*\})'::jsonb/g).find((x) => x.includes(`"contact_filing_url":"${url}"`));
  assert.ok(snap, city + ' snapshot');
  const formUrl = snap.match(/"form_page_url":"([^"]+)"/)[1];
  const wards = [...GEO.matchAll(new RegExp(`'(\\d{6})','${city}([^']+)'`, 'g'))].map((x) => [x[1], x[2]]);
  return { city, office, postal, address, phone, url, formUrl, note: STAGE4_NOTE[city], wards };
});
assert.deepEqual(STAGE4.map((c) => c.wards.length), [16, 11, 24]);
assert.equal(STAGE4[0].formUrl, 'https://www.city.nagoya.jp/kurashi/zeikin/1037356/1011931/1011953/1011956.html');
assert.notEqual(STAGE4[0].formUrl, STAGE4[0].url);
assert.equal(STAGE4[1].formUrl, STAGE4[1].url); assert.equal(STAGE4[2].formUrl, STAGE4[2].url);
assert.equal(STAGE4[2].phone, '06-4705-2941');
// 第5弾（堺市・神戸市・岡山市）：窓口・URLは第5弾SQLパッチ、区コード・区名は公開マスタSQLから読む（別ファイルの独立期待値）。
// 堺・岡山は様式案内URLが公式ページと別、神戸は同じで正しい。確認日は2026-11-20。
const PATCH5 = readFileSync(path.join(REPO, 'scripts/sql/20261120-designated-cities-stage5.sql'), 'utf8');
const STAGE5_NOTE = {
  堺市: '資産がある区ごとに書類を用意し、郵送はこの提出先へ出します。持参は各区の市税の窓口でも受け付けています。',
  神戸市: '資産がある区ごとに書類を用意し、この提出先へ郵送または持参します。法人市民税の提出先とは異なります。',
  岡山市: '資産がある区ごとに書類を用意し、この提出先へまとめて出します。区役所や市税事務所への提出ではありません。',
};
const STAGE5 = ['堺市', '神戸市', '岡山市'].map((city) => {
  const m = PATCH5.match(new RegExp(`\\('${city}', ARRAY\\[[^\\]]+\\], '\\d+', '([^']+)', '([^']+)',\\s*'([^']+)', '([^']+)',\\s*'([^']+)'`));
  assert.ok(m, city);
  const [, office, postal, address, phone, url] = m;
  const snap = PATCH5.match(/'(\{"patch":"designated-cities-stage5-20261120"[^']*\})'::jsonb/g).find((x) => x.includes(`"contact_filing_url":"${url}"`));
  assert.ok(snap, city + ' snapshot');
  const formUrl = snap.match(/"form_page_url":"([^"]+)"/)[1];
  const wards = [...GEO.matchAll(new RegExp(`'(\\d{6})','${city}([^']+)'`, 'g'))].map((x) => [x[1], x[2]]);
  return { city, office, postal, address, phone, url, formUrl, note: STAGE5_NOTE[city], wards };
});
assert.deepEqual(STAGE5.map((c) => c.wards.length), [7, 9, 4]);
assert.notEqual(STAGE5[0].formUrl, STAGE5[0].url);
assert.equal(STAGE5[1].formUrl, STAGE5[1].url);
assert.notEqual(STAGE5[2].formUrl, STAGE5[2].url);
const PATCH6 = readFileSync(path.join(REPO, 'scripts/sql/20261120-designated-cities-stage6.sql'), 'utf8');
const STAGE6_NOTE = {"広島市": "資産がある区ごとに書類を用意し、この提出先へ出します。区役所内の市税事務所家屋係・税務室でも受け付けています。", "熊本市": "資産がある区ごとに書類を用意し、郵送はこの提出先へまとめて出せます。窓口は本庁舎2階です。eLTAXは資産がある区ごとに送信します。"};
const STAGE6 = ['広島市', '熊本市'].map((city) => {
  const m = PATCH6.match(new RegExp(`\\('${city}', ARRAY\\[[^\\]]+\\], '\\d+', '([^']+)', '([^']+)',\\s*'([^']+)', '([^']+)',\\s*'([^']+)'`));
  assert.ok(m, city);
  const [, office, postal, address, phone, url] = m;
  const snap = PATCH6.match(/'(\{"patch":"designated-cities-stage6-20261120"[^']*\})'::jsonb/g).find((x) => x.includes(`"contact_filing_url":"${url}"`));
  assert.ok(snap, city + ' snapshot');
  const formUrl = snap.match(/"form_page_url":"([^"]+)"/)[1];
  const wards = [...GEO.matchAll(new RegExp(`'(\\d{6})','${city}([^']+)'`, 'g'))].map((x) => [x[1], x[2]]);
  return { city, office, postal, address, phone, url, formUrl, note: STAGE6_NOTE[city], wards };
});
assert.deepEqual(STAGE6.map((c) => c.wards.length), [8, 5]);
for (const c of STAGE6) assert.equal(c.formUrl, c.url);
// 札幌：公式照合値と既存の地理マスターから独立に期待値を組み立てる。
const SAPPORO = {
  "city": "札幌市",
  "office_name": "札幌市 中央市税事務所 固定資産税課 償却資産担当（庁舎6階）",
  "postal_code": "060-8572",
  "address": "北海道札幌市中央区南3条西11丁目（札幌市中央市税事務所庁舎6階）",
  "phone": "011-596-7303",
  "official_url": "https://www.city.sapporo.jp/s024/114194.html",
  "form_page_url": "https://www.city.sapporo.jp/s024/114194.html",
  "source_checked_on": "2026-11-25",
  "note": "資産がある区ごとに書類を用意し、中央市税事務所へ出します。他の市税事務所の固定資産税課でも受け付けています。"
};
const SAPPORO_WARDS = [...GEO.matchAll(/'(\d{6})','札幌市([^']+)'/g)].map(x=>[x[1],x[2]]);
assert.equal(SAPPORO_WARDS.length,10);
const results = [];
const blocked = [];
const ok = (n) => { results.push(n); console.log('PASS', n); };
try {
  for (const [name, vp] of [['pc', { width: 1280, height: 900 }], ['mobile', { width: 375, height: 800 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    // 外部通信は全遮断。file:のみ許可。
    await ctx.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('file:')) return r.continue(); blocked.push(u); return r.abort(); });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('file://' + path.join(FIX, 'index.html'));
    const w1 = page.locator('#w1'), w2 = page.locator('#w2');
    const sel = w1.locator('select');
    // 選択肢
    const groups = await sel.locator('optgroup').evaluateAll((g) => g.map((x) => [x.label, x.querySelectorAll('option').length]));
    assert.deepEqual(groups, [['福岡市', 7], ['北九州市', 7], ['仙台市', 5], ['さいたま市', 10], ['千葉市', 6], ['横浜市', 18], ['川崎市', 7], ['相模原市', 3], ['新潟市', 8], ['静岡市', 3], ['浜松市', 3], ['名古屋市', 16], ['京都市', 11], ['大阪市', 24], ['堺市', 7], ['神戸市', 9], ['岡山市', 4], ['広島市', 8], ['熊本市', 5], ['札幌市', 10]]);
    assert.equal(await sel.inputValue(), '');
    assert.equal(await w1.getByTestId('asset-destination-result').count(), 0);
    ok(`${name}: 20 optgroups [7,7,5,10,6,18,7,3,8,3,3,16,11,24,7,9,4,8,5,10], initial blank`);
    // 北九州小倉北
    await sel.selectOption('401064');
    const res = w1.getByTestId('asset-destination-result');
    const t = await res.innerText();
    assert.match(t, /北九州市 財政・変革局 税務部 固定資産税課 償却資産係（市役所6階）/);
    assert.match(t, /093-582-3210/); assert.match(t, /803-8501/);
    assertFormGuidance(t, '北九州市');
    const link = res.getByRole('link', { name: '北九州市の公式案内を開く（別タブ）' });
    assert.equal(await link.getAttribute('href'), 'https://www.city.kitakyushu.lg.jp/contents/924_00364.html');
    const nl = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
    assert.equal(await nl.getAttribute('href'), 'https://www.city.kitakyushu.lg.jp/contents/division260list.html');
    for (const l of [link, nl]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); }
    // 注意書きは折り畳みの外で可視
    assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
    assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
    assert.doesNotMatch(t, /福岡市/);
    ok(`${name}: Kitakyushu office/link/notice/attrs`);
    await page.screenshot({ path: path.join(OUT, `asset-destination-kitakyushu-${name}.png`), fullPage: true });
    // 福岡城南へ切替
    await sel.selectOption('401366');
    const t2 = await res.innerText();
    assert.match(t2, /福岡市 財政局 資産課税課/); assert.match(t2, /092-292-2479/);
    assert.doesNotMatch(t2, /北九州/); assertFormGuidance(t2, '福岡市');
    assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
    assert.equal(await res.getByRole('link', { name: '福岡市の公式案内を開く（別タブ）' }).getAttribute('href'), 'https://www.city.fukuoka.lg.jp/zaisei/zeisei/life/koteisisanzei/003.html');
    ok(`${name}: switch to Fukuoka 401366 resets office/link/notice`);
    await page.screenshot({ path: path.join(OUT, `asset-destination-fukuoka-${name}.png`), fullPage: true });
    // 第1弾3市：全21区で窓口・電話・リンク・R9案内（日付11/19）を、SQLパッチ側の値と照合
    for (const c of STAGE1) {
      for (const [code, ward] of c.wards) {
        await sel.selectOption(code);
        assert.equal(await sel.locator('option:checked').innerText(), c.city + ward);
        const tt = await res.innerText();
        assert.ok(tt.includes(c.office), `${code} office`);
        assert.ok(tt.includes(`〒${c.postal}`) && tt.includes(c.address) && tt.includes(`電話：${c.phone}`), `${code} contact`);
        assert.match(tt, /資産がある区ごとに書類を用意し、この提出先へ出します。/);
        assertFormGuidance(tt, c.city);
                assert.doesNotMatch(tt, /福岡|北九州|11\/18/);
        const l1 = res.getByRole('link', { name: `${c.city}の公式案内を開く（別タブ）` });
        assert.equal(await l1.getAttribute('href'), c.url);
        const l2 = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
        assert.equal(await l2.getAttribute('href'), c.url);
        for (const l of [l1, l2]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); }
        assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-19'), `${code} date`);
        await w1.getByTestId('asset-office-source').locator('summary').click();
      }
      await sel.selectOption(c.wards[0][0]);
      await page.screenshot({ path: path.join(OUT, `asset-destination-${c.city === '仙台市' ? 'sendai' : c.city === 'さいたま市' ? 'saitama' : 'chiba'}-${name}.png`), fullPage: true });
    }
    ok(`${name}: Sendai/Saitama/Chiba all 21 wards match SQL-patch values, form guidance (Chiba R9 12/03, others 11/25), links safe`);
    // 第2弾3市：全28区で窓口・電話・注記・R9案内・リンクを、SQLパッチ/公開マスタ側の値と照合
    const SHOT = { 横浜市: 'yokohama', 川崎市: 'kawasaki', 相模原市: 'sagamihara' };
    for (const c of STAGE2) {
      for (const [code, ward] of c.wards) {
        await sel.selectOption(code);
        assert.equal(await sel.locator('option:checked').innerText(), c.city + ward);
        const tt = await res.innerText();
        assert.ok(tt.includes(c.office), `${code} office`);
        assert.ok(tt.includes(`〒${c.postal}`) && tt.includes(c.address) && tt.includes(`電話：${c.phone}`), `${code} contact`);
        assert.ok(tt.includes(c.note), `${code} note`);
        assertFormGuidance(tt, c.city);
        assert.doesNotMatch(tt, /福岡|北九州|仙台|さいたま|千葉|11\/18|未公開|未確認/);
        if (c.city === '川崎市') assert.ok(tt.includes('044-200-1321') && tt.includes('044-200-1322'));
        const l1 = res.getByRole('link', { name: `${c.city}の公式案内を開く（別タブ）` });
        assert.equal(await l1.getAttribute('href'), c.url);
        const l2 = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
        assert.equal(await l2.getAttribute('href'), c.formUrl);
        for (const l of [l1, l2]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); assert.match(await l.getAttribute('href'), /^https:\/\//); }
        assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
        assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-19'), `${code} date`);
        await w1.getByTestId('asset-office-source').locator('summary').click();
      }
      await sel.selectOption(c.wards[0][0]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${c.city} no horizontal scroll`);
      await page.screenshot({ path: path.join(OUT, `asset-destination-${SHOT[c.city]}-${name}.png`), fullPage: true });
    }
    ok(`${name}: Yokohama/Kawasaki/Sagamihara all 28 wards match SQL-patch/geography values, note, form guidance 11/25, forms-index links safe`);
    // 第3弾3市：全14区で窓口・電話・注記・R9案内・リンクを、SQLパッチ/公開マスタ側の値と照合
    const SHOT3 = { 新潟市: 'niigata', 静岡市: 'shizuoka', 浜松市: 'hamamatsu' };
    for (const c of STAGE3) {
      for (const [code, ward] of c.wards) {
        await sel.selectOption(code);
        assert.equal(await sel.locator('option:checked').innerText(), c.city + ward);
        const tt = await res.innerText();
        assert.ok(tt.includes(c.office), `${code} office`);
        assert.ok(tt.includes(`〒${c.postal}`) && tt.includes(c.address) && tt.includes(`電話：${c.phone}`), `${code} contact`);
        assert.ok(tt.includes(c.note), `${code} note`);
        assertFormGuidance(tt, c.city);
        assert.doesNotMatch(tt, /福岡|北九州|仙台|さいたま|千葉|横浜|川崎|相模原|11\/18|未公開|未確認|2266|令和8/);
        if (c.city === '新潟市') assert.ok(tt.includes('古町ルフル3階') && tt.includes('025-226-2277') && tt.includes('区役所・出張所では受け付けていません'));
        const l1 = res.getByRole('link', { name: `${c.city}の公式案内を開く（別タブ）` });
        assert.equal(await l1.getAttribute('href'), c.url);
        const l2 = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
        assert.equal(await l2.getAttribute('href'), c.formUrl);
        for (const l of [l1, l2]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); assert.match(await l.getAttribute('href'), /^https:\/\//); }
        assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
        assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-19'), `${code} date`);
        await w1.getByTestId('asset-office-source').locator('summary').click();
      }
      await sel.selectOption(c.wards[0][0]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${c.city} no horizontal scroll`);
      await page.screenshot({ path: path.join(OUT, `asset-destination-${SHOT3[c.city]}-${name}.png`), fullPage: true });
    }
    ok(`${name}: Niigata/Shizuoka/Hamamatsu all 14 wards match SQL-patch/geography values, note, form guidance (Shizuoka R9 12/03, others 11/25), links safe`);
    // 第4弾3市：全51区で窓口・電話・注記・R9案内・リンクを、SQLパッチ/公開マスタ側の値と照合
    const SHOT4 = { 名古屋市: 'nagoya', 京都市: 'kyoto', 大阪市: 'osaka' };
    for (const c of STAGE4) {
      for (const [code, ward] of c.wards) {
        await sel.selectOption(code);
        assert.equal(await sel.locator('option:checked').innerText(), c.city + ward);
        const tt = await res.innerText();
        assert.ok(tt.includes(c.office), `${code} office`);
        assert.ok(tt.includes(`〒${c.postal}`) && tt.includes(c.address) && tt.includes(`電話：${c.phone}`), `${code} contact`);
        assert.ok(tt.includes(c.note), `${code} note`);
        assertFormGuidance(tt, c.city);
        assert.doesNotMatch(tt, /福岡|北九州|仙台|さいたま|千葉|横浜|川崎|相模原|新潟|静岡|浜松|11\/18|未公開|未確認|2948/);
        const l1 = res.getByRole('link', { name: `${c.city}の公式案内を開く（別タブ）` });
        assert.equal(await l1.getAttribute('href'), c.url);
        const l2 = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
        assert.equal(await l2.getAttribute('href'), c.formUrl);
        for (const l of [l1, l2]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); assert.match(await l.getAttribute('href'), /^https:\/\//); }
        assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
        assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-19'), `${code} date`);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        if (c.city === '京都市') {
          // 京都11区すべて：R9手引の年度案内・確認日・出典リンク・既存2条件。市内の区移動では開閉を保持する既存仕様のため、
          // 閉じていることは市をまたいだ直後（先頭の区）だけ確認し、各区の確認後に手動で閉じる。
          const prep = w1.getByTestId('asset-form-preparation');
          if (code === c.wards[0][0]) assert.equal(await prep.evaluate((d) => d.open), false, `${code} prep closed after city change`);
          if (!(await prep.evaluate((d) => d.open))) await prep.locator('summary').click();
          const pt = await prep.innerText();
          assert.match(pt, /独自に作った用紙を使う場合/);
          assert.match(pt, /手引の17・19・21ページの様式どおり/);
          assert.match(pt, /市から申告書が届いている場合は、納税者コード確認のため、その申告書も一緒に提出/);
          assert.equal(await prep.locator('li').count(), 2, `${code} two conditions`);
          assert.match(pt, /令和9年度の手引に基づく案内です/);
          assert.match(pt, /12ページ（2026\/11\/28確認）/);
          assert.doesNotMatch(pt, /令和8年度|利用可否は確認中|旧用紙|どの用紙でも/);
          const pl = prep.locator('a');
          assert.equal(await pl.count(), 1);
          assert.equal(await pl.getAttribute('href'), 'https://www.city.kyoto.lg.jp/gyozai/cmsfiles/contents/0000052/52941/09tebiki02.pdf');
          assert.equal(await pl.getAttribute('target'), '_blank'); assert.match(await pl.getAttribute('rel'), /noopener/);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${code} no horizontal scroll`);
          if (code === '261017') await page.screenshot({ path: path.join(OUT, `asset-kyoto-r9-open-${name}.png`), fullPage: true });
          await prep.locator('summary').click();
        }
      }
      // 画像：各市の先頭の区と、大阪は2710/2711/2712・名古屋は2310/2311・京都は2610/2611の端
      await sel.selectOption(c.wards[0][0]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${c.city} no horizontal scroll`);
      await page.screenshot({ path: path.join(OUT, `asset-destination-${SHOT4[c.city]}-${name}.png`), fullPage: true });
    }
    const edges = { 名古屋市: ['231096', '231100'], 京都市: ['261092', '261106'], 大阪市: ['271098', '271110', '271195', '271209'] };
    for (const c of STAGE4) for (const code of edges[c.city]) {
      await sel.selectOption(code);
      assert.match(await res.innerText(), new RegExp(c.office.slice(0, 12)));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    }
    ok(`${name}: Nagoya/Kyoto/Osaka all 51 wards match SQL-patch/geography values, note, form guidance (Nagoya/Osaka R9 12/03, Kyoto 11 wards R9 11/28 + existing 2 conditions + R9 guide link), prefix edges, links safe`);
    // 第5弾3市：全20区で窓口・電話・注記・R9案内（11/20）・リンクを、SQLパッチ/公開マスタ側の値と照合
    const SHOT5 = { 堺市: 'sakai', 神戸市: 'kobe', 岡山市: 'okayama' };
    for (const c of STAGE5) {
      for (const [code, ward] of c.wards) {
        await sel.selectOption(code);
        assert.equal(await sel.locator('option:checked').innerText(), c.city + ward);
        const tt = await res.innerText();
        assert.ok(tt.includes(c.office), `${code} office`);
        assert.ok(tt.includes(`〒${c.postal}`) && tt.includes(c.address) && tt.includes(`電話：${c.phone}`), `${code} contact`);
        assert.ok(tt.includes(c.note), `${code} note`);
        assertFormGuidance(tt, c.city);
        assert.doesNotMatch(tt, /福岡|北九州|仙台|さいたま|千葉|横浜|川崎|相模原|新潟|静岡|浜松|名古屋|京都|大阪市|11\/18|11\/19|未公開|未確認|令和8/);
        const l1 = res.getByRole('link', { name: `${c.city}の公式案内を開く（別タブ）` });
        assert.equal(await l1.getAttribute('href'), c.url);
        const l2 = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
        assert.equal(await l2.getAttribute('href'), c.formUrl);
        for (const l of [l1, l2]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); assert.match(await l.getAttribute('href'), /^https:\/\//); }
        assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
        assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-20'), `${code} date`);
        await w1.getByTestId('asset-office-source').locator('summary').click();
      }
      await sel.selectOption(c.wards[0][0]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${c.city} no horizontal scroll`);
      await page.screenshot({ path: path.join(OUT, `asset-destination-${SHOT5[c.city]}-${name}.png`), fullPage: true });
    }
    const edges5 = { 堺市: ['271411', '271471'], 神戸市: ['281093', '281107', '281115'], 岡山市: ['331015', '331040'] };
    for (const c of STAGE5) for (const code of edges5[c.city]) {
      await sel.selectOption(code);
      assert.match(await res.innerText(), new RegExp(c.office.slice(0, 8)));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    }
    ok(`${name}: Sakai/Kobe/Okayama all 20 wards match SQL-patch/geography values, note, form guidance (Sakai R9 12/03, others 11/25), prefix edges, links safe`);
    await sel.selectOption('271284');
    await sel.selectOption('271420');
    assert.match(await res.innerText(), /堺市 市税事務所/); assert.doesNotMatch(await res.innerText(), /船場|神戸|岡山/);
    await sel.selectOption('281107');
    assert.match(await res.innerText(), /神戸市 固定資産税調整課/); assert.doesNotMatch(await res.innerText(), /三国ヶ丘|船場|岡山/);
    await sel.selectOption('331023');
    assert.match(await res.innerText(), /岡山市 課税管理課/); assert.doesNotMatch(await res.innerText(), /三国ヶ丘|新長田/);
    ok(`${name}: switch among Stage5 and Osaka cities resets`);
    const SHOT6 = { 広島市: 'hiroshima', 熊本市: 'kumamoto' };
    for (const c of STAGE6) {
      for (const [code, ward] of c.wards) {
        await sel.selectOption(code);
        assert.equal(await sel.locator('option:checked').innerText(), c.city + ward);
        const tt = await res.innerText();
        assert.ok(tt.includes(c.office), `${code} office`);
        assert.ok(tt.includes(`〒${c.postal}`) && tt.includes(c.address) && tt.includes(`電話：${c.phone}`), `${code} contact`);
        assert.ok(tt.includes(c.note), `${code} note`);
        assertFormGuidance(tt, c.city);
        assert.doesNotMatch(tt, /福岡|北九州|仙台|さいたま|千葉|横浜|川崎|相模原|新潟|静岡|浜松|名古屋|京都|大阪市|11\/18|11\/19|未公開|未確認|令和8/);
        const l1 = res.getByRole('link', { name: `${c.city}の公式案内を開く（別タブ）` });
        assert.equal(await l1.getAttribute('href'), c.url);
        const l2 = res.getByRole('link', { name: /様式と記入方法を確認|申告書の入手案内を確認/ });
        assert.equal(await l2.getAttribute('href'), c.formUrl);
        for (const l of [l1, l2]) { assert.equal(await l.getAttribute('target'), '_blank'); assert.match(await l.getAttribute('rel'), /noopener/); assert.match(await l.getAttribute('href'), /^https:\/\//); }
        assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
        assert.equal(await w1.getByTestId('asset-office-source').evaluate((d) => d.open), false);
        await w1.getByTestId('asset-office-source').locator('summary').click();
        assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-20'), `${code} date`);
        await w1.getByTestId('asset-office-source').locator('summary').click();
      }
      await sel.selectOption(c.wards[0][0]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${c.city} no horizontal scroll`);
      await page.screenshot({ path: path.join(OUT, `asset-destination-${SHOT6[c.city]}-${name}.png`), fullPage: true });
    }
    const edges6 = { 広島市: ['341011', '341088'], 熊本市: ['431010', '431052'] };
    for (const c of STAGE6) for (const code of edges6[c.city]) {
      await sel.selectOption(code);
      assert.match(await res.innerText(), new RegExp(c.office.slice(0, 8)));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    }
    ok(`${name}: Hiroshima/Kumamoto all 13 wards match SQL-patch/geography values, note, form guidance 11/25, prefix edges, links safe`);
    await sel.selectOption('341088');
    assert.match(await res.innerText(), /広島市.*本庁舎8階/s);
    await sel.selectOption('431052');
    assert.match(await res.innerText(), /熊本市.*本庁舎2階/s);
    assert.doesNotMatch(await res.innerText(), /広島|税務室/);
    ok(`${name}: Hiroshima/Kumamoto switching resets`);
    // 札幌の全10区、01から始まるコードと別接頭辞0111の清田区も確認。
    for (const [code,ward] of SAPPORO_WARDS) {
      await sel.selectOption(code);
      assert.equal(await sel.locator('option:checked').innerText(),'札幌市'+ward);
      const tt=await res.innerText();
      for(const value of [SAPPORO.office_name,SAPPORO.postal_code,SAPPORO.address,SAPPORO.phone,SAPPORO.note])assert.ok(tt.includes(value),code+' '+value);
      assertFormGuidance(tt, '札幌市');
      assert.doesNotMatch(tt,/060-8649|011-596-6796|広島|熊本|未公開|令和8/);
      const l1=res.getByRole('link',{name:'札幌市の公式案内を開く（別タブ）'});
      const l2=res.getByRole('link',{name:/様式と記入方法を確認|申告書の入手案内を確認/});
      assert.equal(await l1.getAttribute('href'),SAPPORO.official_url);assert.equal(await l2.getAttribute('href'),SAPPORO.form_page_url);
      for(const l of [l1,l2]){assert.equal(await l.getAttribute('target'),'_blank');assert.match(await l.getAttribute('rel'),/noopener/);}
      assert.equal(await w1.getByTestId('asset-office-source').evaluate(d=>d.open),false);
      await w1.getByTestId('asset-office-source').locator('summary').click();assert.ok((await w1.getByTestId('asset-office-source').innerText()).includes('確認日 2026-11-25'));await w1.getByTestId('asset-office-source').locator('summary').click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    }
    await page.screenshot({path:path.join(OUT,`asset-destination-sapporo-${name}.png`),fullPage:true});
    ok(`${name}: Sapporo all 10 wards match official/geography values, R9 form date 11/27 and office date 11/25, links safe`);
    await sel.selectOption('401331');assert.doesNotMatch(await res.innerText(),/札幌|060-8572/);
    await sel.selectOption('011100');assert.match(await res.innerText(),/札幌市 中央市税事務所/);assert.doesNotMatch(await res.innerText(),/福岡|広島|熊本/);
    ok(`${name}: Sapporo to old city and back resets`);
    // 6市63区：R9の用紙案内・条件・出典・確認日。市内の区移動では折り畳みの開閉が保持される既存仕様（key=cityLabel）のため、
    // 閉じていることは市をまたいだ直後だけ確認し、各区では開いて確認した後に手動で閉じる。
    const openPrep = async () => {
      const prep = w1.getByTestId('asset-form-preparation');
      if (!(await prep.evaluate((d) => d.open))) await prep.locator('summary').click();
      assert.equal(await prep.evaluate((d) => d.open), true);
      return prep;
    };
    const closePrep = async () => {
      const prep = w1.getByTestId('asset-form-preparation');
      if (await prep.evaluate((d) => d.open)) await prep.locator('summary').click();
    };
    let sixWards = 0;
    for (const [city, x] of Object.entries(SIX_R9)) {
      const codes = await sel.locator(`optgroup[label="${city}"] option`).evaluateAll((os) => os.map((o) => o.value));
      assert.equal(codes.length, x.wards, city);
      await sel.selectOption('401331');
      for (const [i, code] of codes.entries()) {
        await sel.selectOption(code);
        sixWards++;
        const tt = await res.innerText();
        assertFormGuidance(tt, city);
        assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible(), code);
        if (i === 0) assert.equal(await w1.getByTestId('asset-form-preparation').evaluate((d) => d.open), false, `${city} closed after city change`);
        const prep = await openPrep();
        const pt = await prep.innerText();
        assert.match(pt, x.scope, code); assert.match(pt, x.cond, code);
        assert.match(pt, /令和9年度の手引に基づく案内です。/);
        assert.ok(pt.includes(`手引：${x.pages}（2026/12/03確認）`), `${code} pages/date`);
        assert.doesNotMatch(pt, /令和8年度|利用可否は確認中|旧用紙|どの用紙でも|使えます|Excel|令和10|R8|r08|reiwa8/);
        assert.equal(await prep.locator('li').count(), x.items, `${code} items`);
        const links = prep.locator('a');
        assert.equal(await links.count(), 1);
        assert.equal(await links.getAttribute('href'), x.pdf);
        if (x.linkName) assert.equal((await links.innerText()).trim(), x.linkName);
        assert.equal(await links.getAttribute('target'), '_blank'); assert.match(await links.getAttribute('rel'), /noopener/);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${code} no horizontal scroll`);
        if (i === 0) await page.screenshot({ path: path.join(OUT, `asset-r9-${city === '北九州市' ? 'kitakyushu' : city === '千葉市' ? 'chiba' : city === '静岡市' ? 'shizuoka' : city === '名古屋市' ? 'nagoya' : city === '大阪市' ? 'osaka' : 'sakai'}-open-${name}.png`), fullPage: true });
        await closePrep();
      }
    }
    assert.equal(sixWards, 63);
    // 新潟8区：R9案内・既存4条件・修正申告用の注意・正確なR9 PDF・出典ページ・安全なリンク。
    {
      const codes = await sel.locator('optgroup[label="新潟市"] option').evaluateAll((os) => os.map((o) => o.value));
      assert.deepEqual(codes, ['151017', '151025', '151033', '151041', '151050', '151068', '151076', '151084']);
      await sel.selectOption('401331');
      for (const [i, code] of codes.entries()) {
        await sel.selectOption(code);
        const tt = await res.innerText();
        assertFormGuidance(tt, '新潟市');
        const fl = w1.getByTestId('asset-destination-form-notice').getByRole('link', { name: /様式と記入方法を確認/ });
        assert.equal(await fl.getAttribute('href'), NIIGATA_R9.form, code);
        assert.equal(await fl.getAttribute('target'), '_blank'); assert.match(await fl.getAttribute('rel'), /noopener/);
        if (i === 0) assert.equal(await w1.getByTestId('asset-form-preparation').evaluate((d) => d.open), false, 'niigata closed after city change');
        const prep = await openPrep();
        const pt = await prep.innerText();
        assert.match(pt, /一般方式・電算処理方式で用意する書類/, code);
        assert.equal(await prep.locator('li').count(), 4, code);
        for (const re of NIIGATA_R9.items) assert.match(pt, re, code);
        assert.match(pt, /令和9年度の手引に基づく案内です。/);
        assert.ok(pt.includes('手引：10・11・18・22ページ（2026/12/03確認）'), code + ' pages/date');
        assert.doesNotMatch(pt, /令和8年度|利用可否は確認中|旧用紙|どの用紙でも|使えます|Excel|令和10|農業|2026TEBIKI|11\/27/);
        const links = prep.locator('a');
        assert.equal(await links.count(), 1, code);
        assert.equal(await links.getAttribute('href'), NIIGATA_R9.pdf);
        assert.ok((await links.innerText()).includes(NIIGATA_R9.pdfLabel));
        assert.equal(await links.getAttribute('target'), '_blank'); assert.match(await links.getAttribute('rel'), /noopener/);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), code + ' no horizontal scroll');
        if (i === 0) await page.screenshot({ path: path.join(OUT, 'asset-r9-niigata-open-' + name + '.png'), fullPage: true });
        assert.ok(tt.includes('古町ルフル3階') && tt.includes('025-226-2277'), code + ' office kept');
        await closePrep();
      }
      // 同じ市の区移動では開閉が保持され、別の市へ切り替えると閉じて前の市の出典が残らない。
      await sel.selectOption('151017'); await openPrep(); await sel.selectOption('151084');
      assert.equal(await w1.getByTestId('asset-form-preparation').evaluate((d) => d.open), true, 'niigata same-city preserve');
      assert.ok((await w1.getByTestId('asset-form-preparation').innerText()).includes('手引：10・11・18・22ページ'));
      await sel.selectOption('221015');
      const np = w1.getByTestId('asset-form-preparation');
      assert.equal(await np.evaluate((d) => d.open), false, 'niigata->shizuoka closed');
      for (const a of await np.locator('a').all()) assert.doesNotMatch(await a.getAttribute('href'), /niigata/);
      assert.doesNotMatch(await res.innerText(), /新潟|古町|2027TEBIKI/);
      await sel.selectOption('401331');
    }
    ok(name + ': Niigata 8 wards R9 notice/date, four conditions, amendment-only caveat, exact R9 PDF, pages, safe links, same-city preserve and cross-city reset');
    ok(`${name}: six cities all 63 wards R9 notice (12/03), conditions, page/date, single safe PDF link, no old-form/Excel/R10 claims, no overflow`);
    // 市をまたぐ切替では開いた条件が閉じ、前の市の内容・出典が残らない。
    for (const [from, to, fromPdf] of [['271209', '271420', 'R9shinkokunotebiki'], ['271420', '231011', 'r9shinkokutebiki'], ['231011', '221015', 'r9sinnkokunotebiki'], ['221015', '121011', 'reiwa9tebiki'], ['121011', '401064', 'r9syoukyakusisanntebiki'], ['401064', '271209', '000820838']]) {
      await sel.selectOption(from);
      await openPrep();
      await sel.selectOption(to);
      const np = w1.getByTestId('asset-form-preparation');
      assert.equal(await np.evaluate((d) => d.open), false, `${from}->${to} closed`);
      for (const a of await np.locator('a').all()) assert.doesNotMatch(await a.getAttribute('href'), new RegExp(fromPdf));
    }
    await sel.selectOption('271209'); await openPrep(); await sel.selectOption('141011');
    assert.equal(await w1.getByTestId('asset-form-preparation').count(), 0);
    assertFormGuidance(await res.innerText(), '横浜市');
    ok(`${name}: cross-city switches among the six cities (and to Yokohama) reset opened conditions and sources`);
    // 全171区の網羅：条件のある17市144区、うちR9手引の案内8市84区、確認中の案内9市60区。
    let prepWards = 0, r9Wards = 0, pendingWards = 0;
    const prepCities = new Set(), r9Cities = new Set(), pendingCities = new Set();
    const allCodes = await sel.locator('optgroup option').evaluateAll((os) => os.map((o) => [o.parentElement.label, o.value]));
    assert.equal(allCodes.length, 171);
    for (const [city, code] of allCodes) {
      await sel.selectOption(code);
      const prep = w1.getByTestId('asset-form-preparation');
      if (!(await prep.count())) continue;
      prepWards++; prepCities.add(city);
      const all = await prep.evaluate((d) => d.textContent);
      if (/令和9年度の手引に基づく案内です/.test(all)) { r9Wards++; r9Cities.add(city); assert.ok(R9_PREP_CITIES.includes(city), city); }
      else { assert.match(all, /令和8年度の現行案内です。令和9年度への利用可否は確認中です。/); pendingWards++; pendingCities.add(city); assert.ok(!R9_PREP_CITIES.includes(city), city); }
    }
    assert.deepEqual([prepCities.size, prepWards, r9Cities.size, r9Wards, pendingCities.size, pendingWards], [17, 144, 9, 92, 8, 52]);
    ok(`${name}: 171 wards swept: conditions 17 cities/144 wards, R9 prep 9 cities/92 wards, pending prep 8 cities/52 wards`);
    await sel.selectOption('271209');
    await sel.selectOption('231100');
    assert.match(await res.innerText(), /金山市税事務所/); assert.doesNotMatch(await res.innerText(), /船場|京都/);
    await sel.selectOption('261106');
    assert.match(await res.innerText(), /京都市 市税事務所/); assert.doesNotMatch(await res.innerText(), /金山|船場/);
    ok(`${name}: switch among Stage4 cities resets`);
    // 京都の開いた条件・R9表示が、他市へ切り替えたときに残らない。戻すと閉じた状態から始まる。
    for (const [next, city] of [['231100', '名古屋市'], ['271209', '大阪市'], ['011011', '札幌市'], ['401331', '福岡市']]) {
      await sel.selectOption('261106');
      const kp = w1.getByTestId('asset-form-preparation');
      await kp.locator('summary').click();
      assert.equal(await kp.evaluate((d) => d.open), true);
      await sel.selectOption(next);
      const nt = await res.innerText();
      assertFormGuidance(nt, city);
      assert.doesNotMatch(nt, /京都|09tebiki02|2026\/11\/28|納税者コード/);
      const np = w1.getByTestId('asset-form-preparation');
      if (await np.count()) {
        assert.equal(await np.evaluate((d) => d.open), false, `${next} prep closed`);
        for (const a of await np.locator('a').all()) assert.doesNotMatch(await a.getAttribute('href'), /kyoto/);
      }
      await sel.selectOption('261106');
      assert.equal(await w1.getByTestId('asset-form-preparation').evaluate((d) => d.open), false);
      assertFormGuidance(await res.innerText(), '京都市');
    }
    ok(`${name}: Kyoto R9 guidance and opened conditions clear when switching to Nagoya/Osaka/Sapporo/Fukuoka and back`);
    await sel.selectOption('221406');
    await sel.selectOption('151084');
    assert.match(await res.innerText(), /新潟市 資産税課/); assert.doesNotMatch(await res.innerText(), /浜松|元目/);
    await sel.selectOption('221015');
    assert.match(await res.innerText(), /静岡市 固定資産税課/); assert.doesNotMatch(await res.innerText(), /新潟|古町/);
    ok(`${name}: switch among Stage3 cities resets`);
    // 旧市へ切り戻し：新市の窓口・案内が残らない
    await sel.selectOption('401366');
    const back = await res.innerText();
    assert.match(back, /福岡市 財政局 資産課税課/); assert.doesNotMatch(back, /横浜|川崎|相模原|新潟|静岡|浜松|名古屋|京都|大阪|金山|船場|堺|神戸|岡山|広島|熊本|札幌/);
    assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
    await sel.selectOption('141330');
    await sel.selectOption('121045');
    assert.match(await res.innerText(), /千葉市 東部市税事務所/); assert.doesNotMatch(await res.innerText(), /川崎|1321/);
    ok(`${name}: switch back from new cities to old cities resets`);
    // 北九州・福岡の窓口確認日と様式確認日を区別
    await sel.selectOption('401099');
    assertFormGuidance(await res.innerText(), '北九州市');
    await sel.selectOption('401315');
    assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
    ok(`${name}: Kitakyushu/Fukuoka form guidance updated; office dates preserved`);
    for (const [code, city] of [['141011', '横浜市'], ['271209', '大阪市'], ['331015', '岡山市'], ['041017', '仙台市'], ['401331', '福岡市'], ['141186', '横浜市']]) {
      await sel.selectOption(code);
      assertFormGuidance(await res.innerText(), city);
      assert.ok(await w1.getByTestId('asset-destination-form-notice').isVisible());
    }
    ok(`${name}: five form guidance states replace each other without stale warnings`);
    await sel.selectOption('401315');
    // 方法別の条件は閉じた状態で表示し、地域変更時に開閉・内容をリセット。
    const preparationCases = [
      ['401315', /ソフト.*紙/, /白紙/], ['401013', /自社用紙.*電算/, /市の申告書を一緒に/],
      ['111015', /全国統一様式/, /未記入/], ['121011', /電算処理/, /11桁/],
      ['221015', /独自用紙/, /整理番号/], ['221384', /会計ソフト/, /市から届いた申告書も添付/],
      ['231011', /独自様式/, /二次元コード.*電子申告では同封不要/],
      ['261017', /独自に作った/, /納税者コード/], ['281018', /電算処理/, /13桁/],
      ['011011', /電算処理/, /お持ちの種類別明細書/],
      ['141313', /独自様式/, /11桁/], ['141518', /私製用紙/, /所在区.*所有者コード/],
      ['151017', /一般方式/, /修正申告用/], ['271411', /一般申告/, /可能な限り/],
      ['271209', /一般申告・電算処理/, /ハガキが届いている場合/],
      ['341011', /市の様式/, /耐用年数短縮・増加償却/], ['431010', /私製様式/, /令和9年1月受付分.*押印・返送.*廃止/],
    ];
    for (const [code, scope, condition] of preparationCases) {
      await sel.selectOption(code);
      const city = await sel.locator('option:checked').evaluate((o) => o.parentElement.label);
      const details = w1.getByTestId('asset-form-preparation');
      assert.equal(await details.evaluate(d=>d.open), false);
      const summary = details.locator('summary');
      await summary.focus(); await page.keyboard.press('Enter');
      assert.equal(await details.evaluate(d=>d.open), true);
      const text = await details.innerText();
      assert.match(text, scope); assert.match(text, condition);
      if (code === '011011') {
        assert.match(text, /令和9年度の手引に基づく案内/);
        assert.doesNotMatch(text, /令和8年度|利用可否は確認中|旧用紙.*使えます/);
        assert.equal(await details.locator('a').getAttribute('href'), 'https://www.city.sapporo.jp/documents/114194/09_shokyaku_tebiki.pdf');
        assert.match(text, /2026\/11\/27確認/);
        await page.screenshot({path:path.join(OUT,`asset-sapporo-r9-open-${name}.png`),fullPage:true});
      } else if (code === '261017') {
        assert.match(text, /令和9年度の手引に基づく案内/);
        assert.doesNotMatch(text, /令和8年度|利用可否は確認中|旧用紙.*使えます/);
        assert.equal(await details.locator('a').getAttribute('href'), 'https://www.city.kyoto.lg.jp/gyozai/cmsfiles/contents/0000052/52941/09tebiki02.pdf');
        assert.match(text, /2026\/11\/28確認/);
      } else if (city === '新潟市' || SIX_R9[city]) {
        assert.match(text, /令和9年度の手引に基づく案内/);
        assert.match(text, /2026\/12\/03確認/);
        assert.doesNotMatch(text, /令和8年度|利用可否は確認中|旧用紙.*使えます/);
      } else {
        assert.match(text, /令和8年度の現行案内.*令和9年度への利用可否は確認中/);
      }
      for (const source of await details.locator('a').all()) {
        assert.match(await source.getAttribute('href'), /^https:\/\/www\.city\./);
        assert.equal(await source.getAttribute('target'), '_blank');
        assert.match(await source.getAttribute('rel'), /noopener/);
      }
      if (code === '341011') assert.equal(await details.locator('a').count(), 5);
      if (code === '431010') {
        assert.match(await details.innerText(), /2026\/11\/27確認/);
        assert.ok(await details.getByRole('link', {name: /控えの押印・返送の変更/}).isVisible());
        assert.doesNotMatch(text, /返信用封筒.*必ず|独自.*使えます/);
      }
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    }
    await page.screenshot({path:path.join(OUT,`asset-form-preparation-open-${name}.png`),fullPage:true});
    for (const code of ['141011','331015','other','']) {
      await sel.selectOption(code);
      assert.equal(await w1.getByTestId('asset-form-preparation').count(), 0);
    }
    await sel.selectOption('011011');
    assert.equal(await w1.getByTestId('asset-form-preparation').evaluate(d=>d.open), false);
    await sel.selectOption('401315');
    ok(`${name}: seventeen city preparation scopes, attachments, safe sources, keyboard access, no overflow or stale detail`);
    // 発送変更は用紙の年度確認と分離し、千葉以外へ残さない。
    await sel.selectOption('121011');
    const mailing = w1.getByTestId('asset-mailing-notice');
    assert.equal(await mailing.evaluate(d=>d.open), false);
    await mailing.locator('summary').focus(); await page.keyboard.press('Enter');
    assert.equal(await mailing.evaluate(d=>d.open), true);
    const mailingText = await mailing.innerText();
    assert.match(mailingText, /令和8年度にeLTAX/);
    assert.match(mailingText, /増加資産／減少資産申告.*一般方式.*氏名・住所.*申告書.*または.*ハガキ/s);
    assert.match(mailingText, /全資産申告（電算処理分）.*電算処理方式.*償却資産申告のお知らせ/s);
    assert.match(mailingText, /発送書類の変更案内です。令和9年度の用紙・添付は、この画面の用紙案内と市の最新手引で確認してください。/);
    assert.equal(await mailing.locator('li').count(), 2);
    assert.doesNotMatch(mailingText, /確認中|申告不要|旧用紙.*使えます|令和9年度の手引に基づく/);
    const mailingLink = mailing.getByRole('link');
    assert.equal(await mailingLink.getAttribute('href'), 'https://www.city.chiba.jp/zaiseikyoku/zeimu/kazeikanri/documents/leaflet.pdf');
    assert.equal(await mailingLink.getAttribute('target'), '_blank'); assert.match(await mailingLink.getAttribute('rel'), /noopener/);
    assert.match(mailingText, /3ページ.*2026\/11\/27確認/);
    assertFormGuidance(await w1.getByTestId('asset-destination-form-notice').innerText(), '千葉市');
    // 発送変更と用紙条件は別々の折り畳み。片方を開いても他方は開かず、両方開いても互いの出典を混同しない。
    const chibaPrep = w1.getByTestId('asset-form-preparation');
    assert.equal(await chibaPrep.evaluate(d=>d.open), false);
    await chibaPrep.locator('summary').click();
    assert.equal(await chibaPrep.evaluate(d=>d.open), true);
    assert.equal(await mailing.evaluate(d=>d.open), true);
    assert.match(await chibaPrep.innerText(), /令和9年度の手引に基づく案内.*7ページ（2026\/12\/03確認）/s);
    assert.equal(await chibaPrep.locator('a').getAttribute('href'), SIX_R9['千葉市'].pdf);
    await mailing.locator('summary').click();
    assert.equal(await mailing.evaluate(d=>d.open), false);
    assert.equal(await chibaPrep.evaluate(d=>d.open), true);
    await mailing.locator('summary').click();
    await chibaPrep.locator('summary').click();
    assert.equal(await chibaPrep.evaluate(d=>d.open), false);
    await w2.locator('select').selectOption('121029');
    assert.equal(await w2.getByTestId('asset-mailing-notice').evaluate(d=>d.open), false);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    await mailing.screenshot({path:path.join(OUT,`asset-chiba-mailing-open-${name}.png`)});
    for (const code of ['011011','401315','other','']) {
      await sel.selectOption(code); assert.equal(await w1.getByTestId('asset-mailing-notice').count(), 0);
    }
    await sel.selectOption('121011'); assert.equal(await mailing.evaluate(d=>d.open), false);
    await sel.selectOption('401315'); await w2.locator('select').selectOption('');
    ok(`${name}: Chiba mailing 2 categories, caveat pointing to R9 form guidance, separate from conditions, official source, keyboard, independent details and clear on region change`);
    // 独立性
    assert.equal(await w2.getByTestId('asset-destination-result').count(), 0);
    await w2.locator('select').selectOption('221392');
    assert.match(await w2.getByTestId('asset-destination-result').innerText(), /浜松市 資産税課/);
    assert.match(await res.innerText(), /福岡市 財政局/);
    await w2.locator('select').selectOption('');
    ok(`${name}: widgets independent`);
    // other / blank
    await sel.selectOption('011100');
    await sel.selectOption('other');
    assert.equal(await w1.getByTestId('asset-destination-result').count(), 0);
    assert.equal(await w1.getByTestId('asset-destination-unavailable').count(), 1);
    await sel.selectOption('231169');
    await sel.selectOption('');
    assert.equal(await w1.getByTestId('asset-destination-result').count(), 0);
    assert.equal(await w1.getByTestId('asset-destination-unavailable').count(), 0);
    ok(`${name}: other/blank clears`);
    // disabled
    await page.click('#toggle');
    assert.ok(await sel.isDisabled()); assert.ok(!(await w2.locator('select').isDisabled()));
    ok(`${name}: disabled prop`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  assert.deepEqual(blocked, []);
  ok('no network requests attempted');
} finally {
  await browser.close();
  writeFileSync(path.join(OUT, 'asset-destination-qa.log'), results.join('\n') + '\n');
}
console.log(`ALL ${results.length} PASS`);
