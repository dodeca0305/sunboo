// 法人市民税申告（procedure 65）第3弾パッチ（scripts/sql/20261207-municipal-tax-stage3.sql）の隔離検証。
// インメモリPGliteのみ使用（ネットワーク・本番・.envなし）。stage1/stage2検証と同じ方式で、リポジトリの制約を最小限で再現した
// 合成データに対して実際のパッチSQLを実行する。procedure 65は office_type='municipal_tax'・規則なし（既定フォールバック）。
// 後半は、投入された行を実際の純粋モジュール（resolve/stateModel/cutover/roadmapSubmissionInfo）へ通して確認する。
// 静岡・浜松は区コードの先頭3桁(221)が重なるため、市ごとに独立して識別できることを個別に確認する。
// 浜松市の郵送先は未確認（mail_address=NULL）。来庁先（確認済み）と区別して検証する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { matchSubmissionOfficeCandidate } from '../src/lib/submissionDirectory/resolve.ts';
import { decideStatus, decideVerification } from '../src/lib/submissionDirectory/stateModel.ts';
import { PHASE5_2_CUTOVER_TARGETS, isPhase5_2Target, shouldUseCutoverResult, mergeOfficeOverlay } from '../src/lib/submissionDirectoryCutover/decision.ts';
import { buildRoadmapSubmissionInfo } from '../src/lib/roadmapSubmissionInfo.ts';

const PATCH = readFileSync(new URL('./sql/20261207-municipal-tax-stage3.sql', import.meta.url), 'utf8');

const WARDS = [
  ['新潟市', '15', [['151017', '北区'], ['151025', '東区'], ['151033', '中央区'], ['151041', '江南区'], ['151050', '秋葉区'], ['151068', '南区'], ['151076', '西区'], ['151084', '西蒲区']]],
  ['静岡市', '22', [['221015', '葵区'], ['221023', '駿河区'], ['221031', '清水区']]],
  ['浜松市', '22', [['221384', '中央区'], ['221392', '浜名区'], ['221406', '天竜区']]],
];
const ALL14 = WARDS.flatMap(([, , w]) => w.map(([c]) => c));
const CITY_OF = Object.fromEntries(WARDS.flatMap(([city, , w]) => w.map(([c]) => [c, city])));
const CHECKED_FULL = ['office_name', 'postal_code', 'address', 'phone', 'official_url', 'mail_address'];
const EXPECT = {
  新潟市: { name: '新潟市 財務部 市民税課 法人・諸税係（古町ルフル3階）', postal: '951-8554', addr: '新潟県新潟市中央区古町通7番町1010番地（古町ルフル3階）', phone: '025-226-2249',
    url: 'https://www.city.niigata.lg.jp/kurashi/zei/shinkoku_todokede/hojinshiminzei.html',
    second: 'https://lgpos.task-asp.net/cu/151009/ea/residents/procedures/apply/2d923400-cdd8-4a75-80f2-b967e6d24536/start',
    third: 'https://www.city.niigata.lg.jp/shisei/soshiki/soshikiinfo/zaimu/shiminzei.html',
    mail: '〒951-8554 新潟県新潟市中央区古町通7番町1010番地 古町ルフル3階 新潟市役所市民税課 法人・諸税係', checked: CHECKED_FULL },
  静岡市: { name: '静岡市 財政局 税務部 市民税課 法人課税係（静岡庁舎新館2階）', postal: '420-8602', addr: '静岡県静岡市葵区追手町5番1号（静岡庁舎新館2階）', phone: '054-221-1039',
    url: 'https://www.city.shizuoka.lg.jp/shinsei/s8374/p1929.html', second: 'https://www.city.shizuoka.lg.jp/s8374/s000513.html', third: undefined,
    mail: '〒420-8602 静岡県静岡市葵区追手町5番1号 静岡庁舎新館2階 静岡市市民税課法人課税係', checked: CHECKED_FULL },
  浜松市: { name: '浜松市 財務部 市民税課 法人・事業所税グループ（元目分庁舎1階）', postal: '430-0948', addr: '静岡県浜松市中央区元目町120番地の1（元目分庁舎1階）', phone: '053-457-2152',
    url: 'https://www.city.hamamatsu.shizuoka.jp/zei-soumu/zei/yellowpage.html', second: 'https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/info.html',
    third: 'https://www.city.hamamatsu.shizuoka.jp/koho2/sosiki/city-office003.html',
    extra: ['https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/qahoujin.html', 'https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/ku_saihen.html'],
    mail: null, checked: ['office_name', 'postal_code', 'address', 'phone', 'official_url'] },
};

