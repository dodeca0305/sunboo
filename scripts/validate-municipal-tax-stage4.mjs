// 法人市民税申告（procedure 65）第4弾パッチ（scripts/sql/20261207-municipal-tax-stage4.sql）の隔離検証。
// インメモリPGliteのみ使用（ネットワーク・本番・.envなし）。stage1〜3検証と同じ方式で、リポジトリの制約を最小限で再現した
// 合成データに対して実際のパッチSQLを実行する。procedure 65は office_type='municipal_tax'・規則なし（既定フォールバック）。
// 後半は、投入された行を実際の純粋モジュール（resolve/stateModel/cutover/roadmapSubmissionInfo）へ通して確認する。
// 3市は同名の区（北区・中区/中央区・西区・南区・港区・東区）を持つため、市ごとの区コード一覧で独立に識別できることを確認する。
// 大阪の郵送先は主管窓口（船場）で分室（540-0008）ではない／京都は地下1階／名古屋は栄で、償却資産担当の金山ではない。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { matchSubmissionOfficeCandidate } from '../src/lib/submissionDirectory/resolve.ts';
import { decideStatus, decideVerification } from '../src/lib/submissionDirectory/stateModel.ts';
import { PHASE5_2_CUTOVER_TARGETS, isPhase5_2Target, shouldUseCutoverResult, mergeOfficeOverlay } from '../src/lib/submissionDirectoryCutover/decision.ts';
import { buildRoadmapSubmissionInfo } from '../src/lib/roadmapSubmissionInfo.ts';

const PATCH = readFileSync(new URL('./sql/20261207-municipal-tax-stage4.sql', import.meta.url), 'utf8');

