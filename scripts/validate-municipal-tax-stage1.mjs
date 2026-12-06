// 法人市民税申告（procedure 65）第1弾パッチ（scripts/sql/20261207-municipal-tax-stage1.sql）の隔離検証。
// インメモリPGliteのみ使用（ネットワーク・本番・.envなし）。リポジトリの制約を最小限で再現した合成データで、
// 実際のパッチSQLを実行する。procedure 65は office_type='municipal_tax'・規則なし（既定フォールバック）。
// 後半は、投入された行を実際の純粋モジュール（resolve/stateModel/cutover/roadmapSubmissionInfo）へ通して確認する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { matchSubmissionOfficeCandidate } from '../src/lib/submissionDirectory/resolve.ts';
import { decideStatus, decideVerification } from '../src/lib/submissionDirectory/stateModel.ts';
import { PHASE5_2_CUTOVER_TARGETS, isPhase5_2Target, shouldUseCutoverResult, mergeOfficeOverlay } from '../src/lib/submissionDirectoryCutover/decision.ts';
import { buildRoadmapSubmissionInfo } from '../src/lib/roadmapSubmissionInfo.ts';

const PATCH = readFileSync(new URL('./sql/20261207-municipal-tax-stage1.sql', import.meta.url), 'utf8');

const WARDS = [
  ['04', '041', '仙台市', [['041017', '青葉区'], ['041025', '宮城野区'], ['041033', '若林区'], ['041041', '太白区'], ['041050', '泉区']]],
  ['11', '111', 'さいたま市', [['111015', '西区'], ['111023', '北区'], ['111031', '大宮区'], ['111040', '見沼区'], ['111058', '中央区'], ['111066', '桜区'], ['111074', '浦和区'], ['111082', '南区'], ['111091', '緑区'], ['111104', '岩槻区']]],
  ['12', '121', '千葉市', [['121011', '中央区'], ['121029', '花見川区'], ['121037', '稲毛区'], ['121045', '若葉区'], ['121053', '緑区'], ['121061', '美浜区']]],
];
const ALL21 = WARDS.flatMap(([, , , w]) => w.map(([c]) => c));
const EXPECT = {
  仙台市: { name: '仙台市 財政局 市民税企画課 法人課税係（窓口：北庁舎4階）', postal: '980-8671', addr: '宮城県仙台市青葉区二日町1番1号（仙台市役所北庁舎4階）', phone: '022-214-1101', url: 'https://www.city.sendai.jp/hojinkaze/kurashi/tetsuzuki/zekin/hojin/todokede.html', second: 'https://www.city.sendai.jp/soshikikanri/shise/gaiyo/soshiki/024/033.html' },
  さいたま市: { name: 'さいたま市 財政局 北部市税事務所 法人課税課 法人・諸税係（大宮区役所5階）', postal: '330-8501', addr: '埼玉県さいたま市大宮区吉敷町1丁目124番地1（大宮区役所5階）', phone: '048-646-3272', url: 'https://www.city.saitama.lg.jp/005/004/002/p002998.html', second: 'https://www.city.saitama.lg.jp/006/015/038/005/p068809.html' },
  千葉市: { name: '千葉市 東部市税事務所 法人課 法人班（若葉区役所内）', postal: '264-8582', addr: '千葉県千葉市若葉区桜木北2丁目1番1号（若葉区役所内）', phone: '043-233-8142', url: 'https://www.city.chiba.jp/zaiseikyoku/zeimu/kazeikanri/houjinshiminzeishinkokusyo.html', second: 'https://www.city.chiba.jp/zaiseikyoku/zeimu/tobushizei/hojin/houjinshiminzeiq-a.html' },
};
const SENDAI_MAIL = '〒980-8671 宮城県仙台市青葉区国分町3丁目7番1号 仙台市財政局市民税企画課';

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