// リポジトリ（supabase/migration_national_submission_directory.sql, schema.sql）から転記した最小スキーマ。
const SCHEMA = `
CREATE TABLE prefectures (id SERIAL PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE municipalities (id SERIAL PRIMARY KEY, prefecture_id INT NOT NULL REFERENCES prefectures(id), code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE organization_types (code TEXT PRIMARY KEY);
CREATE TABLE procedures (id INT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, office_type TEXT REFERENCES organization_types(code));
CREATE TABLE submission_offices (
  id SERIAL PRIMARY KEY, office_category TEXT NOT NULL REFERENCES organization_types(code), organization_name TEXT,
  name TEXT NOT NULL, postal_code TEXT, address TEXT, phone TEXT, fax TEXT, email TEXT, website_url TEXT, official_url TEXT,
  e_filing_url TEXT, download_page_url TEXT, map_url TEXT, business_hours TEXT, notes TEXT,
  official_url_status TEXT NOT NULL DEFAULT 'unchecked' CHECK (official_url_status IN ('ok','broken','redirected','unchecked')),
  official_url_checked_at TIMESTAMPTZ, fallback_url TEXT, data_version INT NOT NULL DEFAULT 1, last_verified_at DATE, verification_due_at DATE,
  update_frequency TEXT NOT NULL DEFAULT 'annual' CHECK (update_frequency IN ('monthly','quarterly','annual','on_change','unknown')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (office_category, name));
CREATE TABLE office_sources (
  id SERIAL PRIMARY KEY, office_id INT NOT NULL REFERENCES submission_offices(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('nta','moj','nenkin','mhlw','pref_government','municipal_government','other')),
  publisher_name TEXT NOT NULL, source_url TEXT, retrieved_at DATE NOT NULL,
  verification_method TEXT NOT NULL CHECK (verification_method IN ('official_page_check','phone_confirmation','pdf_document','csv_import','other')),
  verified_by TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','superseded','retracted')),
  is_current BOOLEAN NOT NULL DEFAULT TRUE, snapshot JSONB, notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE UNIQUE INDEX ux_office_sources_current ON office_sources (office_id) WHERE is_current = true;
CREATE TABLE submission_jurisdictions (
  id SERIAL PRIMARY KEY, office_id INT NOT NULL REFERENCES submission_offices(id) ON DELETE CASCADE,
  office_category TEXT NOT NULL REFERENCES organization_types(code),
  scope_type TEXT NOT NULL CHECK (scope_type IN ('municipality','prefecture','national')),
  municipality_scope_id INT REFERENCES municipalities(id), prefecture_scope_id INT REFERENCES prefectures(id),
  is_primary BOOLEAN NOT NULL DEFAULT TRUE, priority INT NOT NULL DEFAULT 0, effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  effective_to DATE, notes TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((scope_type = 'municipality' AND municipality_scope_id IS NOT NULL AND prefecture_scope_id IS NULL)
    OR (scope_type = 'prefecture' AND prefecture_scope_id IS NOT NULL AND municipality_scope_id IS NULL)
    OR (scope_type = 'national' AND municipality_scope_id IS NULL AND prefecture_scope_id IS NULL)));
CREATE UNIQUE INDEX ux_submission_jurisdictions_muni_primary ON submission_jurisdictions(municipality_scope_id, office_category)
  WHERE scope_type = 'municipality' AND is_primary = true AND effective_to IS NULL;
CREATE TABLE procedure_submission_rules (
  id SERIAL PRIMARY KEY, procedure_id INT NOT NULL REFERENCES procedures(id) ON DELETE CASCADE,
  office_category TEXT NOT NULL REFERENCES organization_types(code), conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
  recipient_scope TEXT NOT NULL DEFAULT 'company' CHECK (recipient_scope IN ('company','each_employee','other')),
  priority INT NOT NULL DEFAULT 0, is_active BOOLEAN NOT NULL DEFAULT TRUE, notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (procedure_id, office_category, priority));
`;

// 浜松市の旧7区のうち検証用に置く旧コード（2024年再編前）。新パッチの対象ではなく、未登録（旧結果維持）になることを確認する。
const OLD_HAMAMATSU = [['221309', '浜松市中区'], ['221368', '浜松市天竜区']];

async function fresh() {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(`INSERT INTO organization_types VALUES ('municipal_asset_tax'),('tax_office'),('municipal_tax'),('other');
    INSERT INTO procedures (id,code,name,office_type) VALUES
      (65,'MUNICIPAL_RESIDENT_TAX_RETURN','法人市民税申告','municipal_tax'),
      (66,'DEPRECIABLE_ASSET_TAX_RETURN','償却資産申告','municipal_asset_tax'),
      (67,'SALARY_PAYMENT_REPORT','給与支払報告書','municipal_tax'),(71,'OTHER71','その他','other');
    INSERT INTO procedure_submission_rules (procedure_id, office_category) VALUES (66,'municipal_asset_tax');
    INSERT INTO prefectures (code,name) VALUES ('01','北海道'),('04','宮城県'),('13','東京都'),('15','新潟県'),('22','静岡県'),('40','福岡県');
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'401331','福岡市中央区' FROM prefectures WHERE code='40';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'011011','札幌市中央区' FROM prefectures WHERE code='01';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'041017','仙台市青葉区' FROM prefectures WHERE code='04';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'131130','渋谷区' FROM prefectures WHERE code='13';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'152021','長岡市' FROM prefectures WHERE code='15';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'222011','沼津市' FROM prefectures WHERE code='22';`);
  for (const [city, pref, wards] of WARDS)
    for (const [code, ward] of wards)
      await db.query(`INSERT INTO municipalities (prefecture_id, code, name) SELECT id,$1,$2 FROM prefectures WHERE code=$3`, [code, city + ward, pref]);
  for (const [code, name] of OLD_HAMAMATSU)
    await db.query(`INSERT INTO municipalities (prefecture_id, code, name) SELECT id,$1,$2 FROM prefectures WHERE code='22'`, [code, name]);
  // 無関係な窓口・情報源・管轄（変化しないことの目印）。既存の法人市民税（福岡・札幌・仙台）・他区分(other)・税務署を含む。
  await db.exec(`INSERT INTO submission_offices (office_category,organization_name,name,phone,official_url,official_url_status) VALUES
      ('tax_office',NULL,'SENTINEL税務署','000',NULL,'ok'),
      ('municipal_tax','福岡市','SENTINEL福岡市法人市民税窓口','092-000','https://fukuoka.invalid/x','ok'),
      ('municipal_tax','札幌市','SENTINEL札幌市法人市民税窓口','011-000','https://sapporo.invalid/x','ok'),
      ('municipal_tax','仙台市','SENTINEL仙台市法人市民税窓口','022-000','https://sendai.invalid/x','ok'),
      ('other','新潟市','SENTINEL新潟市その他窓口','025-000',NULL,'ok');
    INSERT INTO office_sources (office_id,source_type,publisher_name,retrieved_at,verification_method) SELECT id,'nta','SENTINEL','2026-07-03','official_page_check' FROM submission_offices;
    INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id)
      SELECT o.id,o.office_category,'municipality',m.id FROM submission_offices o JOIN municipalities m ON
        (o.name='SENTINEL税務署' AND m.code='401331') OR (o.name='SENTINEL福岡市法人市民税窓口' AND m.code='401331')
        OR (o.name='SENTINEL札幌市法人市民税窓口' AND m.code='011011') OR (o.name='SENTINEL仙台市法人市民税窓口' AND m.code='041017')
        OR (o.name='SENTINEL新潟市その他窓口' AND m.code='151017');`);
  return db;
}
async function dump(db) {
  let s = '';
  for (const t of ['submission_offices', 'office_sources', 'submission_jurisdictions', 'procedure_submission_rules', 'procedures'])
    s += (await db.query(`SELECT to_jsonb(t) AS j FROM ${t} t ORDER BY id`)).rows.map((r) => JSON.stringify(r.j)).join('\n') + '\n--\n';
  return s;
}
async function applyOk(db) { await db.exec(PATCH); }
async function applyFails(db, re) {
  const before = await dump(db);
  let err;
  try { await db.exec(PATCH); } catch (e) { err = e; }
  assert.ok(err, '失敗するはず');
  if (re) assert.match(String(err.message), re);
  try { await db.exec('ROLLBACK'); } catch { /* 既に終了 */ }
  assert.equal(await dump(db), before, '失敗後に状態が変化していない');
  return err;
}
const count = async (db, sql) => (await db.query(sql)).rows[0].n;
const iso = (d) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const NEW_OFFICES = `office_category='municipal_tax' AND name NOT LIKE 'SENTINEL%'`;
const OFFICE_ID = (city) => `(SELECT id FROM submission_offices WHERE organization_name='${city}' AND office_category='municipal_tax' AND name NOT LIKE 'SENTINEL%')`;
const NEW_OFFICE_WHERE = (city) => `organization_name='${city}' AND office_category='municipal_tax' AND name NOT LIKE 'SENTINEL%'`;
const OW = (city) => `o.organization_name='${city}' AND o.office_category='municipal_tax' AND o.name NOT LIKE 'SENTINEL%'`; // 別名o付き