// 公開マスターの独立確認値（Codex 2026-12-07）。
const WARDS = [
  ['名古屋市', '23', [['231011', '千種区'], ['231029', '東区'], ['231037', '北区'], ['231045', '西区'], ['231053', '中村区'], ['231061', '中区'], ['231070', '昭和区'], ['231088', '瑞穂区'], ['231096', '熱田区'], ['231100', '中川区'], ['231118', '港区'], ['231126', '南区'], ['231134', '守山区'], ['231142', '緑区'], ['231151', '名東区'], ['231169', '天白区']]],
  ['京都市', '26', [['261017', '北区'], ['261025', '上京区'], ['261033', '左京区'], ['261041', '中京区'], ['261050', '東山区'], ['261068', '下京区'], ['261076', '南区'], ['261084', '右京区'], ['261092', '伏見区'], ['261106', '山科区'], ['261114', '西京区']]],
  ['大阪市', '27', [['271021', '都島区'], ['271039', '福島区'], ['271047', '此花区'], ['271063', '西区'], ['271071', '港区'], ['271080', '大正区'], ['271098', '天王寺区'], ['271110', '浪速区'], ['271136', '西淀川区'], ['271144', '東淀川区'], ['271152', '東成区'], ['271161', '生野区'], ['271179', '旭区'], ['271187', '城東区'], ['271195', '阿倍野区'], ['271209', '住吉区'], ['271217', '東住吉区'], ['271225', '西成区'], ['271233', '淀川区'], ['271241', '鶴見区'], ['271250', '住之江区'], ['271268', '平野区'], ['271276', '北区'], ['271284', '中央区']]],
];
const ALL51 = WARDS.flatMap(([, , w]) => w.map(([c]) => c));
const CITY_OF = Object.fromEntries(WARDS.flatMap(([city, , w]) => w.map(([c]) => [c, city])));
const CHECKED_FULL = ['office_name', 'postal_code', 'address', 'phone', 'official_url', 'mail_address'];
const EXPECT = {
  名古屋市: { name: '名古屋市 栄市税事務所 法人課税課 法人市民税担当（NHK名古屋放送センタービル8階）', postal: '461-8626', addr: '愛知県名古屋市東区東桜一丁目13番3号（NHK名古屋放送センタービル8階）', phone: '052-959-3305',
    url: 'https://www.city.nagoya.jp/jigyou/zei/1037360/1011928/1011930.html', second: 'https://www.city.nagoya.jp/kurashi/zeikin/1035069/1012012/1012038/1012039.html',
    extra: ['https://faq.city.nagoya.jp/faq/detail.aspx?id=1804'],
    mail: '〒461-8626 愛知県名古屋市東区東桜一丁目13番3号 NHK名古屋放送センタービル8階 栄市税事務所法人課税課 法人市民税担当' },
  京都市: { name: '京都市 行財政局 市税事務所 法人諸税室 法人市民税担当（市役所分庁舎地下1階）', postal: '604-8571', addr: '京都府京都市中京区寺町通御池上る上本能寺前町488番地（京都市役所分庁舎地下1階）', phone: '075-222-3699',
    url: 'https://www.city.kyoto.lg.jp/gyozai/page/0000172958.html', second: 'https://www.city.kyoto.lg.jp/gyozai/page/0000268893.html',
    extra: ['https://www.city.kyoto.lg.jp/gyozai/page/0000194075.html'],
    mail: '〒604-8571 京都府京都市中京区寺町通御池上る上本能寺前町488番地 京都市役所分庁舎地下1階 京都市市税事務所法人諸税室 法人市民税担当' },
  大阪市: { name: '大阪市 船場法人市税事務所 法人市民税・事業所税グループ（船場センタービル3号館2階北側）', postal: '541-8551', addr: '大阪府大阪市中央区船場中央1丁目4番3号203（船場センタービル3号館2階北側）', phone: '06-4705-2933',
    url: 'https://www.city.osaka.lg.jp/zaisei/page/0000006614.html', second: 'https://www.city.osaka.lg.jp/zaisei/page/0000259050.html', extra: undefined,
    mail: '〒541-8551 大阪府大阪市中央区船場中央1丁目4番3号203 船場法人市税事務所 法人市民税・事業所税グループ' },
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

// 対象外のまま（旧結果維持）であるべき近接コード（市役所コード・他市・堺市の区など）。
const OUTSIDE = [['231002', '名古屋市'], ['261009', '京都市'], ['271004', '大阪市'], ['271403', '堺市堺区'], ['232017', '豊橋市'], ['262013', '福知山市'], ['272027', '豊中市']];

async function fresh() {
  const db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(`INSERT INTO organization_types VALUES ('municipal_asset_tax'),('tax_office'),('municipal_tax'),('other');
    INSERT INTO procedures (id,code,name,office_type) VALUES
      (65,'MUNICIPAL_RESIDENT_TAX_RETURN','法人市民税申告','municipal_tax'),
      (66,'DEPRECIABLE_ASSET_TAX_RETURN','償却資産申告','municipal_asset_tax'),
      (67,'SALARY_PAYMENT_REPORT','給与支払報告書','municipal_tax'),(71,'OTHER71','その他','other');
    INSERT INTO procedure_submission_rules (procedure_id, office_category) VALUES (66,'municipal_asset_tax');
    INSERT INTO prefectures (code,name) VALUES ('01','北海道'),('04','宮城県'),('13','東京都'),('15','新潟県'),('22','静岡県'),('23','愛知県'),('26','京都府'),('27','大阪府'),('40','福岡県');
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'401331','福岡市中央区' FROM prefectures WHERE code='40';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'011011','札幌市中央区' FROM prefectures WHERE code='01';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'041017','仙台市青葉区' FROM prefectures WHERE code='04';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'131130','渋谷区' FROM prefectures WHERE code='13';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'151017','新潟市北区' FROM prefectures WHERE code='15';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'221015','静岡市葵区' FROM prefectures WHERE code='22';
    INSERT INTO municipalities (prefecture_id, code, name) SELECT id,'221384','浜松市中央区' FROM prefectures WHERE code='22';`);
  for (const [city, pref, wards] of WARDS)
    for (const [code, ward] of wards)
      await db.query(`INSERT INTO municipalities (prefecture_id, code, name) SELECT id,$1,$2 FROM prefectures WHERE code=$3`, [code, city + ward, pref]);
  for (const [code, name] of OUTSIDE)
    await db.query(`INSERT INTO municipalities (prefecture_id, code, name) SELECT id,$1,$2 FROM prefectures WHERE code=$3`, [code, name, code.slice(0, 2)]);
  // 無関係な窓口・情報源・管轄（変化しないことの目印）。既存の法人市民税（福岡・札幌・仙台・新潟・静岡・浜松）・他区分(other)・税務署を含む。
  await db.exec(`INSERT INTO submission_offices (office_category,organization_name,name,phone,official_url,official_url_status) VALUES
      ('tax_office',NULL,'SENTINEL税務署','000',NULL,'ok'),
      ('municipal_tax','福岡市','SENTINEL福岡市法人市民税窓口','092-000','https://fukuoka.invalid/x','ok'),
      ('municipal_tax','札幌市','SENTINEL札幌市法人市民税窓口','011-000','https://sapporo.invalid/x','ok'),
      ('municipal_tax','仙台市','SENTINEL仙台市法人市民税窓口','022-000','https://sendai.invalid/x','ok'),
      ('municipal_tax','新潟市','SENTINEL新潟市法人市民税窓口','025-000','https://niigata.invalid/x','ok'),
      ('municipal_tax','静岡市','SENTINEL静岡市法人市民税窓口','054-000','https://shizuoka.invalid/x','ok'),
      ('municipal_tax','浜松市','SENTINEL浜松市法人市民税窓口','053-000','https://hamamatsu.invalid/x','ok'),
      ('other','大阪市','SENTINEL大阪市その他窓口','06-000',NULL,'ok');
    INSERT INTO office_sources (office_id,source_type,publisher_name,retrieved_at,verification_method) SELECT id,'nta','SENTINEL','2026-07-03','official_page_check' FROM submission_offices;
    INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id)
      SELECT o.id,o.office_category,'municipality',m.id FROM submission_offices o JOIN municipalities m ON
        (o.name='SENTINEL税務署' AND m.code='401331') OR (o.name='SENTINEL福岡市法人市民税窓口' AND m.code='401331')
        OR (o.name='SENTINEL札幌市法人市民税窓口' AND m.code='011011') OR (o.name='SENTINEL仙台市法人市民税窓口' AND m.code='041017')
        OR (o.name='SENTINEL新潟市法人市民税窓口' AND m.code='151017') OR (o.name='SENTINEL静岡市法人市民税窓口' AND m.code='221015')
        OR (o.name='SENTINEL浜松市法人市民税窓口' AND m.code='221384') OR (o.name='SENTINEL大阪市その他窓口' AND m.code='271021');`);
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
const WARD_JUR = (code) => `municipality_scope_id=(SELECT id FROM municipalities WHERE code='${code}') AND office_category='municipal_tax' AND office_id IN (SELECT id FROM submission_offices WHERE name NOT LIKE 'SENTINEL%')`;
const SENT_JUR_COUNT = 6; // 既存の法人市民税sentinel管轄（福岡/札幌/仙台/新潟/静岡/浜松）
const SENT_OFFICES = 8;

let nTests = 0;
const test = async (name, fn) => { await fn(); nTests++; console.log('PASS', name); };

// ── SQL ────────────────────────────────────────────────────────────────

await test('51区の独立確認値：名古屋16・京都11・大阪24、区コードの重複なし、同名の区は市ごとに別コード', async () => {
  assert.deepEqual(WARDS.map(([, , w]) => w.length), [16, 11, 24]);
  assert.equal(ALL51.length, 51); assert.equal(new Set(ALL51).size, 51);
  for (const [, pref, wards] of WARDS) for (const [code] of wards) assert.match(code, new RegExp('^' + pref + '\\d{4}$'));
  const kita = WARDS.flatMap(([c, , w]) => w.filter(([, n]) => n === '北区').map(([code]) => [c, code]));
  assert.deepEqual(kita, [['名古屋市', '231037'], ['京都市', '261017'], ['大阪市', '271276']]);
});

await test('新規状態：未適用の合成DBには3市の窓口・51区の管轄・県/全国の代替管轄が存在しない', async () => {
  const db = await fresh();
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE ${NEW_OFFICES}`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions j JOIN municipalities m ON m.id=j.municipality_scope_id WHERE m.code IN (${ALL51.map((c) => `'${c}'`).join(',')}) AND j.office_category='municipal_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions j LEFT JOIN prefectures p ON p.id=j.prefecture_scope_id WHERE j.office_category='municipal_tax' AND (j.scope_type='national' OR p.code IN ('23','26','27'))`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM procedure_submission_rules WHERE procedure_id=65`), 0);
});

await test('成功：窓口3・情報源3・管轄51が正確（名古屋16/京都11/大阪24）、無関係な既存行は不変', async () => {
  const db = await fresh();
  const before = await dump(db);
  await applyOk(db);
  const o = (await db.query(`SELECT * FROM submission_offices WHERE ${NEW_OFFICES} ORDER BY id`)).rows;
  assert.equal(o.length, 3);
  assert.deepEqual(o.map((r) => r.organization_name).sort(), ['名古屋市', '京都市', '大阪市'].sort());
  for (const r of o) {
    const e = EXPECT[r.organization_name];
    assert.equal(r.name, e.name); assert.equal(r.postal_code, e.postal); assert.equal(r.address, e.addr);
    assert.equal(r.phone, e.phone); assert.equal(r.official_url, e.url);
    for (const k of ['fax', 'email', 'website_url', 'e_filing_url', 'download_page_url', 'map_url', 'business_hours', 'fallback_url']) assert.equal(r[k], null, `${r.organization_name}.${k}`);
    assert.equal(r.official_url_status, 'ok'); assert.equal(r.official_url_checked_at, null);
    assert.equal(r.verification_due_at, null); assert.equal(r.update_frequency, 'unknown');
    assert.equal(iso(r.last_verified_at), '2026-12-07'); assert.equal(r.data_version, 1); assert.equal(r.is_active, true);
    assert.match(r.notes, /^\[municipal-tax-stage4 2026-12-07\]/);
    assert.match(r.notes, /法人市民税申告の提出先（会社所在地に対する案内）/);
    assert.match(r.notes, /多拠点法人の申告義務は判定しません/);
    assert.doesNotMatch(r.notes, /税率|免税点|期限|令和9年度/);
    // 郵送先の〒付き住所は公式確認した1件だけ（他の郵便番号を郵送先として混ぜない）
    assert.deepEqual(r.notes.match(/〒\d{3}-\d{4}/g), ['〒' + e.postal], r.organization_name);
    assert.ok(r.notes.includes(e.mail.replace(/^〒\S+ /, '')), r.organization_name + ' notes に公式の郵送先宛名');
  }
  const s = (await db.query(`SELECT s.*, o.organization_name FROM office_sources s JOIN submission_offices o ON o.id=s.office_id WHERE o.${NEW_OFFICES}`)).rows;
  assert.equal(s.length, 3);
  for (const r of s) {
    const e = EXPECT[r.organization_name];
    assert.equal(r.source_type, 'municipal_government'); assert.equal(r.verification_method, 'official_page_check');
    assert.equal(r.publisher_name, r.organization_name);
    assert.equal(r.verified_by, null); assert.equal(r.status, 'active'); assert.equal(r.is_current, true);
    assert.equal(r.source_url, e.url); assert.equal(iso(r.retrieved_at), '2026-12-07');
    assert.equal(r.snapshot.patch, 'municipal-tax-stage4-20261207'); assert.equal(r.snapshot.procedure_id, 65);
    assert.equal(r.snapshot.checked_on, '2026-12-07');
    assert.equal(r.snapshot.primary_url, e.url); assert.equal(r.snapshot.secondary_url, e.second);
    assert.deepEqual(r.snapshot.extra_urls, e.extra);
    assert.equal(r.snapshot.visit_address, e.addr); assert.equal(r.snapshot.mail_address, e.mail);
    assert.equal(r.snapshot.all_forms_checked, false);
    assert.deepEqual(r.snapshot.checked_fields, CHECKED_FULL);
    // 未登録のFAX/メール/受付時間/電子申請/ダウンロードは確認済み項目に含めない
    for (const k of ['fax', 'email', 'business_hours', 'e_filing_url', 'download_page_url']) assert.ok(!r.snapshot.checked_fields.includes(k), k);
    assert.doesNotMatch(JSON.stringify(r.snapshot), /税率|免税点|期限|令和9年度/);
  }
  // 名古屋：栄市税事務所。償却資産担当の金山とは別。FAX3405/事業所税3306を電話にしない
  const nagoya = o.find((r) => r.organization_name === '名古屋市');
  assert.match(nagoya.name, /栄市税事務所/); assert.doesNotMatch(nagoya.name + nagoya.address + nagoya.postal_code, /金山/);
  assert.match(nagoya.notes, /市内の主たる事務所の所在区にかかわらず、栄市税事務所法人課税課法人市民税担当/);
  assert.match(nagoya.notes, /償却資産担当の金山市税事務所への集約とは別/);
  assert.match(nagoya.notes, /FAX（3405）や事業所税（3306）の番号と混同しない/);
  assert.equal(nagoya.phone, '052-959-3305'); assert.doesNotMatch(nagoya.phone, /3405|3306/);
  assert.doesNotMatch(s.find((r) => r.organization_name === '名古屋市').snapshot.mail_address, /金山/);
  assert.match(s.find((r) => r.organization_name === '名古屋市').snapshot.asset_tax_distinct, /金山市税事務所/);
  // 京都：分庁舎地下1階。1階の納税相談窓口と混同しない。電話3699（償却3170/特別徴収3658ではない）
  const kyoto = o.find((r) => r.organization_name === '京都市');
  assert.match(kyoto.name, /地下1階/); assert.match(kyoto.address, /地下1階/);
  assert.doesNotMatch(kyoto.name + kyoto.address, /(?<!地下)1階/, '京都は地下1階のみ（地上1階/納税窓口にしない）');
  assert.doesNotMatch(kyoto.name + kyoto.address + s.find((r) => r.organization_name === '京都市').snapshot.mail_address, /納税/);
  assert.match(kyoto.notes, /分庁舎の地下1階で、市役所本庁舎や分庁舎1階の納税相談窓口とは別/);
  assert.match(kyoto.notes, /持参又は郵送が明記/);
  assert.equal(kyoto.phone, '075-222-3699'); assert.doesNotMatch(kyoto.phone, /3170|3658/);
  assert.match(kyoto.notes, /償却資産（3170）や特別徴収（3658）の番号と混同しない/);
  // 大阪：主管窓口（船場）が郵送先。分室（540-0008 大手前）は持参のみで郵送先にしない
  const osaka = o.find((r) => r.organization_name === '大阪市');
  const osnap = s.find((r) => r.organization_name === '大阪市').snapshot;
  assert.equal(osaka.postal_code, '541-8551');
  assert.doesNotMatch(osaka.name + osaka.address + osaka.postal_code + osnap.mail_address + osnap.visit_address, /540-0008|大手前|府新別館|地下1階/);
  assert.match(osaka.notes, /分室は法人市民税申告書・届出書の持参の受付のみ可能で、郵送と相談は主管窓口（船場法人市税事務所）へ/);
  assert.match(osaka.notes, /分室の所在地（大手前3-1-43 府新別館北館地下1階、540-0008）を郵送先にしません/);
  assert.match(osaka.notes, /法人市民税を全市域で集約/);
  assert.match(osnap.branch_room_visit_only, /持参受付のみ/); assert.match(osnap.branch_room_visit_only, /郵送先にしない/);
  assert.equal(osaka.phone, '06-4705-2933'); assert.doesNotMatch(osaka.phone, /2934|2941|2948/);
  assert.match(osaka.notes, /事業所税（2934）・償却資産（2941）・管理・証明（2948）の番号とは別/);
  const j = (await db.query(`SELECT m.code, o.organization_name, j.is_primary, j.priority, j.scope_type, j.effective_to, j.effective_from, j.notes FROM submission_jurisdictions j
    JOIN submission_offices o ON o.id=j.office_id JOIN municipalities m ON m.id=j.municipality_scope_id
    WHERE j.office_category='municipal_tax' AND o.name NOT LIKE 'SENTINEL%' ORDER BY m.code`)).rows;
  assert.equal(j.length, 51);
  for (const code of ALL51) {
    const r = j.find((x) => x.code === code);
    assert.ok(r, code); assert.equal(r.organization_name, CITY_OF[code], code); assert.equal(r.is_primary, true);
    assert.equal(r.priority, 0); assert.equal(r.scope_type, 'municipality'); assert.equal(r.effective_to, null);
    assert.equal(iso(r.effective_from), '2026-12-07');
    assert.match(r.notes, /検索単位/); assert.match(r.notes, /区ごとに別の申告書を作る意味ではない/);
  }
  for (const [city, n] of [['名古屋市', 16], ['京都市', 11], ['大阪市', 24]]) assert.equal(j.filter((x) => x.organization_name === city).length, n, city);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE scope_type<>'municipality' AND office_category='municipal_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE office_category='municipal_asset_tax'`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM procedure_submission_rules WHERE procedure_id=65`), 0);
  const after = await dump(db);
  for (const line of before.split('\n').filter((l) => l && l !== '--')) assert.ok(after.includes(line), '既存行が不変: ' + line.slice(0, 50));
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices`), SENT_OFFICES + 3);
  assert.equal(await count(db, `SELECT count(*)::int n FROM office_sources`), SENT_OFFICES + 3);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions`), SENT_OFFICES + 51);
  console.log('  counts: offices +3 / sources +3 / jurisdictions +51');
});

await test('出典の整合：official_url=source_url=primary_url、全URLは別々のhttps、住所/郵送先/電話が窓口行と一致', async () => {
  const db = await fresh(); await applyOk(db);
  const rows = (await db.query(`SELECT o.*, s.snapshot, s.source_url, s.notes AS s_notes FROM submission_offices o JOIN office_sources s ON s.office_id=o.id WHERE o.${NEW_OFFICES}`)).rows;
  assert.equal(rows.length, 3);
  for (const r of rows) {
    const snap = r.snapshot;
    assert.equal(r.official_url, r.source_url); assert.equal(r.source_url, snap.primary_url);
    const urls = [snap.primary_url, snap.secondary_url, ...(snap.extra_urls ?? [])];
    assert.equal(new Set(urls).size, urls.length, '出典URLは重複しない');
    for (const u of urls) assert.match(u, /^https:\/\/[^\s]+$/);
    assert.equal(snap.visit_address, r.address);
    assert.ok(snap.mail_address.startsWith('〒' + r.postal_code + ' '), '郵送先の郵便番号は窓口の郵便番号');
    assert.ok(r.notes.includes(snap.mail_address.replace(/^〒\S+ /, '')), '窓口notesの宛名はsnapshotの郵送先宛名を含む');
    assert.match(r.notes, new RegExp(r.phone.replace(/-/g, '-')));
    assert.equal(snap.all_forms_checked, false);
    assert.match(r.s_notes, /全様式の確認済みを意味しない/);
    assert.ok(snap.checked_fields.every((f) => ['office_name', 'postal_code', 'address', 'phone', 'official_url', 'mail_address'].includes(f)));
  }
});

await test('同一パッチの再適用は完全no-op（全表が同一）', async () => {
  const db = await fresh(); await applyOk(db);
  const a = await dump(db); await applyOk(db); assert.equal(await dump(db), a);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE data_version=1 AND last_verified_at='2026-12-07'`), 3);
});

