-- ============================================================
-- 法人市民税申告（procedure 65）第1弾（仙台市・さいたま市・千葉市）提出先 公開マスター追加パッチ
-- ============================================================
-- 【位置づけ】手動レビュー用のデータ専用パッチ。migrationではなく自動実行しない。本番未承認・未実行（準備のみ）。
--   ローカルの隔離PGliteでのみ試験済み（scripts/validate-municipal-tax-stage1.mjs）。
-- 【内容】INSERTのみ: submission_offices 3件 / office_sources 3件 / submission_jurisdictions 21件（office_category='municipal_tax'）。
--   既存行のUPDATE/DELETE、永続DDL、GRANT、RLS、規則(procedure_submission_rules)の追加・変更はしない。
--   読み取りは municipalities / prefectures / procedures / procedure_submission_rules のみ。
--   一時表はこのトランザクション内だけ（ON COMMIT DROP）。
-- 【規則】procedure 65（法人市民税申告）は office_type='municipal_tax'、明示ルールなしが正規のデフォルト。
--   アプリ側の既存フォールバック（procedures.office_type）で解決するため、新しい規則は追加しない。
-- 【根拠】各市の公式ページで会社所在地に対する提出先（担当課・住所・電話・郵送先）を確認（2026-12-07）。
--   主URL=official_url、補助URL=secondary_url（スナップショットに両方記録。仙台は組織案内で直通1101を確認、
--   申告案内ページ末尾の課の番号1102とは区別）。FAX・メール・受付時間・電子申請/ダウンロードURLは未確認のためNULL。
--   全様式・全項目の確認済みを意味しない。年度・税率・期限・申告義務の判定は含めない（多拠点法人の申告義務は判定しない）。
-- 【管轄21行】会社所在地の区コードを提出先へ照合する検索単位。「区ごとに別々の法人申告書を作る」という意味ではない。
-- 【住所】addressは来庁（窓口）所在地。仙台市は郵送先が異なるため、郵送先はnotes/スナップショットに別記する。
-- 【実行方法（レビュー後・承認後のみ）】psql -v ON_ERROR_STOP=1 -f 本ファイル
--   失敗時: エラーで中断し、全体がROLLBACKされる（トランザクション内。手作業のDELETEで戻さない）。
--   再実行しても安全: 完全に適用済み（マーカー・全項目一致）ならno-op、部分適用/混在/既存衝突ならEXCEPTIONで拒否する。
-- ============================================================

BEGIN;

SET LOCAL search_path = pg_catalog, public;

LOCK TABLE submission_offices, office_sources, submission_jurisdictions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE municipalities, prefectures, procedures, procedure_submission_rules IN SHARE MODE;