async function fresh() {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(`INSERT INTO organization_types VALUES ('municipal_asset_tax'),('tax_office'),('municipal_tax'),('other');
    INSERT INTO procedures (id,code,name,office_type) VALUES
      (65,'MUNICIPAL_RESIDENT_TAX_RETURN','法人市民税申告','municipal_tax'),
      (66,'DEPRECIABLE_ASSET_TAX_RETURN','償却資産申告','municipal_asset_tax'),
      (67,'SALARY_PAYMENT_REPORT','給与支払報告書','municipal_tax'),(71,'OTHER71','その他','other');
    INSERT INTO procedure_submission_rules (procedure_id, office_category) VALUES (66,'municipal_asset_tax');
    INSERT INTO prefectures (code,name) VALUES ('01','北海道'),('04','宮城県'),('11','埼玉県'),('12','千葉県'),('13','東京都'),('40','福岡県');
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'401331','福岡市中央区' FROM prefectures WHERE code='40';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'011011','札幌市中央区' FROM prefectures WHERE code='01';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'131130','渋谷区' FROM prefectures WHERE code='13';`);
  for (const [pref, , city, wards] of WARDS)
    for (const [code, ward] of wards)
      await db.query('INSERT INTO municipalities (prefecture_id, code, name) SELECT id,$1,$2 FROM prefectures WHERE code=$3', [code, city + ward, pref]);
  // 無関係な窓口・情報源・管轄（変化しないことの目印）。既存の法人市民税3市・他区分(other)・税務署を含む。
  await db.exec(`INSERT INTO submission_offices (office_category,organization_name,name,phone,official_url,official_url_status) VALUES
      ('tax_office',NULL,'SENTINEL税務署','000',NULL,'ok'),
      ('municipal_tax','福岡市','SENTINEL福岡市法人市民税窓口','092-000','https://fukuoka.invalid/x','ok'),
      ('municipal_tax','札幌市','SENTINEL札幌市法人市民税窓口','011-000','https://sapporo.invalid/x','ok'),
      ('other','仙台市','SENTINEL仙台市その他窓口','022-000',NULL,'ok');
    INSERT INTO office_sources (office_id,source_type,publisher_name,retrieved_at,verification_method) SELECT id,'nta','SENTINEL','2026-07-03','official_page_check' FROM submission_offices;
    INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id)
      SELECT o.id,o.office_category,'municipality',m.id FROM submission_offices o JOIN municipalities m ON
        (o.name='SENTINEL税務署' AND m.code='401331') OR (o.name='SENTINEL福岡市法人市民税窓口' AND m.code='401331')
        OR (o.name='SENTINEL札幌市法人市民税窓口' AND m.code='011011') OR (o.name='SENTINEL仙台市その他窓口' AND m.code='041017');`);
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

let nTests = 0;
const test = async (name, fn) => { await fn(); nTests++; console.log('PASS', name); };

// ── SQL ────────────────────────────────────────────────────────────────

await test('成功：窓口3・情報源3・管轄21が正確、無関係な行（既存法人市民税3市・other・規則）は不変', async () => {
  const db = await fresh();
  const before = await dump(db);
  await applyOk(db);
  const o = (await db.query(`SELECT * FROM submission_offices WHERE office_category='municipal_tax' AND name NOT LIKE 'SENTINEL%' ORDER BY id`)).rows;
  assert.equal(o.length, 3);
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
  const s = (await db.query(`SELECT s.*, o.organization_name FROM office_sources s JOIN submission_offices o ON o.id=s.office_id WHERE o.office_category='municipal_tax' AND o.name NOT LIKE 'SENTINEL%'`)).rows;
  assert.equal(s.length, 3);
  for (const r of s) {
    const e = EXPECT[r.organization_name];
    assert.equal(r.source_type, 'municipal_government'); assert.equal(r.verification_method, 'official_page_check');
    assert.equal(r.verified_by, null); assert.equal(r.status, 'active'); assert.equal(r.is_current, true);
    assert.equal(r.source_url, e.url); assert.equal(iso(r.retrieved_at), '2026-12-07');
    assert.equal(r.snapshot.patch, 'municipal-tax-stage1-20261207'); assert.equal(r.snapshot.procedure_id, 65);
    assert.equal(r.snapshot.primary_url, e.url); assert.equal(r.snapshot.secondary_url, e.second);
    assert.equal(r.snapshot.visit_address, e.addr); assert.equal(r.snapshot.all_forms_checked, false);
  }
  // 仙台：来庁住所と郵送先は別（addressは来庁先、郵送先はnotes/snapshotに明記）、電話は1101（1102ではない）
  const sendai = o.find((r) => r.organization_name === '仙台市');
  assert.match(sendai.address, /二日町1番1号/); assert.doesNotMatch(sendai.address, /国分町/);
  assert.match(sendai.notes, /窓口と郵送先は異なります/); assert.match(sendai.notes, /国分町3丁目7番1号/);
  assert.match(sendai.notes, /1101/); assert.equal(sendai.phone, '022-214-1101');
  assert.equal(s.find((r) => r.organization_name === '仙台市').snapshot.mail_address, SENDAI_MAIL);
  assert.match(s.find((r) => r.organization_name === '仙台市').snapshot.phone_basis, /1101.*1102/);
  const saitama = o.find((r) => r.organization_name === 'さいたま市');
  assert.match(saitama.notes, /南部市税事務所とは別/); assert.match(saitama.notes, /令和9年1月4日/);
  const chiba = o.find((r) => r.organization_name === '千葉市');
  assert.match(chiba.notes, /市民センター・連絡所では受付しません/); assert.match(chiba.notes, /8146とは別/);
  const j = (await db.query(`SELECT m.code, o.organization_name, j.is_primary, j.priority, j.scope_type, j.effective_to, j.effective_from, j.notes FROM submission_jurisdictions j
    JOIN submission_offices o ON o.id=j.office_id JOIN municipalities m ON m.id=j.municipality_scope_id
    WHERE j.office_category='municipal_tax' AND o.name NOT LIKE 'SENTINEL%' ORDER BY m.code`)).rows;
  assert.equal(j.length, 21);
  for (const [, , city, wards] of WARDS) for (const [code] of wards) {
    const r = j.find((x) => x.code === code);
    assert.ok(r, code); assert.equal(r.organization_name, city); assert.equal(r.is_primary, true);
    assert.equal(r.priority, 0); assert.equal(r.scope_type, 'municipality'); assert.equal(r.effective_to, null);
    assert.equal(iso(r.effective_from), '2026-12-07');
    assert.match(r.notes, /検索単位/); assert.match(r.notes, /区ごとに別の申告書を作る意味ではない/);
  }
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE office_category='municipal_asset_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM procedure_submission_rules WHERE procedure_id=65`), 0);
  // 既存行（sentinel・規則・procedures）は全行同一
  const after = await dump(db);
  for (const line of before.split('\n').filter((l) => l && l !== '--')) assert.ok(after.includes(line), '既存行が不変: ' + line.slice(0, 50));
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices`), 4 + 3);
  assert.equal(await count(db, `SELECT count(*)::int n FROM office_sources`), 4 + 3);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions`), 4 + 21);
  console.log('  counts: offices +3 / sources +3 / jurisdictions +21');
});