await test('区が欠けている／都道府県不正／区名不一致／別市・別府県の区は失敗しロールバック（同名の区の取り違え含む）', async () => {
  for (const sql of [
    `DELETE FROM municipalities WHERE code='271284'`,
    `DELETE FROM municipalities WHERE code='231169'`,
    `DELETE FROM municipalities WHERE code='261114'`,
    `UPDATE prefectures SET code='99' WHERE code='23'`,
    `UPDATE prefectures SET code='99' WHERE code='26'`,
    `UPDATE prefectures SET code='99' WHERE code='27'`,
    `UPDATE municipalities SET name='名古屋市千種区X' WHERE code='231011'`,
    `UPDATE municipalities SET name='京都市伏見区X' WHERE code='261092'`,
    `UPDATE municipalities SET name='大阪市中央区X' WHERE code='271284'`,
    `UPDATE municipalities SET name='大阪市北区' WHERE code='231037'`, // 名古屋の北区が大阪市の名称
    `UPDATE municipalities SET name='名古屋市北区' WHERE code='271276'`, // 大阪の北区が名古屋市の名称
    `UPDATE municipalities SET name='京都市北区' WHERE code='231037'`,
    `UPDATE municipalities SET name='京都市南区' WHERE code='231126'`,
    `UPDATE municipalities SET name='名古屋市西区' WHERE code='271063'`,
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='27') WHERE code='231037'`, // 名古屋の区が大阪府
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='23') WHERE code='261017'`, // 京都の区が愛知県
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='26') WHERE code='271276'`, // 大阪の区が京都府
    `UPDATE municipalities SET prefecture_id=(SELECT id FROM prefectures WHERE code='13') WHERE code='271021'`,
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
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax' AND notes LIKE '%検索単位%'`), 51);
});