CREATE TEMP TABLE _m1_offices (
  city          TEXT PRIMARY KEY,
  city_prefix   TEXT NOT NULL,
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

INSERT INTO _m1_offices VALUES
  ('仙台市', '041', '04', '仙台市 財政局 市民税企画課 法人課税係（窓口：北庁舎4階）', '980-8671',
   '宮城県仙台市青葉区二日町1番1号（仙台市役所北庁舎4階）', '022-214-1101',
   'https://www.city.sendai.jp/hojinkaze/kurashi/tetsuzuki/zekin/hojin/todokede.html',
   '[municipal-tax-stage1 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。住所は来庁先（北庁舎4階）。窓口と郵送先は異なります。郵送先は〒980-8671 宮城県仙台市青葉区国分町3丁目7番1号 仙台市財政局市民税企画課。区役所・総合支所では受付しません。電話は法人課税係の直通1101（申告案内ページ末尾の課の番号1102とは区別）。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage1 2026-12-07] 公式の届出・申告案内ページと組織案内ページで担当・住所・郵送先・電話を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage1 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage1-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.sendai.jp/hojinkaze/kurashi/tetsuzuki/zekin/hojin/todokede.html","secondary_url":"https://www.city.sendai.jp/soshikikanri/shise/gaiyo/soshiki/024/033.html","visit_address":"宮城県仙台市青葉区二日町1番1号（仙台市役所北庁舎4階）","mail_address":"〒980-8671 宮城県仙台市青葉区国分町3丁目7番1号 仙台市財政局市民税企画課","phone_basis":"組織案内ページの法人課税係直通1101（申告案内ページ末尾の1102は課の番号で不採用）","all_forms_checked":false}'::jsonb),
  ('さいたま市', '111', '11', 'さいたま市 財政局 北部市税事務所 法人課税課 法人・諸税係（大宮区役所5階）', '330-8501',
   '埼玉県さいたま市大宮区吉敷町1丁目124番地1（大宮区役所5階）', '048-646-3272',
   'https://www.city.saitama.lg.jp/005/004/002/p002998.html',
   '[municipal-tax-stage1 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。提出先は北部市税事務所法人課税課法人・諸税係（償却資産担当の南部市税事務所とは別）。電話3272は法人・諸税係（3271の特別徴収係とは別）。郵送先は〒330-8501 埼玉県さいたま市大宮区吉敷町1丁目124番地1 さいたま市財政局北部市税事務所法人課税課法人・諸税係。窓口の受付時間は令和9年1月4日に変更されるため最新の公式案内を確認。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage1 2026-12-07] 公式の法人市民税申告ページと補助ページで担当・住所・郵送先・電話を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage1 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage1-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.saitama.lg.jp/005/004/002/p002998.html","secondary_url":"https://www.city.saitama.lg.jp/006/015/038/005/p068809.html","visit_address":"埼玉県さいたま市大宮区吉敷町1丁目124番地1（大宮区役所5階）","mail_address":"〒330-8501 埼玉県さいたま市大宮区吉敷町1丁目124番地1 さいたま市財政局北部市税事務所法人課税課法人・諸税係","all_forms_checked":false}'::jsonb),
  ('千葉市', '121', '12', '千葉市 東部市税事務所 法人課 法人班（若葉区役所内）', '264-8582',
   '千葉県千葉市若葉区桜木北2丁目1番1号（若葉区役所内）', '043-233-8142',
   'https://www.city.chiba.jp/zaiseikyoku/zeimu/kazeikanri/houjinshiminzeishinkokusyo.html',
   '[municipal-tax-stage1 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。郵送先は東部市税事務所法人課法人班（〒264-8582 千葉県千葉市若葉区桜木北2丁目1番1号 千葉市東部市税事務所法人課法人班）。持参は西部市税事務所市民税課及び市税出張所でも受付。市民センター・連絡所では受付しません。申告内容の相談は法人班へ。電話8142は法人班（償却資産班8146とは別）。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage1 2026-12-07] 公式の法人市民税申告書ページとQ&Aページで担当・住所・郵送先・電話・持参先を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage1 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage1-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.chiba.jp/zaiseikyoku/zeimu/kazeikanri/houjinshiminzeishinkokusyo.html","secondary_url":"https://www.city.chiba.jp/zaiseikyoku/zeimu/tobushizei/hojin/houjinshiminzeiq-a.html","visit_address":"千葉県千葉市若葉区桜木北2丁目1番1号（若葉区役所内）","mail_address":"〒264-8582 千葉県千葉市若葉区桜木北2丁目1番1号 千葉市東部市税事務所法人課法人班","all_forms_checked":false}'::jsonb);

CREATE TEMP TABLE _m1_wards (
  code  TEXT PRIMARY KEY,
  city  TEXT NOT NULL REFERENCES _m1_offices(city),
  ward  TEXT NOT NULL
) ON COMMIT DROP;

INSERT INTO _m1_wards VALUES
  ('041017','仙台市','青葉区'), ('041025','仙台市','宮城野区'), ('041033','仙台市','若林区'),
  ('041041','仙台市','太白区'), ('041050','仙台市','泉区'),
  ('111015','さいたま市','西区'), ('111023','さいたま市','北区'), ('111031','さいたま市','大宮区'),
  ('111040','さいたま市','見沼区'), ('111058','さいたま市','中央区'), ('111066','さいたま市','桜区'),
  ('111074','さいたま市','浦和区'), ('111082','さいたま市','南区'), ('111091','さいたま市','緑区'),
  ('111104','さいたま市','岩槻区'),
  ('121011','千葉市','中央区'), ('121029','千葉市','花見川区'), ('121037','千葉市','稲毛区'),
  ('121045','千葉市','若葉区'), ('121053','千葉市','緑区'), ('121061','千葉市','美浜区');

DO $m1$
DECLARE
  n_ok            INT;
  n_off           INT;
  n_jur           INT;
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
  -- 1. 21区が公開マスターに正規の都道府県・市接頭辞・名称で存在すること
  SELECT count(*) INTO n_ok
  FROM _m1_wards w
  JOIN _m1_offices o ON o.city = w.city
  JOIN municipalities m ON m.code = w.code
  JOIN prefectures p ON p.id = m.prefecture_id
  WHERE p.code = o.pref_code AND left(w.code, 3) = o.city_prefix AND m.name = w.city || w.ward;
  IF n_ok <> 21 OR (SELECT count(DISTINCT code) FROM _m1_wards) <> 21 THEN
    RAISE EXCEPTION 'municipal-tax-stage1: 21区の公開マスター照合が一致しません（一致%件）。中止します。', n_ok;
  END IF;

  -- 2. procedure 65 が想定どおり（id/code/name/office_type）で、有効な規則が1件も無いこと（読み取りのみ）。
  --    規則なしが正規のデフォルト。既存のprocedures.office_typeフォールバックを使う。
  SELECT count(*) INTO n_ok FROM procedures p
  WHERE p.id = 65 AND p.code = 'MUNICIPAL_RESIDENT_TAX_RETURN' AND p.name = '法人市民税申告' AND p.office_type = 'municipal_tax';
  IF n_ok <> 1 THEN
    RAISE EXCEPTION 'municipal-tax-stage1: procedure 65 が想定（MUNICIPAL_RESIDENT_TAX_RETURN/法人市民税申告/municipal_tax）と異なります。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM procedure_submission_rules r WHERE r.procedure_id = 65 AND r.is_active;
  IF n_ok <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage1: procedure 65 に想定外の有効な規則が%件あります（0件が想定）。中止します。', n_ok;
  END IF;

  -- 3. 現在の状態の判定
  SELECT count(*) INTO n_off FROM submission_offices so
  WHERE so.office_category = 'municipal_tax'
    AND (so.name IN (SELECT office_name FROM _m1_offices) OR so.organization_name IN (SELECT city FROM _m1_offices));
  SELECT count(*) INTO n_jur FROM submission_jurisdictions j
  JOIN municipalities m ON m.id = j.municipality_scope_id
  WHERE j.office_category = 'municipal_tax' AND m.code IN (SELECT code FROM _m1_wards);

  IF n_off > 0 OR n_jur > 0 THEN
    -- 既に何かある。完全な最終状態（マーカー付き・全項目一致）のときだけno-op、それ以外は拒否。
    SELECT count(*) INTO n_off_exact
    FROM _m1_offices o JOIN submission_offices so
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
    WHERE s.office_id IN (SELECT so.id FROM submission_offices so JOIN _m1_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);
    SELECT count(*) INTO n_src_exact
    FROM _m1_offices o
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN office_sources s ON s.office_id = so.id
    WHERE s.source_type = 'municipal_government' AND s.publisher_name = o.city
      AND s.source_url IS NOT DISTINCT FROM o.official_url AND s.retrieved_at = DATE '2026-12-07'
      AND s.verification_method = 'official_page_check' AND s.verified_by IS NULL
      AND s.status = 'active' AND s.is_current AND s.snapshot = o.snapshot AND s.notes IS NOT DISTINCT FROM o.source_notes;

    -- 3窓口に紐づく管轄は区分・範囲を問わず全件が対象21件であること（余分な紐づけを拒否）
    SELECT count(*) INTO n_jur_off FROM submission_jurisdictions j
    WHERE j.office_id IN (SELECT so.id FROM submission_offices so JOIN _m1_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);

    SELECT count(*) INTO n_jur_exact
    FROM _m1_wards w
    JOIN _m1_offices o ON o.city = w.city
    JOIN municipalities m ON m.code = w.code
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN submission_jurisdictions j ON j.municipality_scope_id = m.id AND j.office_category = 'municipal_tax'
    WHERE j.office_id = so.id AND j.scope_type = 'municipality' AND j.prefecture_scope_id IS NULL
      AND j.is_primary AND j.priority = 0 AND j.effective_from = DATE '2026-12-07' AND j.effective_to IS NULL AND j.notes IS NOT DISTINCT FROM o.juris_notes;

    IF n_off = 3 AND n_off_exact = 3 AND n_src_all = 3 AND n_src_exact = 3 AND n_jur = 21 AND n_jur_exact = 21 AND n_jur_off = 21 THEN
      RAISE NOTICE 'municipal-tax-stage1: 既に完全に適用済みです（3/3/21）。何もしません（no-op）。';
      RETURN;
    END IF;
    RAISE EXCEPTION 'municipal-tax-stage1: 同じ市・同じ区分の窓口または管轄が既に存在し、完全な適用済み状態ではありません（窓口%件/一致%、情報源%件/一致%、管轄%件/一致%/窓口に紐づく全管轄%件）。上書きせず中止します。',
      n_off, n_off_exact, n_src_all, n_src_exact, n_jur, n_jur_exact, n_jur_off;
  END IF;

  -- 4. 初回の追加。事前件数と既存行の指紋を控える。
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_off, h_off FROM submission_offices t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_src, h_src FROM office_sources t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_jur, h_jur FROM submission_jurisdictions t;

  FOR c IN SELECT * FROM _m1_offices ORDER BY city_prefix LOOP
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
    FROM _m1_wards w JOIN municipalities m ON m.code = w.code
    WHERE w.city = c.city;
  END LOOP;

  -- 5. 追加後の確認（+3/+3/+21、現行情報源3、既存行は不変）
  SELECT count(*) INTO a_off FROM submission_offices;
  SELECT count(*) INTO a_src FROM office_sources;
  SELECT count(*) INTO a_jur FROM submission_jurisdictions;
  IF a_off <> b_off + 3 OR a_src <> b_src + 3 OR a_jur <> b_jur + 21 THEN
    RAISE EXCEPTION 'municipal-tax-stage1: 追加件数が想定（+3/+3/+21）と異なります（%/%/%）。', a_off - b_off, a_src - b_src, a_jur - b_jur;
  END IF;
  IF (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_offices t
        WHERE t.id NOT IN (SELECT so.id FROM submission_offices so JOIN _m1_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_off
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM office_sources t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m1_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_src
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_jurisdictions t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m1_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_jur THEN
    RAISE EXCEPTION 'municipal-tax-stage1: 既存行が変化しています。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM office_sources s JOIN submission_offices so ON so.id = s.office_id
  JOIN _m1_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name
  WHERE s.is_current AND s.status = 'active';
  IF n_ok <> 3 THEN
    RAISE EXCEPTION 'municipal-tax-stage1: 現行の情報源が3件ではありません（%件）。', n_ok;
  END IF;
  RAISE NOTICE 'municipal-tax-stage1: 追加完了（窓口+3 / 情報源+3 / 管轄+21）。';
END
$m1$;

COMMIT;
