-- ============================================================
-- 法人市民税申告（procedure 65）第3弾（新潟市・静岡市・浜松市）提出先 公開マスター追加パッチ
-- ============================================================
-- 【位置づけ】手動レビュー用のデータ専用パッチ。migrationではなく自動実行しない。本番未承認・未実行（準備のみ）。
--   ローカルの隔離PGliteでのみ試験済み（scripts/validate-municipal-tax-stage3.mjs）。第1弾・第2弾と同じ方式。
-- 【内容】INSERTのみ: submission_offices 3件 / office_sources 3件 / submission_jurisdictions 14件（office_category='municipal_tax'）。
--   既存行のUPDATE/DELETE、永続DDL、GRANT、RLS、規則(procedure_submission_rules)の追加・変更はしない。
--   読み取りは municipalities / prefectures / procedures / procedure_submission_rules のみ。
--   一時表はこのトランザクション内だけ（ON COMMIT DROP）。
-- 【規則】procedure 65（法人市民税申告）は office_type='municipal_tax'、明示ルールなしが正規のデフォルト。
-- 【3市の区分】静岡市と浜松市の区コードは先頭3桁が221で重なる。接頭辞では区別せず、市ごとの正確な区コード一覧（14件）で区別する。
--   新潟8（151017〜151084）/ 静岡3（221015〜221031）/ 浜松3（221384〜221406、2024年再編後の現行3区。旧7区は対象外）。
-- 【根拠】各市の公式ページで会社所在地に対する提出先（担当課・住所・電話・郵送先）を確認（2026-12-07）。
--   主URL=official_url、補助URL=secondary_url（スナップショットに全URLを記録）。
--   FAX・メール・受付時間・電子申請/ダウンロードURLは未確認のためNULL。全様式・全項目の確認済みを意味しない。
--   年度・税率・期限・申告義務の判定は含めない（多拠点法人の申告義務は判定しない）。
-- 【浜松市の郵送先は未確認】法人申告の専用案内で郵送先を確認できていないため、mail_addressはNULL、checked_fieldsにも含めない。
--   来庁先（元目分庁舎1階）は確認済みで、未確認の郵送先とは区別する。郵送前に担当へ確認する旨を注記する。
-- 【管轄14行】会社所在地の区コードを提出先へ照合する検索単位。「区ごとに別々の法人申告書を作る」という意味ではない。
-- 【実行方法（レビュー後・承認後のみ）】psql -v ON_ERROR_STOP=1 -f 本ファイル
--   失敗時: エラーで中断し、全体がROLLBACKされる（トランザクション内。手作業のDELETEで戻さない）。
--   再実行しても安全: 完全に適用済み（マーカー・全項目一致）ならno-op、部分適用/混在/既存衝突ならEXCEPTIONで拒否する。
-- ============================================================

BEGIN;

SET LOCAL search_path = pg_catalog, public;

LOCK TABLE submission_offices, office_sources, submission_jurisdictions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE municipalities, prefectures, procedures, procedure_submission_rules IN SHARE MODE;

CREATE TEMP TABLE _m3_offices (
  city          TEXT PRIMARY KEY,
  pref_code     TEXT NOT NULL,
  office_name   TEXT NOT NULL,
  postal_code   TEXT NOT NULL,
  address       TEXT NOT NULL,
  phone         TEXT NOT NULL,
  official_url  TEXT NOT NULL,
  office_notes  TEXT NOT NULL,
  source_notes  TEXT NOT NULL,
  juris_notes   TEXT NOT NULL,
  snapshot      JSONB NOT NULL
) ON COMMIT DROP;