await test('愛知県・京都府・大阪府全体／全国範囲の法人市民税管轄があれば失敗（代替管轄で解決が曖昧になる）', async () => {
  for (const pref of ['23', '26', '27']) {
    const db = await fresh();
    await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL福岡市法人市民税窓口' AND p.code='${pref}'`);
    await applyFails(db, /愛知県・京都府・大阪府全体または全国範囲/);
  }
  { const db = await fresh();
    await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,is_primary) SELECT o.id,'municipal_tax','national',false FROM submission_offices o WHERE o.name='SENTINEL福岡市法人市民税窓口'`);
    await applyFails(db, /愛知県・京都府・大阪府全体または全国範囲/); }
  // 別県の県単位の管轄、または他区分(other)の県単位は対象外（許容）
  const db = await fresh();
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL福岡市法人市民税窓口' AND p.code='40'`);
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'other','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE o.name='SENTINEL大阪市その他窓口' AND p.code='27'`);
  await applyOk(db);
});

await test('同じ市・区分・名称の既存窓口／51区の既存主管轄があれば失敗（上書きしない）', async () => {
  for (const sql of [
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','名古屋市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','京都市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,organization_name,name) VALUES ('municipal_tax','大阪市','別名の窓口')`,
    `INSERT INTO submission_offices (office_category,name) VALUES ('municipal_tax','大阪市 船場法人市税事務所 法人市民税・事業所税グループ（船場センタービル3号館2階北側）')`,
    ...['231011', '261114', '271284', '271276'].map((code) => `INSERT INTO submission_offices (office_category,name) VALUES ('municipal_tax','他の窓口${code}');
     INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id)
       SELECT o.id,'municipal_tax','municipality',m.id FROM submission_offices o, municipalities m WHERE o.name='他の窓口${code}' AND m.code='${code}'`),
  ]) { const db = await fresh(); await db.exec(sql); await applyFails(db, /既に存在/); }
});

await test('部分適用・内容改変・余分な紐づけは再適用で失敗（窓口/管轄/情報源/改ざん/余分/大阪の分室郵送先への改変）', async () => {
  for (const sql of [
    `DELETE FROM submission_jurisdictions WHERE ${WARD_JUR('271284')}`,
    `DELETE FROM submission_jurisdictions WHERE ${WARD_JUR('231011')}`,
    `DELETE FROM submission_jurisdictions WHERE ${WARD_JUR('261114')}`,
    `DELETE FROM office_sources WHERE office_id=${OFFICE_ID('京都市')}`,
    `DELETE FROM submission_offices WHERE ${NEW_OFFICE_WHERE('大阪市')}`,
    `UPDATE submission_offices SET phone='000' WHERE ${NEW_OFFICE_WHERE('名古屋市')}`,
    `UPDATE submission_offices SET phone='052-959-3405' WHERE ${NEW_OFFICE_WHERE('名古屋市')}`, // FAX番号への差し替え
    `UPDATE submission_offices SET phone='075-222-3170' WHERE ${NEW_OFFICE_WHERE('京都市')}`,
    `UPDATE submission_offices SET phone='06-4705-2934' WHERE ${NEW_OFFICE_WHERE('大阪市')}`,
    `UPDATE submission_offices SET postal_code='540-0008' WHERE ${NEW_OFFICE_WHERE('大阪市')}`, // 分室の郵便番号
    `UPDATE submission_offices SET address='大阪府大阪市中央区大手前3-1-43 府新別館北館地下1階' WHERE ${NEW_OFFICE_WHERE('大阪市')}`,
    `UPDATE submission_offices SET address=replace(address,'地下1階','1階') WHERE ${NEW_OFFICE_WHERE('京都市')}`,
    `UPDATE submission_offices SET name=replace(name,'栄市税事務所','金山市税事務所') WHERE ${NEW_OFFICE_WHERE('名古屋市')}`,
    `UPDATE submission_offices SET data_version=2 WHERE ${NEW_OFFICE_WHERE('京都市')}`,
    `UPDATE submission_offices SET business_hours='9-17' WHERE ${NEW_OFFICE_WHERE('名古屋市')}`,
    `UPDATE submission_offices SET fax='052-959-3405' WHERE ${NEW_OFFICE_WHERE('名古屋市')}`,
    `UPDATE submission_offices SET e_filing_url='https://example.invalid/' WHERE ${NEW_OFFICE_WHERE('大阪市')}`,
    `UPDATE submission_offices SET email='x@example.invalid' WHERE ${NEW_OFFICE_WHERE('京都市')}`,
    `UPDATE submission_offices SET notes=notes || ' 郵送先は〒540-0008 大手前' WHERE ${NEW_OFFICE_WHERE('大阪市')}`,
    `UPDATE office_sources SET snapshot=jsonb_set(snapshot,'{mail_address}','"〒540-0008 大阪府大阪市中央区大手前3-1-43 府新別館北館地下1階"') WHERE office_id=${OFFICE_ID('大阪市')}`,
    `UPDATE office_sources SET snapshot=jsonb_set(snapshot,'{all_forms_checked}','true') WHERE office_id=${OFFICE_ID('名古屋市')}`,
    `UPDATE office_sources SET snapshot='{}'::jsonb WHERE office_id=${OFFICE_ID('名古屋市')}`,
    `UPDATE office_sources SET source_url='https://example.invalid/' WHERE office_id=${OFFICE_ID('京都市')}`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'tax_office','municipality',m.id,false FROM submission_offices o, municipalities m WHERE ${OW('名古屋市')} AND m.code='401331'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'municipal_tax','municipality',m.id,false FROM submission_offices o, municipalities m WHERE ${OW('京都市')} AND m.code='262013'`,
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary) SELECT o.id,'municipal_tax','municipality',m.id,false FROM submission_offices o, municipalities m WHERE ${OW('大阪市')} AND m.code='271403'`, // 堺市の区
    `INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,prefecture_scope_id,is_primary) SELECT o.id,'municipal_tax','prefecture',p.id,false FROM submission_offices o, prefectures p WHERE ${OW('名古屋市')} AND p.code='40'`,
    // 区の付け替え（名古屋の区が大阪の窓口へ、大阪の北区が名古屋の窓口へ、京都の北区が大阪の窓口へ）
    `UPDATE submission_jurisdictions SET office_id=${OFFICE_ID('大阪市')} WHERE ${WARD_JUR('231037')}`,
    `UPDATE submission_jurisdictions SET office_id=${OFFICE_ID('名古屋市')} WHERE ${WARD_JUR('271276')}`,
    `UPDATE submission_jurisdictions SET office_id=${OFFICE_ID('大阪市')} WHERE ${WARD_JUR('261017')}`,
    `UPDATE submission_jurisdictions SET effective_from=DATE '2026-12-08' WHERE ${WARD_JUR('231011')}`,
    `UPDATE submission_jurisdictions SET priority=1 WHERE ${WARD_JUR('261050')}`,
    `UPDATE submission_jurisdictions SET notes='x' WHERE ${WARD_JUR('271284')}`,
  ]) { const db = await fresh(); await applyOk(db); await db.exec(sql); await applyFails(db, /完全な適用済み状態ではありません|既に存在/); }
});

await test('書込途中のCHECK拒否（京都の窓口と先の管轄の追加後）でも全体がロールバックし、既存行が残る', async () => {
  const db = await fresh();
  await db.exec(`ALTER TABLE submission_offices ADD CONSTRAINT t_mid CHECK (organization_name IS DISTINCT FROM '京都市' OR office_category <> 'municipal_tax')`);
  await applyFails(db, /t_mid/);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE ${NEW_OFFICES}`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM office_sources WHERE publisher_name IN ('名古屋市','京都市','大阪市')`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax'`), SENT_JUR_COUNT);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE name LIKE 'SENTINEL%'`), SENT_OFFICES);
  await db.exec(`ALTER TABLE submission_offices DROP CONSTRAINT t_mid`);
  await applyOk(db);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions WHERE office_category='municipal_tax' AND notes LIKE '%検索単位%'`), 51);
});