let nTests = 0;
const test = async (name, fn) => { await fn(); nTests++; console.log('PASS', name); };

// ── SQL ────────────────────────────────────────────────────────────────

await test('新規状態：未適用の合成DBには3市の窓口・管轄が存在しない', async () => {
  const db = await fresh();
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE ${NEW_OFFICES}`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions j JOIN municipalities m ON m.id=j.municipality_scope_id WHERE m.code IN (${ALL14.map((c) => `'${c}'`).join(',')}) AND j.office_category='municipal_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM procedure_submission_rules WHERE procedure_id=65`), 0);
});

await test('成功：窓口3・情報源3・管轄14が正確（新潟8/静岡3/浜松3）、無関係な行は不変', async () => {
  const db = await fresh();
  const before = await dump(db);
  await applyOk(db);
  const o = (await db.query(`SELECT * FROM submission_offices WHERE ${NEW_OFFICES} ORDER BY id`)).rows;
  assert.equal(o.length, 3);
  assert.deepEqual(o.map((r) => r.organization_name).sort(), ['新潟市', '静岡市', '浜松市'].sort());
  for (const r of o) {
    const e = EXPECT[r.organization_name];
    assert.equal(r.name, e.name); assert.equal(r.postal_code, e.postal); assert.equal(r.address, e.addr);
    assert.equal(r.phone, e.phone); assert.equal(r.official_url, e.url);
    for (const k of ['fax', 'email', 'website_url', 'e_filing_url', 'download_page_url', 'map_url', 'business_hours', 'fallback_url']) assert.equal(r[k], null, k);
    assert.equal(r.official_url_status, 'ok'); assert.equal(r.official_url_checked_at, null);
    assert.equal(r.verification_due_at, null); assert.equal(r.update_frequency, 'unknown');
    assert.equal(iso(r.last_verified_at), '2026-12-07');
    assert.match(r.notes, /法人市民税申告の提出先（会社所在地に対する案内）/);
    assert.match(r.notes, /多拠点法人の申告義務は判定しません/);
    assert.doesNotMatch(r.notes, /税率|免税点|期限|令和9年度/);
  }
  const s = (await db.query(`SELECT s.*, o.organization_name FROM office_sources s JOIN submission_offices o ON o.id=s.office_id WHERE o.${NEW_OFFICES}`)).rows;
  assert.equal(s.length, 3);
  for (const r of s) {
    const e = EXPECT[r.organization_name];
    assert.equal(r.source_type, 'municipal_government'); assert.equal(r.verification_method, 'official_page_check');
    assert.equal(r.verified_by, null); assert.equal(r.status, 'active'); assert.equal(r.is_current, true);
    assert.equal(r.source_url, e.url); assert.equal(iso(r.retrieved_at), '2026-12-07');
    assert.equal(r.snapshot.patch, 'municipal-tax-stage3-20261207'); assert.equal(r.snapshot.procedure_id, 65);
    assert.equal(r.snapshot.primary_url, e.url); assert.equal(r.snapshot.secondary_url, e.second);
    assert.equal(r.snapshot.third_url, e.third);
    assert.deepEqual(r.snapshot.extra_urls, e.extra);
    assert.equal(r.snapshot.visit_address, e.addr); assert.equal(r.snapshot.mail_address, e.mail);
    assert.equal(r.snapshot.all_forms_checked, false);
    assert.deepEqual(r.snapshot.checked_fields, e.checked);
  }
  // 新潟：中央区の窓口サービス課を追加の受付先として記録しない／e-NIIGATAでの申告送信を主張しない
  const niigata = o.find((r) => r.organization_name === '新潟市');
  assert.match(niigata.notes, /中央区を除く各区役所の区民生活課でも持参での受付/);
  assert.match(niigata.notes, /中央区の窓口サービス課が受付するとは確認していません/);
  assert.doesNotMatch(niigata.notes, /窓口サービス課(でも|が)(受付します|受け付けます|受付可能)/);
  assert.match(niigata.notes, /e-NIIGATAで申告を送信できるとは案内していません/);
  assert.doesNotMatch(niigata.notes, /e-NIIGATAで(申告|電子申告)(が)?(できます|可能)/);
  assert.equal(niigata.e_filing_url, null);
  assert.doesNotMatch(niigata.address + niigata.name, /窓口サービス課/);
  assert.match(s.find((r) => r.organization_name === '新潟市').snapshot.ward_office_visit, /中央区を除く/);
  // 静岡：清水市税事務所は持参のみで郵送先にしない
  const shizuoka = o.find((r) => r.organization_name === '静岡市');
  assert.match(shizuoka.notes, /清水市税事務所市民税係（清水区旭町6番8号 清水庁舎2階）は持参の受付のみ/);
  assert.match(shizuoka.notes, /郵送先にはしません/);
  assert.doesNotMatch(shizuoka.address + shizuoka.postal_code + shizuoka.name, /清水|旭町/);
  assert.match(s.find((r) => r.organization_name === '静岡市').snapshot.shimizu_visit_only, /郵送先にしない/);
  // 浜松：郵送先は未確認（null）。来庁先（確認済み）とは区別。他係の電話/階を流用しない
  const hama = o.find((r) => r.organization_name === '浜松市');
  const hs = s.find((r) => r.organization_name === '浜松市').snapshot;
  assert.equal(hs.mail_address, null); assert.equal(hs.mail_status, 'unverified');
  assert.ok(!hs.checked_fields.includes('mail_address'));
  assert.equal(hs.visit_address, EXPECT.浜松市.addr);
  assert.match(hs.mail_note, /未確認/); assert.match(hs.mail_note, /郵送前に担当へ確認/);
  assert.match(hama.notes, /郵送先は.*確認できていないため記録していません（未確認）/);
  assert.match(hama.notes, /郵送する前に担当（電話053-457-2152）へ確認/);
  assert.doesNotMatch(hama.notes, /〒/, '浜松の郵送先（〒付き住所）を作らない');
  assert.doesNotMatch(hama.notes + hama.address + hama.phone + hama.postal_code + hama.name, /2144|2156|3階/);
  assert.match(hama.notes, /旧7区は対象外/); assert.match(hama.notes, /申告書は1通/); assert.match(hama.notes, /区ではなく浜松市を選択/);
  assert.equal(hama.postal_code, '430-0948'); assert.equal(hama.phone, '053-457-2152');
  // 郵送先確認済みの2市は mail_address を持つ
  for (const city of ['新潟市', '静岡市']) assert.equal(typeof s.find((r) => r.organization_name === city).snapshot.mail_address, 'string');
  const j = (await db.query(`SELECT m.code, o.organization_name, j.is_primary, j.priority, j.scope_type, j.effective_to, j.effective_from, j.notes FROM submission_jurisdictions j
    JOIN submission_offices o ON o.id=j.office_id JOIN municipalities m ON m.id=j.municipality_scope_id
    WHERE j.office_category='municipal_tax' AND o.name NOT LIKE 'SENTINEL%' ORDER BY m.code`)).rows;
  assert.equal(j.length, 14);
  for (const code of ALL14) {
    const r = j.find((x) => x.code === code);
    assert.ok(r, code); assert.equal(r.organization_name, CITY_OF[code], code); assert.equal(r.is_primary, true);
    assert.equal(r.priority, 0); assert.equal(r.scope_type, 'municipality'); assert.equal(r.effective_to, null);
    assert.equal(iso(r.effective_from), '2026-12-07');
    assert.match(r.notes, /検索単位/); assert.match(r.notes, /区ごとに別の申告書を作る意味ではない/);
  }
  for (const [city, n] of [['新潟市', 8], ['静岡市', 3], ['浜松市', 3]]) assert.equal(j.filter((x) => x.organization_name === city).length, n, city);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE scope_type<>'municipality' AND office_category='municipal_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE office_category='municipal_asset_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM procedure_submission_rules WHERE procedure_id=65`), 0);
  const after = await dump(db);
  for (const line of before.split('\n').filter((l) => l && l !== '--')) assert.ok(after.includes(line), '既存行が不変: ' + line.slice(0, 50));
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices`), 5 + 3);
  assert.equal(await count(db, `SELECT count(*)::int n FROM office_sources`), 5 + 3);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions`), 5 + 14);
  console.log('  counts: offices +3 / sources +3 / jurisdictions +14');
});

await test('同一パッチの再適用は完全no-op（全表が同一）', async () => {
  const db = await fresh(); await applyOk(db);
  const a = await dump(db); await applyOk(db); assert.equal(await dump(db), a);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE data_version=1 AND last_verified_at='2026-12-07'`), 3);
});