INSERT INTO _m3_offices VALUES
  ('新潟市', '15', '新潟市 財務部 市民税課 法人・諸税係（古町ルフル3階）', '951-8554',
   '新潟県新潟市中央区古町通7番町1010番地（古町ルフル3階）', '025-226-2249',
   'https://www.city.niigata.lg.jp/kurashi/zei/shinkoku_todokede/hojinshiminzei.html',
   '[municipal-tax-stage3 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。公式ページ本文に持参・郵送・eLTAXの記載があります。郵送先は〒951-8554 新潟県新潟市中央区古町通7番町1010番地 古町ルフル3階 新潟市役所市民税課 法人・諸税係。中央区を除く各区役所の区民生活課でも持参での受付があります（中央区の窓口サービス課が受付するとは確認していません）。e-NIIGATAは市公式がリンクする手続き案内で、e-NIIGATAで申告を送信できるとは案内していません。電子申告はeLTAXの案内を確認してください。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage3 2026-12-07] 公式の法人市民税ページ・e-NIIGATA手続き案内・市民税課の組織案内で担当・住所・電話・郵送先・各区役所での持参受付を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage3 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage3-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.niigata.lg.jp/kurashi/zei/shinkoku_todokede/hojinshiminzei.html","secondary_url":"https://lgpos.task-asp.net/cu/151009/ea/residents/procedures/apply/2d923400-cdd8-4a75-80f2-b967e6d24536/start","third_url":"https://www.city.niigata.lg.jp/shisei/soshiki/soshikiinfo/zaimu/shiminzei.html","visit_address":"新潟県新潟市中央区古町通7番町1010番地（古町ルフル3階）","mail_address":"〒951-8554 新潟県新潟市中央区古町通7番町1010番地 古町ルフル3階 新潟市役所市民税課 法人・諸税係","ward_office_visit":"中央区を除く各区役所区民生活課（持参のみ）","eltax_note":"電子申告はeLTAXの案内。e-NIIGATAは手続き案内で、申告送信を主張しない","all_forms_checked":false}'::jsonb),
  ('静岡市', '22', '静岡市 財政局 税務部 市民税課 法人課税係（静岡庁舎新館2階）', '420-8602',
   '静岡県静岡市葵区追手町5番1号（静岡庁舎新館2階）', '054-221-1039',
   'https://www.city.shizuoka.lg.jp/shinsei/s8374/p1929.html',
   '[municipal-tax-stage3 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。郵送・持参とも静岡庁舎新館2階の市民税課法人課税係（郵送先は〒420-8602 静岡県静岡市葵区追手町5番1号 静岡庁舎新館2階 静岡市市民税課法人課税係）。清水市税事務所市民税係（清水区旭町6番8号 清水庁舎2階）は持参の受付のみで、郵送先にはしません。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage3 2026-12-07] 公式の申請案内ページと関連ページで担当・住所・電話・郵送先・清水市税事務所の持参受付のみを確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage3 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage3-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.shizuoka.lg.jp/shinsei/s8374/p1929.html","secondary_url":"https://www.city.shizuoka.lg.jp/s8374/s000513.html","visit_address":"静岡県静岡市葵区追手町5番1号（静岡庁舎新館2階）","mail_address":"〒420-8602 静岡県静岡市葵区追手町5番1号 静岡庁舎新館2階 静岡市市民税課法人課税係","shimizu_visit_only":"清水市税事務所市民税係（清水区旭町6番8号 清水庁舎2階）は持参のみ。郵送先にしない","all_forms_checked":false}'::jsonb),
  ('浜松市', '22', '浜松市 財務部 市民税課 法人・事業所税グループ（元目分庁舎1階）', '430-0948',
   '静岡県浜松市中央区元目町120番地の1（元目分庁舎1階）', '053-457-2152',
   'https://www.city.hamamatsu.shizuoka.jp/zei-soumu/zei/yellowpage.html',
   '[municipal-tax-stage3 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。課税内容・申告等の法人市民税の窓口は元目分庁舎1階（市公式の窓口一覧に明記）。郵送先は法人申告の専用案内で確認できていないため記録していません（未確認）。郵送する前に担当（電話053-457-2152）へ確認してください。特別徴収グループなど他係の宛先・電話は流用しません。2024年再編後の現行3区（中央区・浜名区・天竜区）を対象とし、旧7区は対象外です。複数の区に事業所があっても申告書は1通、eLTAXでは区ではなく浜松市を選択します（市の案内）。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage3 2026-12-07] 公式の窓口一覧・法人市民税の案内・組織案内・よくある質問・区再編の案内で担当・来庁先・電話・郵便番号・申告書1通・eLTAXの選択先を確認。郵送先は未確認（mail_addressはNULL、確認済み項目に含めない）。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage3 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。現行3区のみ。',
   '{"patch":"municipal-tax-stage3-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url"],"primary_url":"https://www.city.hamamatsu.shizuoka.jp/zei-soumu/zei/yellowpage.html","secondary_url":"https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/info.html","third_url":"https://www.city.hamamatsu.shizuoka.jp/koho2/sosiki/city-office003.html","extra_urls":["https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/qahoujin.html","https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/ku_saihen.html"],"visit_address":"静岡県浜松市中央区元目町120番地の1（元目分庁舎1階）","mail_address":null,"mail_status":"unverified","mail_note":"郵送先は法人申告の専用案内で未確認。郵送前に担当へ確認","eltax_note":"eLTAXは区ではなく浜松市を選択（区再編Q7）","all_forms_checked":false}'::jsonb);

