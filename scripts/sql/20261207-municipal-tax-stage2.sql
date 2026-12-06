-- ============================================================
-- 法人市民税申告（procedure 65）第2弾（横浜市・川崎市・相模原市）提出先 公開マスター追加パッチ
-- ============================================================
-- 【位置づけ】手動レビュー用のデータ専用パッチ。migrationではなく自動実行しない。本番未承認・未実行（準備のみ）。
--   ローカルの隔離PGliteでのみ試験済み（scripts/validate-municipal-tax-stage2.mjs）。第1弾（stage1）と同じ方式。
-- 【内容】INSERTのみ: submission_offices 3件 / office_sources 3件 / submission_jurisdictions 28件（office_category='municipal_tax'）。
--   既存行のUPDATE/DELETE、永続DDL、GRANT、RLS、規則(procedure_submission_rules)の追加・変更はしない。
--   読み取りは municipalities / prefectures / procedures / procedure_submission_rules のみ。
--   一時表はこのトランザクション内だけ（ON COMMIT DROP）。
-- 【規則】procedure 65（法人市民税申告）は office_type='municipal_tax'、明示ルールなしが正規のデフォルト。
-- 【3市の区分】3市の区コードは先頭3桁が141で重なる。接頭辞では区別せず、市ごとの正確な区コード一覧（28件）で区別する。
--   横浜18（141011〜141186）/ 川崎7（141313〜141372）/ 相模原3（141518〜141534）。
-- 【根拠】各市の公式ページで会社所在地に対する提出先（担当課・住所・電話・郵送先）を確認（2026-12-07）。
--   主URL=official_url、補助URL=secondary_url（スナップショットに両方記録）。
--   FAX・メール・受付時間・電子申請/ダウンロードURLは未確認のためNULL。全様式・全項目の確認済みを意味しない。
--   年度・税率・期限・申告義務の判定は含めない（多拠点法人の申告義務は判定しない）。
-- 【横浜市の注意】紙の申告の提出先（法人課税課）と、eLTAXの宛先は異なる。eLTAXの宛先は本店所在区により異なるため、
--   公式の電子申告案内を確認する旨を注記する。紙の窓口をeLTAXの提出先とはみなさない。
-- 【管轄28行】会社所在地の区コードを提出先へ照合する検索単位。「区ごとに別々の法人申告書を作る」という意味ではない。
-- 【実行方法（レビュー後・承認後のみ）】psql -v ON_ERROR_STOP=1 -f 本ファイル
--   失敗時: エラーで中断し、全体がROLLBACKされる（トランザクション内。手作業のDELETEで戻さない）。
--   再実行しても安全: 完全に適用済み（マーカー・全項目一致）ならno-op、部分適用/混在/既存衝突ならEXCEPTIONで拒否する。
-- ============================================================

BEGIN;

SET LOCAL search_path = pg_catalog, public;

LOCK TABLE submission_offices, office_sources, submission_jurisdictions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE municipalities, prefectures, procedures, procedure_submission_rules IN SHARE MODE;