await test('区が欠けている／都道府県不正／区名不一致／別県の区は失敗しロールバック（旧区名・取り違え含む）', async () => {
  for (const sql of [
    `DELETE FROM municipalities WHERE code='221406'`,
    `DELETE FROM municipalities WHERE code='151084'`,
    `UPDATE prefectures SET code='99' WHERE code='15'`,
    `UPDATE prefectures SET code='99' WHERE code='22'`,
    `UPDATE municipalities SET name='浜松市北区' WHERE code='221392'`, // 再編前の旧区名
    `UPDATE municipalities SET name='浜松市中区' WHERE code='221384'`, // 旧区名
    `UPDATE municipalities SET name='静岡市清水区X' WHERE code='221031'`,
    `UPDATE municipalities SET name='静岡市葵区' WHERE code='221023'`, // 区の取り違え
    `UPDATE municipalities SET name='新潟市西蒲区X' WHERE code='151084'`,
    `UPDATE municipalities SET name='新潟市南区' WHERE code='151041'`,
    `UPDATE municipalities SET name='浜松市中央区' WHERE code='221015'`, // 静岡の区コードが浜松の名称
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='15') WHERE code='221023'`, // 静岡の区が新潟県
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='22') WHERE code='151025'`, // 新潟の区が静岡県
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='13') WHERE code='221392'`,
  ]) {
    const db = await fresh(); await db.exec(sql); await applyFails(db, /公開マスター照合/);
  }
});

await test('procedure 65 の code/name/office_type が違う、または欠けると失敗', async () => {
  for (const sql of [
    `UPDATE procedures SET office_type='tax_office' WHERE id=65`,
    `UPDATE procedures SET name='別名' WHERE id=65`,
    `UPDATE procedures SET code='X65' WHERE id=65`,
    `UPDATE procedures SET office_type=NULL WHERE id=65`,
    `DELETE FROM procedures WHERE id=65`,
  ]) { const db = await fresh(); await db.exec(sql); await applyFails(db, /procedure 65/); }
});

await test('procedure 65 に想定外の有効規則があれば失敗（無効規則のみ許容）', async () => {
  for (const sql of [
    `INSERT INTO procedure_submission_rules (procedure_id,office_category) VALUES (65,'municipal_tax')`,
    `INSERT INTO procedure_submission_rules (procedure_id,office_category,priority) VALUES (65,'tax_office',3)`,
  ]) { const db = await fresh(); await db.exec(sql); await applyFails(db, /想定外の有効な規則/); }
  const db = await fresh();
  await db.exec(`INSERT INTO procedure_submission_rules (procedure_id,office_category,is_active) VALUES (65,'municipal_tax',false)`);
  await applyOk(db);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax' AND notes LIKE '%検索単位%'`), 14);
});