await test('書込途中の管轄制約違反（最後の大阪の途中）でも窓口・情報源を含め全体がロールバック', async () => {
  const db = await fresh();
  await db.exec(`CREATE FUNCTION t_block() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN
      IF NEW.municipality_scope_id = (SELECT id FROM municipalities WHERE code='271284') THEN RAISE EXCEPTION 't_block 271284'; END IF; RETURN NEW; END $f$;
    CREATE TRIGGER t_block_trg BEFORE INSERT ON submission_jurisdictions FOR EACH ROW EXECUTE FUNCTION t_block();`);
  await applyFails(db, /t_block 271284/);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_offices WHERE ${NEW_OFFICES}`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM office_sources WHERE publisher_name IN ('名古屋市','京都市','大阪市')`), 0);
  assert.equal(await count(db, `SELECT count(*)::int n FROM submission_jurisdictions`), SENT_OFFICES);
  await db.exec(`DROP TRIGGER t_block_trg ON submission_jurisdictions`);
  await applyOk(db);
});

await test('パッチはINSERT専用（UPDATE/DELETE/永続DDL/GRANT/ON CONFLICT/規則追加なし、本番自動実行なし）、先頭3桁で市を推測しない', async () => {
  const body = PATCH.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(body, /\b(GRANT|REVOKE|ALTER|TRUNCATE|DROP (TABLE|POLICY|FUNCTION|INDEX)|CREATE (POLICY|FUNCTION|INDEX))\b/i);
  assert.equal((body.match(/CREATE TABLE/gi) ?? []).length, 0, '永続テーブルなし');
  assert.equal((body.match(/CREATE TEMP TABLE[^;]*ON COMMIT DROP;/gi) ?? []).length, 2);
  assert.doesNotMatch(body, /ON CONFLICT/i);
  assert.doesNotMatch(body, /\bUPDATE\b|\bDELETE\b/i);
  assert.doesNotMatch(body, /INSERT INTO procedure_submission_rules|INSERT INTO procedures|INSERT INTO municipalities/i);
  assert.deepEqual([...body.matchAll(/INSERT INTO (\w+)/gi)].map((m) => m[1]).filter((t) => !t.startsWith('_m4_')).sort(), ['office_sources', 'submission_jurisdictions', 'submission_offices']);
  assert.match(body, /^\s*BEGIN;/m); assert.match(body, /COMMIT;\s*$/m);
  assert.match(body, /SET LOCAL search_path = pg_catalog, public/);
  assert.match(body, /SHARE ROW EXCLUSIVE MODE/);
  assert.match(body, /municipal-tax-stage4/); assert.doesNotMatch(body, /municipal-tax-stage3/);
  assert.doesNotMatch(body, /left\(\s*\w+\.?code,\s*3\)|city_prefix|LIKE '(231|261|271)%'/i, '先頭3桁の接頭辞で市を区別しない');
  // 51区コードがSQL内に重複なくちょうど51件、期待コードと完全一致
  const sqlCodes = [...body.slice(body.indexOf('INSERT INTO _m4_wards')).matchAll(/\('(\d{6})',/g)].map((m) => m[1]);
  assert.deepEqual(sqlCodes, ALL51);
  // 他手続き・他市のcityを含めない
  assert.doesNotMatch(body, /'(66|67|71)'|金山市税事務所'/);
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

await test('51区×65：規則なし・既存フォールバックで市ごとに正確な窓口と公式リンクがUIアダプタまで到達（3市・同名区の混同なし）', async () => {
  const db = await fresh(); await applyOk(db);
  const data = await loadResolveData(db);
  assert.equal(data.rules.length, 0, '規則を追加していない');
  const seenOffice = new Map();
  let n = 0;
  for (const [city, , wards] of WARDS) for (const [code, ward] of wards) {
    const loc = await location(db, code);
    const { match, status } = resolveFor(65, 'municipal_tax', loc, data);
    assert.equal(match.kind, 'found', city + ward); assert.equal(match.matchedRuleId, null); assert.equal(match.scopeTier, 'municipality');
    assert.equal(status, 'resolved', city + ward);
    const office = match.primary && data.officesById.get(match.primary.officeId);
    assert.equal(office.organizationName, city, `${city}${ward}は${city}の窓口`); assert.equal(office.officeCategory, 'municipal_tax');
    assert.equal(CITY_OF[code], city);
    // 窓口の電話・郵便番号・住所が公式確認値と完全一致
    assert.equal(office.phone, EXPECT[city].phone); assert.equal(office.postalCode, EXPECT[city].postal); assert.equal(office.address, EXPECT[city].addr);
    seenOffice.set(city, office.id);
    const verification = decideVerification(office, data.currentSourceByOfficeId.get(office.id), new Date('2026-12-07T00:00:00'));
    assert.equal(verification, 'verified', city + ward);
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status }), true);
    const view = { officeCategory: office.officeCategory, name: office.name, organizationName: office.organizationName, address: office.address, phone: office.phone,
      officialUrl: office.officialUrl, websiteUrl: office.websiteUrl, mapUrl: office.mapUrl, fallbackUrl: office.fallbackUrl };
    const merged = mergeOfficeOverlay(OLD_OFFICE, view, verification);
    assert.deepEqual(Object.keys(merged).sort(), ['fallback_url', 'map_url', 'name', 'official_url', 'official_url_status', 'website_url']);
    const info = buildRoadmapSubmissionInfo(scheduleProcedure(merged));
    assert.equal(info.officeName, EXPECT[city].name, city + ward);
    assert.equal(info.url, EXPECT[city].url); assert.equal(info.linkKind, 'official'); assert.equal(info.urlStatus, 'verified');
    assert.equal(info.label, '公式ページ');
    assert.equal(info.notice, undefined);
    // 他の2市の窓口名・URLが混ざらない
    const flat = JSON.stringify([merged, info]);
    for (const other of Object.keys(EXPECT).filter((k) => k !== city)) {
      assert.ok(!flat.includes(EXPECT[other].name) && !flat.includes(EXPECT[other].url), `${city}${ward}に${other}が混入しない`);
    }
    assert.doesNotMatch(flat, /資産課税|償却資産|処理済み|金山|納税相談|540-0008|大手前|3405|3306|3170|3658|2934|2941|2948/);
    assert.ok(!flat.includes(EXPECT[city].phone) && !flat.includes(EXPECT[city].addr), '電話/住所はUI情報へ運ばない（既存契約）');
    n++;
  }
  assert.equal(n, 51);
  assert.equal(new Set(seenOffice.values()).size, 3, '3市は互いに別の窓口');
  // 窓口行に分室・金山・納税窓口は存在しない
  const names = [...data.officesById.values()].filter((o) => !o.name.startsWith('SENTINEL')).map((o) => o.name + o.address + o.postalCode);
  assert.equal(names.filter((t) => /金山|分室|大手前|540-0008|納税相談/.test(t)).length, 0);
  // 同名の区：北区は3市それぞれの窓口へ
  for (const [code, city] of [['231037', '名古屋市'], ['261017', '京都市'], ['271276', '大阪市']]) {
    const r = resolveFor(65, 'municipal_tax', await location(db, code), data);
    assert.equal(data.officesById.get(r.match.primary.officeId).name, EXPECT[city].name, `${city}北区`);
  }
});

await test('対象外・未登録・複数候補は旧結果維持（66/67/71・市役所コード・堺市・他市・別区分・既存sentinel等）', async () => {
  const db = await fresh(); await applyOk(db);
  let data = await loadResolveData(db);
  for (const code of ALL51) {
    const r66 = resolveFor(66, 'municipal_asset_tax', await location(db, code), data);
    assert.equal(r66.status, 'not_supported');
    for (const pid of [66, 67, 71]) {
      assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: pid, status: 'resolved' }), false, `${code}/${pid}`);
      assert.equal(isPhase5_2Target(code, pid), false, `${code}/${pid}`);
    }
    assert.equal(isPhase5_2Target(code, 65), true);
    for (const status of ['not_supported', 'multiple_candidates', 'insufficient_profile', 'requires_employee_address'])
      assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status }), false, `${code}/${status}`);
  }
  // 登録なし（市役所コード・堺市の区・豊橋・福知山・豊中・渋谷区）→ 未登録として旧結果維持
  for (const code of [...OUTSIDE.map(([c]) => c), '131130']) {
    const r = resolveFor(65, 'municipal_tax', await location(db, code), data);
    assert.equal(r.status, 'not_supported', code);
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status: r.status }), false, code);
    assert.equal(isPhase5_2Target(code, 65), false, code);
  }
  // 市区町村未確定は insufficient_profile
  assert.equal(resolveFor(65, 'municipal_tax', { municipalityId: null, prefectureId: 1 }, data).status, 'insufficient_profile');
  // 大阪の都島区に「other」区分の窓口があっても municipal_tax 解決に混ざらない
  const miyakojima = resolveFor(65, 'municipal_tax', await location(db, '271021'), data);
  assert.equal(data.officesById.get(miyakojima.match.primary.officeId).name, EXPECT.大阪市.name);
  // 既存の窓口（仙台・新潟・静岡・浜松）は不変で、名古屋・京都・大阪の窓口がそれらに解決されない
  for (const [code, name] of [['041017', 'SENTINEL仙台市法人市民税窓口'], ['151017', 'SENTINEL新潟市法人市民税窓口'], ['221015', 'SENTINEL静岡市法人市民税窓口'], ['221384', 'SENTINEL浜松市法人市民税窓口']])
    assert.equal(data.officesById.get(resolveFor(65, 'municipal_tax', await location(db, code), data).match.primary.officeId).name, name);
  // 複数候補（非主管轄の代替窓口を追加）→ multiple_candidates → 旧結果維持
  await db.exec(`INSERT INTO submission_jurisdictions (office_id,office_category,scope_type,municipality_scope_id,is_primary,priority)
    SELECT o.id,'municipal_tax','municipality',m.id,false,1 FROM submission_offices o, municipalities m WHERE o.name='SENTINEL福岡市法人市民税窓口' AND m.code='271284'`);
  data = await loadResolveData(db);
  const multi = resolveFor(65, 'municipal_tax', await location(db, '271284'), data);
  assert.equal(multi.status, 'multiple_candidates');
  assert.equal(shouldUseCutoverResult({ municipalityCode: '271284', procedureId: 65, status: multi.status }), false);
  // 適用前（窓口なし）の51区も旧結果維持
  const pre = await fresh();
  const preData = await loadResolveData(pre);
  for (const code of ALL51) {
    const r = resolveFor(65, 'municipal_tax', await location(pre, code), preData);
    assert.equal(r.status, 'not_supported');
    assert.equal(shouldUseCutoverResult({ municipalityCode: code, procedureId: 65, status: r.status }), false);
  }
});