CREATE TEMP TABLE _m3_wards (
  code  TEXT PRIMARY KEY,
  city  TEXT NOT NULL REFERENCES _m3_offices(city),
  ward  TEXT NOT NULL
) ON COMMIT DROP;

INSERT INTO _m3_wards VALUES
  ('151017','新潟市','北区'), ('151025','新潟市','東区'), ('151033','新潟市','中央区'),
  ('151041','新潟市','江南区'), ('151050','新潟市','秋葉区'), ('151068','新潟市','南区'),
  ('151076','新潟市','西区'), ('151084','新潟市','西蒲区'),
  ('221015','静岡市','葵区'), ('221023','静岡市','駿河区'), ('221031','静岡市','清水区'),
  ('221384','浜松市','中央区'), ('221392','浜松市','浜名区'), ('221406','浜松市','天竜区');

DO $m3$
DECLARE
  n_ok            INT;
  n_off           INT;
  n_jur           INT;
  n_alt           INT;
  n_off_exact     INT;
  n_src_all       INT;
  n_src_exact     INT;
  n_jur_exact     INT;
  n_jur_off       INT;
  c               RECORD;
  v_office_id     INT;
  b_off  INT; b_src INT; b_jur INT;
  h_off  TEXT; h_src TEXT; h_jur TEXT;
  a_off  INT; a_src INT; a_jur INT;