await test('新潟県・静岡県全体／全国範囲の法人市民税管轄があれば失敗（代替管轄で解決が曖昧になる）', async () => {
  for (const sql of [
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL福岡市法人市民税窓口' AND p.code='15'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL福岡市法人市民税窓口' AND p.code='22'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,is_primary) SELECT o.id,'municipal_tax','national',false FROM submission_offices o WHERE o.name='SENTINEL福岡市法人市民税窓口'`,
  ]) { const db = await fresh(); await db.exec(sql); await applyFails(db, /新潟県・静岡県全体または全国範囲/); }
  // 別県の県単位の管轄、または他区分(other)の県単位は対象外（許容）
  const db = await fresh();
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL福岡市法人市民税窓口' AND p.code='40'`);
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'other','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL新潟市その他窓口' AND p.code='15'`);
  await applyOk(db);
});

await test('同じ市・区分・名称の既存窓口／14区の既存主管轄があれば失敗（上書きしない）', async () => {
  for (const sql of [
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','新潟市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','静岡市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','浜松市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,name) VALUES ('municipal_tax','浜松市 財務部 市民税課 法人・事業所税グループ（元目分庁舎1階）')`,
    ...['151017', '221031', '221392'].map((code) => `INSERT INTO submission_offices (office_category,name) VALUES ('municipal_tax','他の窓口${code}');
     INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id)
       SELECT o.id,'municipal_tax','municipality',m.id FROM submission_offices o, municipalities m WHERE o.name='他の窓口${code}' AND m.code='${code}'`),
  ]) { const db = await fresh(); await db.exec(sql); await applyFails(db, /既に存在/); }
});

await test('部分適用・内容改変・余分な紐づけは再適用で失敗（窓口/管轄/情報源/改ざん/余分/浜松郵送先の補完）', async () => {
  for (const sql of [
    `DELETE FROM submission_jurisdictions WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='221406')`,
    `DELETE FROM submission_jurisdictions WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='151084')`,
    `DELETE FROM office_sources WHERE office_id=${OFFICE_ID('静岡市')}`,
    `DELETE FROM submission_offices WHERE ${NEW_OFFICE_WHERE('浜松市')}`,
    `UPDATE submission_offices SET phone='000' WHERE ${NEW_OFFICE_WHERE('新潟市')}`,
    `UPDATE submission_offices SET phone='053-457-2144' WHERE ${NEW_OFFICE_WHERE('浜松市')}`,
    `UPDATE submission_offices SET postal_code='430-0000' WHERE ${NEW_OFFICE_WHERE('浜松市')}`,
    `UPDATE submission_offices SET data_version=2 WHERE ${NEW_OFFICE_WHERE('静岡市')}`,
    `UPDATE submission_offices SET business_hours='9-17' WHERE ${NEW_OFFICE_WHERE('新潟市')}`,
    `UPDATE submission_offices SET e_filing_url='https://example.invalid/' WHERE ${NEW_OFFICE_WHERE('新潟市')}`,
    `UPDATE submission_offices SET email='x@example.invalid' WHERE ${NEW_OFFICE_WHERE('浜松市')}`,
    `UPDATE submission_offices SET notes=notes || ' 郵送先は〒430-0948 浜松市' WHERE ${NEW_OFFICE_WHERE('浜松市')}`,
    `UPDATE office_sources SET snapshot=jsonb_set(snapshot,'{mail_address}','"〒430-0948 静岡県浜松市中央区元目町120番地の1"') WHERE office_id=${OFFICE_ID('浜松市')}`,
    `UPDATE office_sources SET snapshot=jsonb_set(snapshot,'{checked_fields}',(snapshot->'checked_fields') || '"mail_address"'::jsonb) WHERE office_id=${OFFICE_ID('浜松市')}`,
    `UPDATE office_sources SET snapshot='{}'::jsonb WHERE office_id=${OFFICE_ID('新潟市')}`,
    `UPDATE office_sources SET source_url='https://example.invalid/' WHERE office_id=${OFFICE_ID('静岡市')}`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'tax_office','municipality',m.id,false FROM submission_offices o, municipalities m WHERE ${OW('新潟市')} AND m.code='401331'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'municipal_tax','municipality',m.id,false FROM submission_offices o, municipalities m WHERE ${OW('静岡市')} AND m.code='222011'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'municipal_tax','municipality',m.id,false FROM submission_offices o, municipalities m WHERE ${OW('浜松市')} AND m.code='221309'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE ${OW('新潟市')} AND p.code='40'`,
    // 区の付け替え（静岡の区が浜松の窓口へ、新潟の区が静岡の窓口へ）
    `UPDATE submission_jurisdictions SET office_id=${OFFICE_ID('浜松市')} WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='221023') AND office_category='municipal_tax'`,
    `UPDATE submission_jurisdictions SET office_id=${OFFICE_ID('静岡市')} WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='151033') AND office_category='municipal_tax'`,
    `UPDATE submission_jurisdictions SET effective_from=DATE '2026-12-08' WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='151017') AND office_category='municipal_tax' AND office_id=${OFFICE_ID('新潟市')}`,
    `UPDATE submission_jurisdictions SET notes='x' WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='221392') AND office_category='municipal_tax'`,
  ]) { const db = await fresh(); await applyOk(db); await db.exec(sql); await applyFails(db, /完全な適用済み状態ではありません|既に存在/); }
});

await test('書込途中のCHECK拒否（2窓口と先の管轄の追加後）でも全体がロールバックし、既存行が残る', async () => {
  const db = await fresh();
  await db.exec(`ALTER TABLE submission_offices ADD CONSTRAINT t_mid CHECK (organization_name IS DISTINCT FROM '静岡市' OR office_category <> 'municipal_tax')`);
  await applyFails(db, /t_mid/);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE ${NEW_OFFICES}`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM office_sources WHERE publisher_name IN ('新潟市','浜松市','静岡市')`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax'`), 3); // sentinelの3件のみ
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE name LIKE 'SENTINEL%'`), 5);
  await db.exec(`ALTER TABLE submission_offices DROP CONSTRAINT t_mid`);
  await applyOk(db);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax' AND notes LIKE '%検索単位%'`), 14);
});