await test('同一パッチの再適用は完全no-op（全表が同一）', async () => {
  const db = await fresh(); await applyOk(db);
  const a = await dump(db); await applyOk(db); assert.equal(await dump(db), a);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE data_version=1 AND last_verified_at='2026-12-07'`), 3);
});

await test('区が欠けている／都道府県不正／区名不一致は失敗しロールバック', async () => {
  for (const sql of [`DELETE FROM municipalities WHERE code='111104'`, `UPDATE prefectures SET code='99' WHERE code='12'`, `UPDATE municipalities SET name='千葉市中央区X' WHERE code='121011'`]) {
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
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax' AND notes LIKE '%検索単位%'`), 21);
});

await test('同じ市・区分・名称の既存窓口／21区の既存主管轄があれば失敗（上書きしない）', async () => {
  for (const sql of [
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','仙台市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,name) VALUES ('municipal_tax','千葉市 東部市税事務所 法人課 法人班（若葉区役所内）')`,
    `INSERT INTO submission_offices (office_category,name) VALUES ('municipal_tax','他の窓口');
     INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id)
       SELECT o.id,'municipal_tax','municipality',m.id FROM submission_offices o, municipalities m WHERE o.name='他の窓口' AND m.code='111058'`,
  ]) { const db = await fresh(); await db.exec(sql); await applyFails(db, /既に存在/); }
});

await test('部分適用・内容改変・余分な紐づけは再適用で失敗（窓口/管轄/情報源/改ざん/余分）', async () => {
  for (const sql of [
    `DELETE FROM submission_jurisdictions WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='041050')`,
    `DELETE FROM office_sources WHERE office_id=(SELECT id FROM submission_offices WHERE organization_name='千葉市' AND office_category='municipal_tax')`,
    `DELETE FROM submission_offices WHERE organization_name='さいたま市'`,
    `UPDATE submission_offices SET phone='000' WHERE organization_name='仙台市' AND office_category='municipal_tax'`,
    `UPDATE submission_offices SET address='宮城県仙台市青葉区国分町3丁目7番1号' WHERE organization_name='仙台市' AND office_category='municipal_tax'`,
    `UPDATE submission_offices SET data_version=2 WHERE organization_name='千葉市' AND office_category='municipal_tax'`,
    `UPDATE submission_offices SET business_hours='9-17' WHERE organization_name='千葉市' AND office_category='municipal_tax'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'tax_office','municipality',m.id,false FROM submission_offices o, municipalities m WHERE o.organization_name='仙台市' AND o.office_category='municipal_tax' AND m.code='401331'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'municipal_tax','municipality',m.id,false FROM submission_offices o, municipalities m WHERE o.organization_name='さいたま市' AND o.office_category='municipal_tax' AND m.code='401331'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.organization_name='千葉市' AND o.office_category='municipal_tax' AND p.code='40'`,
    `UPDATE submission_jurisdictions SET effective_from=DATE '2026-12-08' WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='111015') AND office_category='municipal_tax'`,
    `UPDATE submission_jurisdictions SET notes='x' WHERE municipality_scope_id=(SELECT id FROM municipalities WHERE code='121011') AND office_category='municipal_tax'`,
    `UPDATE office_sources SET snapshot='{}'::jsonb WHERE office_id=(SELECT id FROM submission_offices WHERE organization_name='仙台市' AND office_category='municipal_tax')`,
    `UPDATE office_sources SET source_url='https://example.invalid/' WHERE office_id=(SELECT id FROM submission_offices WHERE organization_name='千葉市' AND office_category='municipal_tax')`,
  ]) { const db = await fresh(); await applyOk(db); await db.exec(sql); await applyFails(db, /完全な適用済み状態ではありません|既に存在/); }
});

await test('書込途中のCHECK拒否（2窓口と先の管轄の追加後）でも全体がロールバックし、既存行が残る', async () => {
  const db = await fresh();
  await db.exec(`ALTER TABLE submission_offices ADD CONSTRAINT t_mid CHECK (organization_name IS DISTINCT FROM '千葉市' OR office_category <> 'municipal_tax')`);
  await applyFails(db, /t_mid/);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE office_category='municipal_tax' AND name NOT LIKE 'SENTINEL%'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax'`), 2); // sentinelの2件のみ
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE name LIKE 'SENTINEL%'`), 4);
  await db.exec(`ALTER TABLE submission_offices DROP CONSTRAINT t_mid`);
  await applyOk(db);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax' AND notes LIKE '%検索単位%'`), 21);
});