CREATE TEMP TABLE _m2_offices (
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

INSERT INTO _m2_offices VALUES
  ('横浜市', '14', '横浜市 総務局 主税部 法人課税課 法人市民税担当（産業貿易センタービル5階）', '231-8316',
   '神奈川県横浜市中区山下町2番地（産業貿易センタービル5階）', '045-671-4481',
   'https://www.city.yokohama.lg.jp/faq/kukyoku/somu/hojin-kazei/20211022104608180.html',
   '[municipal-tax-stage2 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。来庁・郵送とも法人課税課法人市民税担当（郵送先は〒231-8316 神奈川県横浜市中区山下町2番地 産業貿易センタービル5階 横浜市総務局主税部法人課税課法人市民税担当）。最寄りの区役所税務課でも紙の申告書の受付は可能ですが、申告内容の相談はできません。eLTAXで提出する場合の宛先は、本店が横浜市内にあれば本店所在区、本店が市外にあれば市内の主たる事業所の所在区を選びます。ここに示す紙の窓口をeLTAXの宛先と同一視せず、公式の電子申告案内で確認してください。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage2 2026-12-07] 公式のよくある質問ページ・窓口案内ページ・eLTAX宛先の案内ページ（2026-08-25更新）で担当・住所・電話・郵送先・区役所受付の可否・eLTAX宛先の選び方を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage2 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage2-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.yokohama.lg.jp/faq/kukyoku/somu/hojin-kazei/20211022104608180.html","secondary_url":"https://www.city.yokohama.lg.jp/kurashi/koseki-zei-hoken/zeikin/jigyosya/madoguchi/toku-center.html","third_url":"https://www.city.yokohama.lg.jp/faq/kukyoku/somu/hojin-kazei/20240117-1.html","visit_address":"神奈川県横浜市中区山下町2番地（産業貿易センタービル5階）","mail_address":"〒231-8316 神奈川県横浜市中区山下町2番地 産業貿易センタービル5階 横浜市総務局主税部法人課税課法人市民税担当","eltax_note":"eLTAXの宛先は、本店が市内なら本店所在区、本店が市外なら市内の主たる事業所の所在区。紙の窓口と同一視しない","eltax_source_updated":"2026-08-25","all_forms_checked":false}'::jsonb),
  ('川崎市', '14', '川崎市 かわさき市税事務所 法人課税課 諸税第2係（川崎御幸ビル4階）', '210-8511',
   '神奈川県川崎市川崎区砂子1丁目8番地9（川崎御幸ビル4階）', '044-200-3966',
   'https://www.city.kawasaki.jp/230/page/0000038327.html',
   '[municipal-tax-stage2 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。事務所名に川崎・幸の区名を含むが、法人市民税は市内全区の法人が対象。郵送先は〒210-8511 神奈川県川崎市川崎区砂子1丁目8番地9 かわさき市税事務所法人課税課諸税第2係。市税事務所の一般向け宛先、資産課税課、諸税第1係は法人市民税申告の窓口ではありません。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage2 2026-12-07] 公式の法人市民税ページと関連ページで担当・住所・電話・郵送先・全区対象を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage2 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage2-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.kawasaki.jp/230/page/0000038327.html","secondary_url":"https://www.city.kawasaki.jp/230/page/0000020134.html","visit_address":"神奈川県川崎市川崎区砂子1丁目8番地9（川崎御幸ビル4階）","mail_address":"〒210-8511 神奈川県川崎市川崎区砂子1丁目8番地9 かわさき市税事務所法人課税課諸税第2係","coverage":"市内全区の法人","all_forms_checked":false}'::jsonb),
  ('相模原市', '14', '相模原市 市民税課 諸税証明班（市役所第2別館1階）', '252-5277',
   '神奈川県相模原市中央区中央2-11-15（市役所第2別館1階）', '042-769-8297',
   'https://www.city.sagamihara.kanagawa.jp/kurashi/1026448/zeikin/1026477/houjin/1007728.html',
   '[municipal-tax-stage2 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。郵送先は〒252-5277 神奈川県相模原市中央区中央2-11-15 相模原市役所 市民税課 法人市民税担当。紙の申告書は緑市税事務所・南市税事務所、城山・津久井・相模湖・藤野まちづくりセンターでも受付。税務署での共同受付は2019年に終了しており、税務署へは提出しません。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage2 2026-12-07] 公式の法人市民税ページとよくある質問ページで担当・住所・電話・郵送先・追加の受付先・税務署共同受付の終了を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage2 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage2-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.sagamihara.kanagawa.jp/kurashi/1026448/zeikin/1026477/houjin/1007728.html","secondary_url":"https://www.city.sagamihara.kanagawa.jp/shisei/1026875/faq/zeikin/1017900/1001794.html","visit_address":"神奈川県相模原市中央区中央2-11-15（市役所第2別館1階）","mail_address":"〒252-5277 神奈川県相模原市中央区中央2-11-15 相模原市役所 市民税課 法人市民税担当","all_forms_checked":false}'::jsonb);

CREATE TEMP TABLE _m2_wards (
  code  TEXT PRIMARY KEY,
  city  TEXT NOT NULL REFERENCES _m2_offices(city),
  ward  TEXT NOT NULL
) ON COMMIT DROP;

INSERT INTO _m2_wards VALUES
  ('141011','横浜市','鶴見区'), ('141020','横浜市','神奈川区'), ('141038','横浜市','西区'),
  ('141046','横浜市','中区'), ('141054','横浜市','南区'), ('141062','横浜市','保土ケ谷区'),
  ('141071','横浜市','磯子区'), ('141089','横浜市','金沢区'), ('141097','横浜市','港北区'),
  ('141101','横浜市','戸塚区'), ('141119','横浜市','港南区'), ('141127','横浜市','旭区'),
  ('141135','横浜市','緑区'), ('141143','横浜市','瀬谷区'), ('141151','横浜市','栄区'),
  ('141160','横浜市','泉区'), ('141178','横浜市','青葉区'), ('141186','横浜市','都筑区'),
  ('141313','川崎市','川崎区'), ('141321','川崎市','幸区'), ('141330','川崎市','中原区'),
  ('141348','川崎市','高津区'), ('141356','川崎市','多摩区'), ('141364','川崎市','宮前区'),
  ('141372','川崎市','麻生区'),
  ('141518','相模原市','緑区'), ('141526','相模原市','中央区'), ('141534','相模原市','南区');

DO $m2$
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
  -- 1. 28区が公開マスターに正規の都道府県（14）・名称で存在すること（先頭3桁は3市で重なるため区コード一覧そのもので照合）
  SELECT count(*) INTO n_ok
  FROM _m2_wards w
  JOIN _m2_offices o ON o.city = w.city
  JOIN municipalities m ON m.code = w.code
  JOIN prefectures p ON p.id = m.prefecture_id
  WHERE p.code = o.pref_code AND m.name = w.city || w.ward;
  IF n_ok <> 28 OR (SELECT count(DISTINCT code) FROM _m2_wards) <> 28 THEN
    RAISE EXCEPTION 'municipal-tax-stage2: 28区の公開マスター照合が一致しません（一致%件）。中止します。', n_ok;
  END IF;

  -- 2. procedure 65 が想定どおり、有効な規則が1件も無いこと（読み取りのみ）
  SELECT count(*) INTO n_ok FROM procedures p
  WHERE p.id = 65 AND p.code = 'MUNICIPAL_RESIDENT_TAX_RETURN' AND p.name = '法人市民税申告' AND p.office_type = 'municipal_tax';
  IF n_ok <> 1 THEN
    RAISE EXCEPTION 'municipal-tax-stage2: procedure 65 が想定（MUNICIPAL_RESIDENT_TAX_RETURN/法人市民税申告/municipal_tax）と異なります。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM procedure_submission_rules r WHERE r.procedure_id = 65 AND r.is_active;
  IF n_ok <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage2: procedure 65 に想定外の有効な規則が%件あります（0件が想定）。中止します。', n_ok;
  END IF;

  -- 3. 神奈川県全体・全国範囲の法人市民税の代替管轄が無いこと（あると区の管轄解決が曖昧になるため拒否）
  SELECT count(*) INTO n_ok FROM submission_jurisdictions j
  LEFT JOIN prefectures p ON p.id = j.prefecture_scope_id
  WHERE j.office_category = 'municipal_tax' AND (j.scope_type = 'national' OR (j.scope_type = 'prefecture' AND p.code = '14'));
  IF n_ok <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage2: 神奈川県全体または全国範囲の法人市民税の管轄が%件あります（0件が想定）。中止します。', n_ok;
  END IF;

  -- 4. 現在の状態の判定
  SELECT count(*) INTO n_off FROM submission_offices so
  WHERE so.office_category = 'municipal_tax'
    AND (so.name IN (SELECT office_name FROM _m2_offices) OR so.organization_name IN (SELECT city FROM _m2_offices));
  SELECT count(*) INTO n_jur FROM submission_jurisdictions j
  JOIN municipalities m ON m.id = j.municipality_scope_id
  WHERE j.office_category = 'municipal_tax' AND m.code IN (SELECT code FROM _m2_wards);

  IF n_off > 0 OR n_jur > 0 THEN
    -- 既に何かある。完全な最終状態（マーカー付き・全項目一致）のときだけno-op、それ以外は拒否。
    SELECT count(*) INTO n_off_exact
    FROM _m2_offices o JOIN submission_offices so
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
    WHERE s.office_id IN (SELECT so.id FROM submission_offices so JOIN _m2_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);
    SELECT count(*) INTO n_src_exact
    FROM _m2_offices o
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN office_sources s ON s.office_id = so.id
    WHERE s.source_type = 'municipal_government' AND s.publisher_name = o.city
      AND s.source_url IS NOT DISTINCT FROM o.official_url AND s.retrieved_at = DATE '2026-12-07'
      AND s.verification_method = 'official_page_check' AND s.verified_by IS NULL
      AND s.status = 'active' AND s.is_current AND s.snapshot = o.snapshot AND s.notes IS NOT DISTINCT FROM o.source_notes;

    -- 3窓口に紐づく管轄は区分・範囲を問わず全件が対象28件であること（余分な紐づけを拒否）
    SELECT count(*) INTO n_jur_off FROM submission_jurisdictions j
    WHERE j.office_id IN (SELECT so.id FROM submission_offices so JOIN _m2_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);

    SELECT count(*) INTO n_jur_exact
    FROM _m2_wards w
    JOIN _m2_offices o ON o.city = w.city
    JOIN municipalities m ON m.code = w.code
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN submission_jurisdictions j ON j.municipality_scope_id = m.id AND j.office_category = 'municipal_tax'
    WHERE j.office_id = so.id AND j.scope_type = 'municipality' AND j.prefecture_scope_id IS NULL
      AND j.is_primary AND j.priority = 0 AND j.effective_from = DATE '2026-12-07' AND j.effective_to IS NULL AND j.notes IS NOT DISTINCT FROM o.juris_notes;

    IF n_off = 3 AND n_off_exact = 3 AND n_src_all = 3 AND n_src_exact = 3 AND n_jur = 28 AND n_jur_exact = 28 AND n_jur_off = 28 THEN
      RAISE NOTICE 'municipal-tax-stage2: 既に完全に適用済みです（3/3/28）。何もしません（no-op）。';
      RETURN;
    END IF;
    RAISE EXCEPTION 'municipal-tax-stage2: 同じ市・同じ区分の窓口または管轄が既に存在し、完全な適用済み状態ではありません（窓口%件/一致%、情報源%件/一致%、管轄%件/一致%/窓口に紐づく全管轄%件）。上書きせず中止します。',
      n_off, n_off_exact, n_src_all, n_src_exact, n_jur, n_jur_exact, n_jur_off;
  END IF;

  -- 5. 初回の追加。事前件数と既存行の指紋を控える。
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_off, h_off FROM submission_offices t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_src, h_src FROM office_sources t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_jur, h_jur FROM submission_jurisdictions t;

  FOR c IN SELECT * FROM _m2_offices ORDER BY city LOOP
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
    FROM _m2_wards w JOIN municipalities m ON m.code = w.code
    WHERE w.city = c.city;
  END LOOP;

  -- 6. 追加後の確認（+3/+3/+28、現行情報源3、既存行は不変）
  SELECT count(*) INTO a_off FROM submission_offices;
  SELECT count(*) INTO a_src FROM office_sources;
  SELECT count(*) INTO a_jur FROM submission_jurisdictions;
  IF a_off <> b_off + 3 OR a_src <> b_src + 3 OR a_jur <> b_jur + 28 THEN
    RAISE EXCEPTION 'municipal-tax-stage2: 追加件数が想定（+3/+3/+28）と異なります（%/%/%）。', a_off - b_off, a_src - b_src, a_jur - b_jur;
  END IF;
  IF (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_offices t
        WHERE t.id NOT IN (SELECT so.id FROM submission_offices so JOIN _m2_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_off
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM office_sources t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m2_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_src
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_jurisdictions t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m2_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_jur THEN
    RAISE EXCEPTION 'municipal-tax-stage2: 既存行が変化しています。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM office_sources s JOIN submission_offices so ON so.id = s.office_id
  JOIN _m2_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name
  WHERE s.is_current AND s.status = 'active';
  IF n_ok <> 3 THEN
    RAISE EXCEPTION 'municipal-tax-stage2: 現行の情報源が3件ではありません（%件）。', n_ok;
  END IF;
  RAISE NOTICE 'municipal-tax-stage2: 追加完了（窓口+3 / 情報源+3 / 管轄+28）。';
END
$m2$;

COMMIT;