BEGIN
  -- 1. 14区が公開マスターに正規の都道府県（15/22）・名称で存在すること（静岡・浜松は先頭3桁が重なるため区コード一覧そのもので照合）
  SELECT count(*) INTO n_ok
  FROM _m3_wards w
  JOIN _m3_offices o ON o.city = w.city
  JOIN municipalities m ON m.code = w.code
  JOIN prefectures p ON p.id = m.prefecture_id
  WHERE p.code = o.pref_code AND m.name = w.city || w.ward;
  IF n_ok <> 14 OR (SELECT count(DISTINCT code) FROM _m3_wards) <> 14 THEN
    RAISE EXCEPTION 'municipal-tax-stage3: 14区の公開マスター照合が一致しません（一致%件）。中止します。', n_ok;
  END IF;

  -- 2. procedure 65 が想定どおり、有効な規則が1件も無いこと（読み取りのみ）
  SELECT count(*) INTO n_ok FROM procedures p
  WHERE p.id = 65 AND p.code = 'MUNICIPAL_RESIDENT_TAX_RETURN' AND p.name = '法人市民税申告' AND p.office_type = 'municipal_tax';
  IF n_ok <> 1 THEN
    RAISE EXCEPTION 'municipal-tax-stage3: procedure 65 が想定（MUNICIPAL_RESIDENT_TAX_RETURN/法人市民税申告/municipal_tax）と異なります。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM procedure_submission_rules r WHERE r.procedure_id = 65 AND r.is_active;
  IF n_ok <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage3: procedure 65 に想定外の有効な規則が%件あります（0件が想定）。中止します。', n_ok;
  END IF;

  -- 3. 新潟県・静岡県全体、または全国範囲の法人市民税の代替管轄が無いこと（あると区の管轄解決が曖昧になるため拒否）
  SELECT count(*) INTO n_alt FROM submission_jurisdictions j
  LEFT JOIN prefectures p ON p.id = j.prefecture_scope_id
  WHERE j.office_category = 'municipal_tax' AND (j.scope_type = 'national' OR (j.scope_type = 'prefecture' AND p.code IN ('15', '22')));
  IF n_alt <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage3: 新潟県・静岡県全体または全国範囲の法人市民税の管轄が%件あります（0件が想定）。中止します。', n_alt;
  END IF;

  -- 4. 現在の状態の判定
  SELECT count(*) INTO n_off FROM submission_offices so
  WHERE so.office_category = 'municipal_tax'
    AND (so.name IN (SELECT office_name FROM _m3_offices) OR so.organization_name IN (SELECT city FROM _m3_offices));
  SELECT count(*) INTO n_jur FROM submission_jurisdictions j
  JOIN municipalities m ON m.id = j.municipality_scope_id
  WHERE j.office_category = 'municipal_tax' AND m.code IN (SELECT code FROM _m3_wards);

  IF n_off > 0 OR n_jur > 0 THEN
    -- 既に何かある。完全な最終状態（マーカー付き・全項目一致）のときだけno-op、それ以外は拒否。
    SELECT count(*) INTO n_off_exact
    FROM _m3_offices o JOIN submission_offices so
      ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    WHERE so.organization_name IS NOT DISTINCT FROM o.city
      AND so.postal_code IS NOT DISTINCT FROM o.postal_code AND so.address IS NOT DISTINCT FROM o.address
      AND so.phone IS NOT DISTINCT FROM o.phone AND so.official_url IS NOT DISTINCT FROM o.official_url
      AND so.fax IS NULL AND so.email IS NULL AND so.website_url IS NULL AND so.e_filing_url IS NULL
      AND so.download_page_url IS NULL AND so.map_url IS NULL AND so.business_hours IS NULL AND so.fallback_url IS NULL
      AND so.notes IS NOT DISTINCT FROM o.office_notes
      AND so.official_url_status = 'ok' AND so.official_url_checked_at IS NULL
      AND so.last_verified_at = DATE '2026-12-07' AND so.verification_due_at IS NULL
      AND so.update_frequency = 'unknown' AND so.is_active AND so.data_version = 1;

    SELECT count(*) INTO n_src_all FROM office_sources s
    WHERE s.office_id IN (SELECT so.id FROM submission_offices so JOIN _m3_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);
    SELECT count(*) INTO n_src_exact
    FROM _m3_offices o
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN office_sources s ON s.office_id = so.id
    WHERE s.source_type = 'municipal_government' AND s.publisher_name = o.city
      AND s.source_url IS NOT DISTINCT FROM o.official_url AND s.retrieved_at = DATE '2026-12-07'
      AND s.verification_method = 'official_page_check' AND s.verified_by IS NULL
      AND s.status = 'active' AND s.is_current AND s.snapshot = o.snapshot AND s.notes IS NOT DISTINCT FROM o.source_notes;

    -- 3窓口に紐づく管轄は区分・範囲を問わず全件が対象14件であること（余分な紐づけを拒否）
    SELECT count(*) INTO n_jur_off FROM submission_jurisdictions j
    WHERE j.office_id IN (SELECT so.id FROM submission_offices so JOIN _m3_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);

    SELECT count(*) INTO n_jur_exact
    FROM _m3_wards w
    JOIN _m3_offices o ON o.city = w.city
    JOIN municipalities m ON m.code = w.code
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN submission_jurisdictions j ON j.municipality_scope_id = m.id AND j.office_category = 'municipal_tax'
    WHERE j.office_id = so.id AND j.scope_type = 'municipality' AND j.prefecture_scope_id IS NULL
      AND j.is_primary AND j.priority = 0 AND j.effective_from = DATE '2026-12-07' AND j.effective_to IS NULL AND j.notes IS NOT DISTINCT FROM o.juris_notes;

    IF n_off = 3 AND n_off_exact = 3 AND n_src_all = 3 AND n_src_exact = 3 AND n_jur = 14 AND n_jur_exact = 14 AND n_jur_off = 14 THEN
      RAISE NOTICE 'municipal-tax-stage3: 既に完全に適用済みです（3/3/14）。何もしません（no-op）。';
      RETURN;
    END IF;
    RAISE EXCEPTION 'municipal-tax-stage3: 同じ市・同じ区分の窓口または管轄が既に存在し、完全な適用済み状態ではありません（窓口%件/一致%、情報源%件/一致%、管轄%件/一致%/窓口に紐づく全管轄%件）。上書きせず中止します。',
      n_off, n_off_exact, n_src_all, n_src_exact, n_jur, n_jur_exact, n_jur_off;
  END IF;

  -- 5. 初回の追加。事前件数と既存行の指紋を控える。
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_off, h_off FROM submission_offices t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_src, h_src FROM office_sources t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_jur, h_jur FROM submission_jurisdictions t;

  FOR c IN SELECT * FROM _m3_offices ORDER BY city LOOP
    INSERT INTO submission_offices (
      office_category, organization_name, name, postal_code, address, phone, fax,
      official_url, e_filing_url, download_page_url, notes,
      official_url_status, official_url_checked_at, update_frequency, last_verified_at, verification_due_at
    ) VALUES (
      'municipal_tax', c.city, c.office_name, c.postal_code, c.address, c.phone, NULL,
      c.official_url, NULL, NULL, c.office_notes,
      'ok', NULL, 'unknown', DATE '2026-12-07', NULL
    ) RETURNING id INTO v_office_id;

    INSERT INTO office_sources (
      office_id, source_type, publisher_name, source_url, retrieved_at, verification_method,
      verified_by, status, is_current, snapshot, notes
    ) VALUES (
      v_office_id, 'municipal_government', c.city, c.official_url, DATE '2026-12-07', 'official_page_check',
      NULL, 'active', true, c.snapshot, c.source_notes
    );

    INSERT INTO submission_jurisdictions (
      office_id, office_category, scope_type, municipality_scope_id, is_primary, priority, effective_from, notes
    )
    SELECT v_office_id, 'municipal_tax', 'municipality', m.id, true, 0, DATE '2026-12-07', c.juris_notes
    FROM _m3_wards w JOIN municipalities m ON m.code = w.code
    WHERE w.city = c.city;
  END LOOP;

  -- 6. 追加後の確認（+3/+3/+14、現行情報源3、既存行は不変）
  SELECT count(*) INTO a_off FROM submission_offices;
  SELECT count(*) INTO a_src FROM office_sources;
  SELECT count(*) INTO a_jur FROM submission_jurisdictions;
  IF a_off <> b_off + 3 OR a_src <> b_src + 3 OR a_jur <> b_jur + 14 THEN
    RAISE EXCEPTION 'municipal-tax-stage3: 追加件数が想定（+3/+3/+14）と異なります（%/%/%）。', a_off - b_off, a_src - b_src, a_jur - b_jur;
  END IF;
  IF (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_offices t
        WHERE t.id NOT IN (SELECT so.id FROM submission_offices so JOIN _m3_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_off
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM office_sources t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m3_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_src
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_jurisdictions t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m3_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_jur THEN
    RAISE EXCEPTION 'municipal-tax-stage3: 既存行が変化しています。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM office_sources s JOIN submission_offices so ON so.id = s.office_id
  JOIN _m3_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name
  WHERE s.is_current AND s.status = 'active';
  IF n_ok <> 3 THEN
    RAISE EXCEPTION 'municipal-tax-stage3: 現行の情報源が3件ではありません（%件）。', n_ok;
  END IF;
  RAISE NOTICE 'municipal-tax-stage3: 追加完了（窓口+3 / 情報源+3 / 管轄+14）。';
END
$m3$;

COMMIT;