await test('パッチはINSERT専用（UPDATE/DELETE/永続DDL/GRANT/ON CONFLICT/規則追加なし、本番自動実行なし）、浜松は郵送先・他係情報を持たない', async () => {
  const body = PATCH.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(body, /\b(GRANT|REVOKE|ALTER|TRUNCATE|DROP (TABLE|POLICY|FUNCTION|INDEX)|CREATE (POLICY|FUNCTION|INDEX))\b/i);
  assert.equal((body.match(/CREATE TABLE/gi) ?? []).length, 0, '永続テーブルなし');
  assert.equal((body.match(/CREATE TEMP TABLE[^;]*ON COMMIT DROP;/gi) ?? []).length, 2);
  assert.doesNotMatch(body, /ON CONFLICT/i);
  assert.doesNotMatch(body, /\bUPDATE\b|\bDELETE\b/i);
  assert.doesNotMatch(body, /INSERT INTO procedure_submission_rules|INSERT INTO procedures|INSERT INTO municipalities/i);
  assert.deepEqual([...body.matchAll(/INSERT INTO (\w+)/gi)].map((m) => m[1]).filter((t) => !t.startsWith('_m3_')).sort(), ['office_sources', 'submission_jurisdictions', 'submission_offices']);
  assert.match(body, /^\s*BEGIN;/m); assert.match(body, /COMMIT;\s*$/m);
  assert.match(body, /SET LOCAL search_path = pg_catalog, public/);
  assert.match(body, /SHARE ROW EXCLUSIVE MODE/);
  assert.match(body, /municipal-tax-stage3/);
  assert.doesNotMatch(body, /left\(\s*\w+\.?code,\s*3\)|city_prefix/i, '先頭3桁(221)の接頭辞で市を区別しない');
  // 浜松の旧7区コードは含めない／現行3区のみ
  for (const old of ['221309', '221317', '221325', '221333', '221341', '221350', '221368']) assert.ok(!body.includes(old), `旧コード${old}を含まない`);
  const hamaSql = body.slice(body.indexOf("('浜松市', '22'"), body.indexOf('CREATE TEMP TABLE _m3_wards'));
  assert.match(hamaSql, /"mail_address":null/);
  assert.doesNotMatch(hamaSql, /2144|2156|3階/);
});

// ── 行 → 実際の解決・変換・UIアダプタ（純粋モジュール）─────────────────────

async function loadResolveData(db) {
  const offices = (await db.query(`SELECT * FROM submission_offices`)).rows.map((r) => ({
    id: r.id, officeCategory: r.office_category, organizationName: r.organization_name, name: r.name,
    postalCode: r.postal_code, address: r.address, phone: r.phone, fax: r.fax, email: r.email, websiteUrl: r.website_url,
    officialUrl: r.official_url, eFilingUrl: r.e_filing_url, downloadPageUrl: r.download_page_url, mapUrl: r.map_url,
    businessHours: r.business_hours, notes: r.notes, officialUrlStatus: r.official_url_status,
    officialUrlCheckedAt: r.official_url_checked_at, fallbackUrl: r.fallback_url, dataVersion: r.data_version,
    lastVerifiedAt: iso(r.last_verified_at), verificationDueAt: iso(r.verification_due_at), updateFrequency: r.update_frequency, isActive: r.is_active,
  }));
  const jurisdictions = (await db.query(`SELECT * FROM submission_jurisdictions`)).rows.map((r) => ({
    id: r.id, officeId: r.office_id, officeCategory: r.office_category, scopeType: r.scope_type,
    municipalityScopeId: r.municipality_scope_id, prefectureScopeId: r.prefecture_scope_id, isPrimary: r.is_primary,
    priority: r.priority, effectiveFrom: iso(r.effective_from), effectiveTo: iso(r.effective_to), notes: r.notes,
  }));
  const sources = (await db.query(`SELECT * FROM office_sources WHERE is_current`)).rows.map((r) => ({
    id: r.id, officeId: r.office_id, sourceType: r.source_type, publisherName: r.publisher_name, sourceUrl: r.source_url,
    retrievedAt: iso(r.retrieved_at), verificationMethod: r.verification_method, verifiedBy: r.verified_by,
    status: r.status, isCurrent: r.is_current, notes: r.notes,
  }));
  const rules = (await db.query(`SELECT * FROM procedure_submission_rules WHERE procedure_id=65 AND is_active`)).rows;
  return {
    rules: rules.map((r) => ({ id: r.id, procedureId: r.procedure_id, officeCategory: r.office_category, conditions: r.conditions, recipientScope: r.recipient_scope, priority: r.priority, isActive: r.is_active, notes: r.notes })),
    jurisdictions, officesById: new Map(offices.map((o) => [o.id, o])),
    currentSourceByOfficeId: new Map(sources.map((s) => [s.officeId, s])),
  };
}
async function location(db, code) {
  const r = (await db.query(`SELECT m.id, m.prefecture_id FROM municipalities m WHERE m.code=$1`, [code])).rows[0];
  return { municipalityId: r.id, prefectureId: r.prefecture_id };
}
function resolveFor(procedureId, procedureOfficeType, loc, data) {
  const match = matchSubmissionOfficeCandidate({ procedureId, procedureOfficeType, location: loc, context: {} }, data);
  const status = decideStatus(match);
  return { match, status };
}
// 旧結果（会社所在地以外の旧窓口。混入確認のため map_url 等は持たせない）
const OLD_OFFICE = { name: '旧：市区町村税務課', official_url: null, website_url: null, fallback_url: null, map_url: null, official_url_status: undefined };
function scheduleProcedure(office) {
  return { id: 65, code: 'MUNICIPAL_RESIDENT_TAX_RETURN', name: '法人市民税申告', description: 'test', category: 'local_tax', timing_type: 'fiscal_offset', timing_label: '期限は既存のまま',
    next_deadline: '既存', next_deadline_date: '2027-01-31', office, official_links: [], submission_method: '窓口、郵送、eLTAX' };
}