await test('cutover対象：既存12対象はバイト不変、新3市は51区×65のみ（合計15）、他は不変', async () => {
  const strip = (t) => JSON.stringify([t.cityLabel, t.municipalityCodes, t.procedureIds]);
  const T = PHASE5_2_CUTOVER_TARGETS;
  assert.equal(T.length, 15);
  const H = T.slice(0, 12);
  assert.equal(strip(H[0]), JSON.stringify(['札幌市', ['011011', '011029', '011037', '011045', '011053', '011061', '011070', '011088', '011096', '011100'], [65, 66]]));
  assert.equal(strip(H[1]), JSON.stringify(['福岡市', ['401315', '401323', '401331', '401340', '401358', '401366', '401374'], [65]]));
  assert.equal(strip(H[2]), JSON.stringify(['北九州市', ['401013', '401030', '401056', '401064', '401072', '401081', '401099'], [65]]));
  assert.equal(strip(H[3]), JSON.stringify(['仙台市', ['041017', '041025', '041033', '041041', '041050'], [65]]));
  assert.equal(strip(H[4]), JSON.stringify(['さいたま市', ['111015', '111023', '111031', '111040', '111058', '111066', '111074', '111082', '111091', '111104'], [65]]));
  assert.equal(strip(H[5]), JSON.stringify(['千葉市', ['121011', '121029', '121037', '121045', '121053', '121061'], [65]]));
  assert.equal(strip(H[6]), JSON.stringify(['横浜市', ['141011', '141020', '141038', '141046', '141054', '141062', '141071', '141089', '141097', '141101', '141119', '141127', '141135', '141143', '141151', '141160', '141178', '141186'], [65]]));
  assert.equal(strip(H[7]), JSON.stringify(['川崎市', ['141313', '141321', '141330', '141348', '141356', '141364', '141372'], [65]]));
  assert.equal(strip(H[8]), JSON.stringify(['相模原市', ['141518', '141526', '141534'], [65]]));
  assert.equal(strip(H[9]), JSON.stringify(['新潟市', ['151017', '151025', '151033', '151041', '151050', '151068', '151076', '151084'], [65]]));
  assert.equal(strip(H[10]), JSON.stringify(['静岡市', ['221015', '221023', '221031'], [65]]));
  assert.equal(strip(H[11]), JSON.stringify(['浜松市', ['221384', '221392', '221406'], [65]]));
  assert.deepEqual(T.slice(12).map((t) => [t.cityLabel, t.municipalityCodes.length, t.procedureIds]), [['名古屋市', 16, [65]], ['京都市', 11, [65]], ['大阪市', 24, [65]]]);
  assert.deepEqual(T.slice(12).flatMap((t) => [...t.municipalityCodes]), ALL51);
  // 各市のコードは自市の一覧にだけ属し、他の2市（同名の区を持つ）と重ならない
  for (const [city, , wards] of WARDS) {
    const t = T.find((x) => x.cityLabel === city);
    assert.deepEqual([...t.municipalityCodes], wards.map(([c]) => c));
  }
  const all = T.flatMap((t) => [...t.municipalityCodes]);
  assert.equal(new Set(all).size, all.length, '全対象で区コードの重複なし');
  // 既存対象ペアの判定が不変
  for (const code of T[0].municipalityCodes) { assert.equal(isPhase5_2Target(code, 65), true); assert.equal(isPhase5_2Target(code, 66), true); assert.equal(isPhase5_2Target(code, 67), false); }
  for (const t of T.slice(1)) for (const code of t.municipalityCodes) { assert.equal(isPhase5_2Target(code, 65), true); assert.equal(isPhase5_2Target(code, 66), false); }
  // 新コード以外（市役所コード・堺市・他市・東京・未知・null）は対象外のまま
  for (const code of ['231002', '231000', '231177', '261009', '261000', '261122', '271004', '271000', '271292', '271403', '232017', '262013', '272027', '131130', '999999']) for (const pid of [65, 66, 67, 71]) assert.equal(isPhase5_2Target(code, pid), false, `${code}/${pid}`);
  assert.equal(isPhase5_2Target(null, 65), false);
});

console.log(`ALL ${nTests} PASS`);