await test('パッチはINSERT専用（UPDATE/DELETE/永続DDL/GRANT/ON CONFLICT/規則追加なし、本番自動実行なし）', async () => {
  const body = PATCH.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(body, /\b(GRANT|REVOKE|ALTER|TRUNCATE|DROP (TABLE|POLICY|FUNCTION|INDEX)|CREATE (POLICY|FUNCTION|INDEX))\b/i);
  assert.equal((body.match(/CREATE TABLE/gi) ?? []).length, 0, '永続テーブルなし');
  assert.equal((body.match(/CREATE TEMP TABLE[^;]*ON COMMIT DROP;/gi) ?? []).length, 2);
  assert.doesNotMatch(body, /ON CONFLICT/i);
  assert.doesNotMatch(body, /\bUPDATE\b|\bDELETE\b/i);
  assert.doesNotMatch(body, /INSERT INTO procedure_submission_rules|INSERT INTO procedures|INSERT INTO municipalities/i);
  assert.deepEqual([...body.matchAll(/INSERT INTO (\w+)/gi)].map((m) => m[1]).filter((t) => !t.startsWith('_m1_')).sort(), ['office_sources', 'submission_jurisdictions', 'submission_offices']);
  assert.match(body, /^\s*BEGIN;/m); assert.match(body, /COMMIT;\s*$/);
  assert.match(body, /SET LOCAL search_path = pg_catalog, public/);
  assert.match(body, /SHARE ROW EXCLUSIVE MODE/);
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
// 旧結果（会社所在地以外の旧窓口。資産/電話/所在地情報が混ざらないことの確認用に map_url 等は持たせない）
const OLD_OFFICE = { name: '旧：市区町村税務課', official_url: null, website_url: null, fallback_url: null, map_url: null, official_url_status: undefined };
function scheduleProcedure(office) {
  return { id: 65, code: 'MUNICIPAL_RESIDENT_TAX_RETURN', name: '法人市民税申告', description: 'test', category: 'local_tax', timing_type: 'fiscal_offset', timing_label: '期限は既存のまま',
    next_deadline: '既存', next_deadline_date: '2027-01-31', office, official_links: [], submission_method: '窓口、郵送、eLTAX' };
}

await test('21区×65：規則なし・既存フォールバックで正確な市窓口と公式リンクがUIアダプタまで到達（資産/電話/所在地の混入なし）', async () => {
  const db = await fresh(); await applyOk(db);
  const data = await loadResolveData(db);
  assert.equal(data.rules.length, 0, '規則を追加していない');
  let n = 0;
  for (const [, , city, wards] of WARDS) for (const [code, ward] of wards) {
    const loc = await location(db, code);
    const { match, status } = resolveFor(65, 'municipal_tax', loc, data);
    assert.equal(match.kind, 'found'); assert.equal(match.matchedRuleId, null); assert.equal(match.scopeTier, 'municipality');
    assert.equal(status, 'resolved', city + ward);
    const office = match.primary && data.officesById.get(match.primary.officeId);
    assert.equal(office.organizationName, city); assert.equal(office.officeCategory, 'municipal_tax');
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
    // 資産窓口（償却資産）や電話・住所がUI情報へ混入しない
    const flat = JSON.stringify([merged, info]);
    assert.doesNotMatch(flat, /資産課税|償却資産|8619|1186|8146|処理済み/);
    assert.ok(!flat.includes(EXPECT[city].phone) && !flat.includes(EXPECT[city].addr), '電話/住所はUI情報へ運ばない（既存契約）');
    n++;
  }
  assert.equal(n, 21);
});

await test('対象外・未登録・複数候補は旧結果維持（66/67/71・他地域・東京・登録なし・別区分）', async () => {
  const db = await fresh(); await applyOk(db);
  let data = await loadResolveData(db);
  // 償却資産66は municipal_asset_tax の窓口が無く not_supported、67は municipal_tax で resolved になり得ても対象外
  for (const code of ALL21) {
    const r66 = resolveFor(66, 'municipal_asset_tax', await location(db, code), data);
    assert.equal(r66.status, 'not_supported');
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 66, status: 'resolved' }), false);
    for (const pid of [66, 67, 71]) assert.equal(isPhase5_2Target(code, pid), false, `${code}/${pid}`);
    assert.equal(isPhase5_2Target(code, 65), true);
  }
  // 登録なし（東京・福岡・札幌は別既存、渋谷区は municipal_tax 窓口なし）
  const shibuya = resolveFor(65, 'municipal_tax', await location(db, '131130'), data);
  assert.equal(shibuya.status, 'not_supported');
  assert.equal(shouldUseCutoverResult({ municipalityCode: '131130', procedureId: 65, status: shibuya.status }), false);
  // 市区町村未確定は insufficient_profile
  assert.equal(resolveFor(65, 'municipal_tax', { municipalityId: null, prefectureId: 1 }, data).status, 'insufficient_profile');
  // 仙台の「other」区分の窓口があっても municipal_tax 解決に混ざらない（青葉区は仙台の法人窓口へ）
  const aoba = resolveFor(65, 'municipal_tax', await location(db, '041017'), data);
  assert.equal(data.officesById.get(aoba.match.primary.officeId).name, EXPECT['仙台市'].name);
  // 複数候補（非主管轄の代替窓口を追加）→ multiple_candidates → 旧結果維持
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary,priority)
    SELECT o.id,'municipal_tax','municipality',m.id,false,1 FROM submission_offices o, municipalities m WHERE o.name='SENTINEL福岡市法人市民税窓口' AND m.code='121011'`);
  data = await loadResolveData(db);
  const multi = resolveFor(65, 'municipal_tax', await location(db, '121011'), data);
  assert.equal(multi.status, 'multiple_candidates');
  assert.equal(shouldUseCutoverResult({ municipalityCode: '121011', procedureId: 65, status: multi.status }), false);
  // 適用前（窓口なし）の21区も旧結果維持
  const pre = await fresh();
  const preData = await loadResolveData(pre);
  for (const code of ALL21) {
    const r = resolveFor(65, 'municipal_tax', await location(pre, code), preData);
    assert.equal(r.status, 'not_supported');
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status: r.status }), false);
  }
});

await test('cutover対象：既存3市のマッピングはバイト不変、新3市は21区×65のみ、他は不変', async () => {
  const strip = (t) => JSON.stringify([t.cityLabel, t.municipalityCodes, t.procedureIds]);
  // 第1弾時点の先頭6市（既存3市＋仙台・さいたま・千葉）だけを検証する。後続バッチで対象が追加されても
  // 全体件数には依存しない（追加分はstage2等の各検証で確認する）。
  const T = PHASE5_2_CUTOVER_TARGETS.slice(0, 6);
  assert.equal(T.length, 6);
  assert.equal(strip(T[0]), JSON.stringify(['札幌市', ['011011', '011029', '011037', '011045', '011053', '011061', '011070', '011088', '011096', '011100'], [65, 66]]));
  assert.equal(strip(T[1]), JSON.stringify(['福岡市', ['401315', '401323', '401331', '401340', '401358', '401366', '401374'], [65]]));
  assert.equal(strip(T[2]), JSON.stringify(['北九州市', ['401013', '401030', '401056', '401064', '401072', '401081', '401099'], [65]]));
  assert.deepEqual(T.slice(3).map((t) => [t.cityLabel, t.municipalityCodes.length, t.procedureIds]), [['仙台市', 5, [65]], ['さいたま市', 10, [65]], ['千葉市', 6, [65]]]);
  assert.deepEqual(T.slice(3).flatMap((t) => [...t.municipalityCodes]), ALL21);
  // 既存対象ペアの判定が不変
  for (const code of T[0].municipalityCodes) { assert.equal(isPhase5_2Target(code, 65), true); assert.equal(isPhase5_2Target(code, 66), true); assert.equal(isPhase5_2Target(code, 67), false); }
  for (const t of [T[1], T[2]]) for (const code of t.municipalityCodes) { assert.equal(isPhase5_2Target(code, 65), true); assert.equal(isPhase5_2Target(code, 66), false); }
  // 新コード以外（他政令市・東京・未知・null）は対象外のまま
  for (const code of ['141003', '271004', '131130', '221309', '999999', '041009', '111007', '121002']) for (const pid of [65, 66, 67, 71]) assert.equal(isPhase5_2Target(code, pid), false, `${code}/${pid}`);
  assert.equal(isPhase5_2Target(null, 65), false);
});

console.log(`ALL ${nTests} PASS`);