await test('14区×65：規則なし・既存フォールバックで市ごとに正確な窓口と公式リンクがUIアダプタまで到達（3市の混同・浜松の郵送先捏造なし）', async () => {
  const db = await fresh(); await applyOk(db);
  const data = await loadResolveData(db);
  assert.equal(data.rules.length, 0, '規則を追加していない');
  const seenOffice = new Map();
  let n = 0;
  for (const [city, , wards] of WARDS) for (const [code, ward] of wards) {
    const loc = await location(db, code);
    const { match, status } = resolveFor(65, 'municipal_tax', loc, data);
    assert.equal(match.kind, 'found'); assert.equal(match.matchedRuleId, null); assert.equal(match.scopeTier, 'municipality');
    assert.equal(status, 'resolved', city + ward);
    const office = match.primary && data.officesById.get(match.primary.officeId);
    assert.equal(office.organizationName, city, `${city}${ward}は${city}の窓口`); assert.equal(office.officeCategory, 'municipal_tax');
    assert.equal(CITY_OF[code], city);
    // 窓口の電話・郵便番号・住所が公式確認値と完全一致
    assert.equal(office.phone, EXPECT[city].phone); assert.equal(office.postalCode, EXPECT[city].postal); assert.equal(office.address, EXPECT[city].addr);
    seenOffice.set(city, office.id);
    const verification = decideVerification(office, data.currentSourceByOfficeId.get(office.id), new Date('2026-12-07T00:00:00'));
    assert.equal(verification, 'verified');
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status }), true);
    const view = { officeCategory: office.officeCategory, name: office.name, organizationName: office.organizationName, address: office.address, phone: office.phone,
      officialUrl: office.officialUrl, websiteUrl: office.websiteUrl, mapUrl: office.mapUrl, fallbackUrl: office.fallbackUrl };
    const merged = mergeOfficeOverlay(OLD_OFFICE, view, verification);
    assert.deepEqual(Object.keys(merged).sort(), ['fallback_url', 'map_url', 'name', 'official_url', 'official_url_status', 'website_url']);
    const info = buildRoadmapSubmissionInfo(scheduleProcedure(merged));
    assert.equal(info.officeName, EXPECT[city].name);
    assert.equal(info.url, EXPECT[city].url); assert.equal(info.linkKind, 'official'); assert.equal(info.urlStatus, 'verified');
    assert.equal(info.label, '公式ページ');
    assert.equal(info.notice, undefined);
    // 他の2市の窓口名・URLが混ざらない
    const flat = JSON.stringify([merged, info]);
    for (const other of Object.keys(EXPECT).filter((k) => k !== city)) {
      assert.ok(!flat.includes(EXPECT[other].name) && !flat.includes(EXPECT[other].url), `${city}${ward}に${other}が混入しない`);
    }
    assert.doesNotMatch(flat, /資産課税|償却資産|処理済み|2144|2156/);
    assert.ok(!flat.includes(EXPECT[city].phone) && !flat.includes(EXPECT[city].addr), '電話/住所はUI情報へ運ばない（既存契約）');
    n++;
  }
  assert.equal(n, 14);
  assert.equal(new Set(seenOffice.values()).size, 3, '3市は互いに別の窓口');
  // 浜松：窓口行に郵送先の手がかり（〒付き住所・メール）がなく、公式リンクのみ
  const hama = data.officesById.get(seenOffice.get('浜松市'));
  assert.equal(hama.email, null); assert.doesNotMatch(String(hama.notes), /〒/);
  // 新潟の中央区の区コードも新潟の唯一の窓口へ（窓口サービス課は窓口として存在しない）
  const chuo = resolveFor(65, 'municipal_tax', await location(db, '151033'), data);
  assert.equal(data.officesById.get(chuo.match.primary.officeId).name, EXPECT.新潟市.name);
  assert.equal([...data.officesById.values()].filter((o) => /窓口サービス課|清水市税事務所/.test(o.name)).length, 0);
});

await test('対象外・未登録・複数候補は旧結果維持（66/67/71・旧浜松コード・他の新潟/静岡市・別区分・既存の仙台等）', async () => {
  const db = await fresh(); await applyOk(db);
  let data = await loadResolveData(db);
  for (const code of ALL14) {
    const r66 = resolveFor(66, 'municipal_asset_tax', await location(db, code), data);
    assert.equal(r66.status, 'not_supported');
    for (const pid of [66, 67, 71]) {
      assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: pid, status: 'resolved' }), false, `${code}/${pid}`);
      assert.equal(isPhase5_2Target(code, pid), false, `${code}/${pid}`);
    }
    assert.equal(isPhase5_2Target(code, 65), true);
  }
  // 登録なし（長岡市・沼津市・渋谷区・浜松の旧コード2件）→ 未登録として旧結果維持
  for (const code of ['152021', '222011', '131130', ...OLD_HAMAMATSU.map(([c]) => c)]) {
    const r = resolveFor(65, 'municipal_tax', await location(db, code), data);
    assert.equal(r.status, 'not_supported', code);
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status: r.status }), false, code);
    assert.equal(isPhase5_2Target(code, 65), false, code);
  }
  // 市区町村未確定は insufficient_profile
  assert.equal(resolveFor(65, 'municipal_tax', { municipalityId: null, prefectureId: 1 }, data).status, 'insufficient_profile');
  // 新潟北区の「other」区分の窓口があっても municipal_tax 解決に混ざらない
  const kita = resolveFor(65, 'municipal_tax', await location(db, '151017'), data);
  assert.equal(data.officesById.get(kita.match.primary.officeId).name, EXPECT.新潟市.name);
  // 既存仙台の窓口は不変で、新潟・静岡・浜松の窓口が仙台に解決されない
  assert.equal(data.officesById.get(resolveFor(65, 'municipal_tax', await location(db, '041017'), data).match.primary.officeId).name, 'SENTINEL仙台市法人市民税窓口');
  // 複数候補（非主管轄の代替窓口を追加）→ multiple_candidates → 旧結果維持
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary,priority)
    SELECT o.id,'municipal_tax','municipality',m.id,false,1 FROM submission_offices o, municipalities m WHERE o.name='SENTINEL福岡市法人市民税窓口' AND m.code='221392'`);
  data = await loadResolveData(db);
  const multi = resolveFor(65, 'municipal_tax', await location(db, '221392'), data);
  assert.equal(multi.status, 'multiple_candidates');
  assert.equal(shouldUseCutoverResult({ municipalityCode: '221392', procedureId: 65, status: multi.status }), false);
  // 適用前（窓口なし）の14区も旧結果維持
  const pre = await fresh();
  const preData = await loadResolveData(pre);
  for (const code of ALL14) {
    const r = resolveFor(65, 'municipal_tax', await location(pre, code), preData);
    assert.equal(r.status, 'not_supported');
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status: r.status }), false);
  }
});

await test('cutover対象：既存9対象はバイト不変、新3市は14区×65のみ（合計12）、他は不変', async () => {
  const strip = (t) => JSON.stringify([t.cityLabel, t.municipalityCodes, t.procedureIds]);
  const T = PHASE5_2_CUTOVER_TARGETS.slice(0, 12); // stage3時点の先頭12件（後続追加で変わらない）
  assert.equal(T.length, 12);
  assert.equal(strip(T[0]), JSON.stringify(['札幌市', ['011011', '011029', '011037', '011045', '011053', '011061', '011070', '011088', '011096', '011100'], [65, 66]]));
  assert.equal(strip(T[1]), JSON.stringify(['福岡市', ['401315', '401323', '401331', '401340', '401358', '401366', '401374'], [65]]));
  assert.equal(strip(T[2]), JSON.stringify(['北九州市', ['401013', '401030', '401056', '401064', '401072', '401081', '401099'], [65]]));
  assert.equal(strip(T[3]), JSON.stringify(['仙台市', ['041017', '041025', '041033', '041041', '041050'], [65]]));
  assert.equal(strip(T[4]), JSON.stringify(['さいたま市', ['111015', '111023', '111031', '111040', '111058', '111066', '111074', '111082', '111091', '111104'], [65]]));
  assert.equal(strip(T[5]), JSON.stringify(['千葉市', ['121011', '121029', '121037', '121045', '121053', '121061'], [65]]));
  assert.equal(strip(T[6]), JSON.stringify(['横浜市', ['141011', '141020', '141038', '141046', '141054', '141062', '141071', '141089', '141097', '141101', '141119', '141127', '141135', '141143', '141151', '141160', '141178', '141186'], [65]]));
  assert.equal(strip(T[7]), JSON.stringify(['川崎市', ['141313', '141321', '141330', '141348', '141356', '141364', '141372'], [65]]));
  assert.equal(strip(T[8]), JSON.stringify(['相模原市', ['141518', '141526', '141534'], [65]]));
  assert.deepEqual(T.slice(9).map((t) => [t.cityLabel, t.municipalityCodes.length, t.procedureIds]), [['新潟市', 8, [65]], ['静岡市', 3, [65]], ['浜松市', 3, [65]]]);
  assert.deepEqual(T.slice(9).flatMap((t) => [...t.municipalityCodes]), ALL14);
  // 各市のコードは自市の一覧にだけ属し、他の2市（特に221で重なる静岡/浜松）と重ならない
  for (const [city, , wards] of WARDS) {
    const t = T.find((x) => x.cityLabel === city);
    assert.deepEqual([...t.municipalityCodes], wards.map(([c]) => c));
  }
  const all = T.flatMap((t) => [...t.municipalityCodes]);
  assert.equal(new Set(all).size, all.length, '全対象で区コードの重複なし');
  // 既存対象ペアの判定が不変
  for (const code of T[0].municipalityCodes) { assert.equal(isPhase5_2Target(code, 65), true); assert.equal(isPhase5_2Target(code, 66), true); assert.equal(isPhase5_2Target(code, 67), false); }
  for (const t of T.slice(1)) for (const code of t.municipalityCodes) { assert.equal(isPhase5_2Target(code, 65), true); assert.equal(isPhase5_2Target(code, 66), false); }
  // 新コード以外（旧浜松7区・他市・東京・未知・null）は対象外のまま
  for (const code of ['151009', '151000', '152021', '221007', '221309', '221317', '221325', '221333', '221341', '221350', '221368', '221376', '221414', '222011', '131130', '999999']) for (const pid of [65, 66, 67, 71]) assert.equal(isPhase5_2Target(code, pid), false, `${code}/${pid}`);
  assert.equal(isPhase5_2Target(null, 65), false);
});

console.log(`ALL ${nTests} PASS`);
