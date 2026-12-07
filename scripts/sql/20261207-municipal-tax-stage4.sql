-- ============================================================
-- 法人市民税申告（procedure 65）第4弾（名古屋市・京都市・大阪市）提出先 公開マスター追加パッチ
-- ============================================================
-- 【位置づけ】手動レビュー用のデータ専用パッチ。migrationではなく自動実行しない。本番未承認・未実行（準備のみ）。
--   ローカルの隔離PGliteでのみ試験済み（scripts/validate-municipal-tax-stage4.mjs）。第1〜3弾と同じ方式。
-- 【内容】INSERTのみ: submission_offices 3件 / office_sources 3件 / submission_jurisdictions 51件（office_category='municipal_tax'）。
--   既存行のUPDATE/DELETE、永続DDL、GRANT、RLS、規則(procedure_submission_rules)の追加・変更はしない。
--   読み取りは municipalities / prefectures / procedures / procedure_submission_rules のみ。
--   一時表はこのトランザクション内だけ（ON COMMIT DROP）。
-- 【規則】procedure 65（法人市民税申告）は office_type='municipal_tax'、明示ルールなしが正規のデフォルト。
-- 【3市の区分】名古屋16（231011〜231169）/ 京都11（261017〜261114）/ 大阪24（271021〜271284）。
--   先頭3桁（231/261/271）による推測はせず、市ごとの正確な区コード一覧（51件）で区別する。
-- 【根拠】各市の公式ページで会社所在地に対する提出先（担当課・住所・電話・郵送先）を確認（2026-12-07）。
--   主URL=official_url、補助URL=secondary_url（スナップショットに全URLを記録）。
--   FAX・メール・受付時間・電子申請/ダウンロードURLは未登録のためNULL（フッターの営業時間やFAX番号から推測しない）。
--   全様式・全項目の確認済みを意味しない。年度・税率・期限・申告義務の判定は含めない（多拠点法人の申告義務は判定しない）。
-- 【区別して記録する点】
--   名古屋: 栄市税事務所法人課税課法人市民税担当（電話3305）。償却資産担当の金山市税事務所への集約とは別。FAX3405/事業所税3306を混同しない。
--   京都: 市役所分庁舎「地下1階」の法人諸税室 法人市民税担当（電話3699）。1階の納税相談窓口や償却資産3170/特別徴収3658と混同しない。
--   大阪: 船場法人市税事務所（全市域集約）が主管窓口で郵送先。分室は申告書/届出書の持参受付のみで郵送先にしない。
-- 【管轄51行】会社所在地の区コードを提出先へ照合する検索単位。「区ごとに別々の法人申告書を作る」という意味ではない。
-- 【実行方法（レビュー後・承認後のみ）】psql -v ON_ERROR_STOP=1 -f 本ファイル
--   失敗時: エラーで中断し、全体がROLLBACKされる（トランザクション内。手作業のDELETEで戻さない）。
--   再実行しても安全: 完全に適用済み（マーカー・全項目一致）ならno-op、部分適用/混在/既存衝突ならEXCEPTIONで拒否する。
-- ============================================================

BEGIN;

SET LOCAL search_path = pg_catalog, public;

LOCK TABLE submission_offices, office_sources, submission_jurisdictions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE municipalities, prefectures, procedures, procedure_submission_rules IN SHARE MODE;

CREATE TEMP TABLE _m4_offices (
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

INSERT INTO _m4_offices VALUES
  ('名古屋市', '23', '名古屋市 栄市税事務所 法人課税課 法人市民税担当（NHK名古屋放送センタービル8階）', '461-8626',
   '愛知県名古屋市東区東桜一丁目13番3号（NHK名古屋放送センタービル8階）', '052-959-3305',
   'https://www.city.nagoya.jp/jigyou/zei/1037360/1011928/1011930.html',
   '[municipal-tax-stage4 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。市内の主たる事務所の所在区にかかわらず、栄市税事務所法人課税課法人市民税担当へ。郵送先は〒461-8626 愛知県名古屋市東区東桜一丁目13番3号 NHK名古屋放送センタービル8階 栄市税事務所法人課税課 法人市民税担当。償却資産担当の金山市税事務所への集約とは別です。電話は法人市民税担当の052-959-3305で、FAX（3405）や事業所税（3306）の番号と混同しないでください。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage4 2026-12-07] 公式の法人市民税ページ・申告の案内・FAQで担当・住所・電話・郵送先を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage4 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage4-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.nagoya.jp/jigyou/zei/1037360/1011928/1011930.html","secondary_url":"https://www.city.nagoya.jp/kurashi/zeikin/1035069/1012012/1012038/1012039.html","extra_urls":["https://faq.city.nagoya.jp/faq/detail.aspx?id=1804"],"visit_address":"愛知県名古屋市東区東桜一丁目13番3号（NHK名古屋放送センタービル8階）","mail_address":"〒461-8626 愛知県名古屋市東区東桜一丁目13番3号 NHK名古屋放送センタービル8階 栄市税事務所法人課税課 法人市民税担当","office_scope":"市内の主たる事務所の所在区にかかわらず栄市税事務所","asset_tax_distinct":"償却資産担当の金山市税事務所への集約とは別","phone_note":"電話3305は法人市民税担当。FAX3405・事業所税3306と混同しない","all_forms_checked":false}'::jsonb),
  ('京都市', '26', '京都市 行財政局 市税事務所 法人諸税室 法人市民税担当（市役所分庁舎地下1階）', '604-8571',
   '京都府京都市中京区寺町通御池上る上本能寺前町488番地（京都市役所分庁舎地下1階）', '075-222-3699',
   'https://www.city.kyoto.lg.jp/gyozai/page/0000172958.html',
   '[municipal-tax-stage4 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。提出先FAQ本文に、同じ法人市民税担当への持参又は郵送が明記されています。郵送先は〒604-8571 京都府京都市中京区寺町通御池上る上本能寺前町488番地 京都市役所分庁舎地下1階 京都市市税事務所法人諸税室 法人市民税担当。窓口は分庁舎の地下1階で、市役所本庁舎や分庁舎1階の納税相談窓口とは別です。電話は法人市民税の075-222-3699で、償却資産（3170）や特別徴収（3658）の番号と混同しないでください。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage4 2026-12-07] 公式の法人市民税ページ・提出先FAQ・関連ページで担当・住所・電話・郵送先・持参又は郵送の受付を確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage4 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage4-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.kyoto.lg.jp/gyozai/page/0000172958.html","secondary_url":"https://www.city.kyoto.lg.jp/gyozai/page/0000268893.html","extra_urls":["https://www.city.kyoto.lg.jp/gyozai/page/0000194075.html"],"visit_address":"京都府京都市中京区寺町通御池上る上本能寺前町488番地（京都市役所分庁舎地下1階）","mail_address":"〒604-8571 京都府京都市中京区寺町通御池上る上本能寺前町488番地 京都市役所分庁舎地下1階 京都市市税事務所法人諸税室 法人市民税担当","floor_note":"法人市民税担当は分庁舎地下1階。市役所本庁舎や分庁舎1階の納税相談窓口と混同しない","phone_note":"電話3699は法人市民税担当。償却資産3170・特別徴収3658とは別","all_forms_checked":false}'::jsonb),
  ('大阪市', '27', '大阪市 船場法人市税事務所 法人市民税・事業所税グループ（船場センタービル3号館2階北側）', '541-8551',
   '大阪府大阪市中央区船場中央1丁目4番3号203（船場センタービル3号館2階北側）', '06-4705-2933',
   'https://www.city.osaka.lg.jp/zaisei/page/0000006614.html',
   '[municipal-tax-stage4 2026-12-07] 法人市民税申告の提出先（会社所在地に対する案内）。船場法人市税事務所は法人市民税を全市域で集約しています。郵送先は〒541-8551 大阪府大阪市中央区船場中央1丁目4番3号203 船場法人市税事務所 法人市民税・事業所税グループ。分室は法人市民税申告書・届出書の持参の受付のみ可能で、郵送と相談は主管窓口（船場法人市税事務所）へ。分室の所在地（大手前3-1-43 府新別館北館地下1階、540-0008）を郵送先にしません。電話は法人市民税の06-4705-2933で、事業所税（2934）・償却資産（2941）・管理・証明（2948）の番号とは別です。多拠点法人の申告義務は判定しません。',
   '[municipal-tax-stage4 2026-12-07] 公式の法人市民税ページと関連ページで担当・住所・電話・郵送先・全市域の集約・分室の持参受付のみを確認。一部項目のみの確認で、全様式の確認済みを意味しない。',
   '[municipal-tax-stage4 2026-12-07] 会社所在地の区コードから提出先を照合する検索単位（区ごとに別の申告書を作る意味ではない）。',
   '{"patch":"municipal-tax-stage4-20261207","procedure_id":65,"checked_on":"2026-12-07","checked_fields":["office_name","postal_code","address","phone","official_url","mail_address"],"primary_url":"https://www.city.osaka.lg.jp/zaisei/page/0000006614.html","secondary_url":"https://www.city.osaka.lg.jp/zaisei/page/0000259050.html","visit_address":"大阪府大阪市中央区船場中央1丁目4番3号203（船場センタービル3号館2階北側）","mail_address":"〒541-8551 大阪府大阪市中央区船場中央1丁目4番3号203 船場法人市税事務所 法人市民税・事業所税グループ","branch_room_visit_only":"分室（大手前3-1-43 府新別館北館地下1階、540-0008）は申告書・届出書の持参受付のみ。郵送・相談は主管窓口へ。郵送先にしない","scope_note":"船場法人市税事務所は法人市民税を全市域で集約","phone_note":"電話2933は法人市民税。事業所税2934・償却2941・管理証明2948とは別","all_forms_checked":false}'::jsonb);

CREATE TEMP TABLE _m4_wards (
  code  TEXT PRIMARY KEY,
  city  TEXT NOT NULL REFERENCES _m4_offices(city),
  ward  TEXT NOT NULL
) ON COMMIT DROP;

INSERT INTO _m4_wards VALUES
  ('231011','名古屋市','千種区'), ('231029','名古屋市','東区'), ('231037','名古屋市','北区'), ('231045','名古屋市','西区'),
  ('231053','名古屋市','中村区'), ('231061','名古屋市','中区'), ('231070','名古屋市','昭和区'), ('231088','名古屋市','瑞穂区'),
  ('231096','名古屋市','熱田区'), ('231100','名古屋市','中川区'), ('231118','名古屋市','港区'), ('231126','名古屋市','南区'),
  ('231134','名古屋市','守山区'), ('231142','名古屋市','緑区'), ('231151','名古屋市','名東区'), ('231169','名古屋市','天白区'),
  ('261017','京都市','北区'), ('261025','京都市','上京区'), ('261033','京都市','左京区'), ('261041','京都市','中京区'),
  ('261050','京都市','東山区'), ('261068','京都市','下京区'), ('261076','京都市','南区'), ('261084','京都市','右京区'),
  ('261092','京都市','伏見区'), ('261106','京都市','山科区'), ('261114','京都市','西京区'),
  ('271021','大阪市','都島区'), ('271039','大阪市','福島区'), ('271047','大阪市','此花区'), ('271063','大阪市','西区'),
  ('271071','大阪市','港区'), ('271080','大阪市','大正区'), ('271098','大阪市','天王寺区'), ('271110','大阪市','浪速区'),
  ('271136','大阪市','西淀川区'), ('271144','大阪市','東淀川区'), ('271152','大阪市','東成区'), ('271161','大阪市','生野区'),
  ('271179','大阪市','旭区'), ('271187','大阪市','城東区'), ('271195','大阪市','阿倍野区'), ('271209','大阪市','住吉区'),
  ('271217','大阪市','東住吉区'), ('271225','大阪市','西成区'), ('271233','大阪市','淀川区'), ('271241','大阪市','鶴見区'),
  ('271250','大阪市','住之江区'), ('271268','大阪市','平野区'), ('271276','大阪市','北区'), ('271284','大阪市','中央区');

DO $m4$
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
  -- 1. 51区が公開マスターに正規の都道府県（23/26/27）・名称で存在すること（市ごとの区コード一覧そのもので照合）
  SELECT count(*) INTO n_ok
  FROM _m4_wards w
  JOIN _m4_offices o ON o.city = w.city
  JOIN municipalities m ON m.code = w.code
  JOIN prefectures p ON p.id = m.prefecture_id
  WHERE p.code = o.pref_code AND m.name = w.city || w.ward;
  IF n_ok <> 51 OR (SELECT count(DISTINCT code) FROM _m4_wards) <> 51 THEN
    RAISE EXCEPTION 'municipal-tax-stage4: 51区の公開マスター照合が一致しません（一致%件）。中止します。', n_ok;
  END IF;

  -- 2. procedure 65 が想定どおり、有効な規則が1件も無いこと（読み取りのみ）
  SELECT count(*) INTO n_ok FROM procedures p
  WHERE p.id = 65 AND p.code = 'MUNICIPAL_RESIDENT_TAX_RETURN' AND p.name = '法人市民税申告' AND p.office_type = 'municipal_tax';
  IF n_ok <> 1 THEN
    RAISE EXCEPTION 'municipal-tax-stage4: procedure 65 が想定（MUNICIPAL_RESIDENT_TAX_RETURN/法人市民税申告/municipal_tax）と異なります。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM procedure_submission_rules r WHERE r.procedure_id = 65 AND r.is_active;
  IF n_ok <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage4: procedure 65 に想定外の有効な規則が%件あります（0件が想定）。中止します。', n_ok;
  END IF;

  -- 3. 愛知県・京都府・大阪府全体、または全国範囲の法人市民税の代替管轄が無いこと（あると区の管轄解決が曖昧になるため拒否）
  SELECT count(*) INTO n_alt FROM submission_jurisdictions j
  LEFT JOIN prefectures p ON p.id = j.prefecture_scope_id
  WHERE j.office_category = 'municipal_tax' AND (j.scope_type = 'national' OR (j.scope_type = 'prefecture' AND p.code IN ('23', '26', '27')));
  IF n_alt <> 0 THEN
    RAISE EXCEPTION 'municipal-tax-stage4: 愛知県・京都府・大阪府全体または全国範囲の法人市民税の管轄が%件あります（0件が想定）。中止します。', n_alt;
  END IF;

  -- 4. 現在の状態の判定
  SELECT count(*) INTO n_off FROM submission_offices so
  WHERE so.office_category = 'municipal_tax'
    AND (so.name IN (SELECT office_name FROM _m4_offices) OR so.organization_name IN (SELECT city FROM _m4_offices));
  SELECT count(*) INTO n_jur FROM submission_jurisdictions j
  JOIN municipalities m ON m.id = j.municipality_scope_id
  WHERE j.office_category = 'municipal_tax' AND m.code IN (SELECT code FROM _m4_wards);

  IF n_off > 0 OR n_jur > 0 THEN
    -- 既に何かある。完全な最終状態（マーカー付き・全項目一致）のときだけno-op、それ以外は拒否。
    SELECT count(*) INTO n_off_exact
    FROM _m4_offices o JOIN submission_offices so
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
    WHERE s.office_id IN (SELECT so.id FROM submission_offices so JOIN _m4_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);
    SELECT count(*) INTO n_src_exact
    FROM _m4_offices o
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN office_sources s ON s.office_id = so.id
    WHERE s.source_type = 'municipal_government' AND s.publisher_name = o.city
      AND s.source_url IS NOT DISTINCT FROM o.official_url AND s.retrieved_at = DATE '2026-12-07'
      AND s.verification_method = 'official_page_check' AND s.verified_by IS NULL
      AND s.status = 'active' AND s.is_current AND s.snapshot = o.snapshot AND s.notes IS NOT DISTINCT FROM o.source_notes;

    -- 3窓口に紐づく管轄は区分・範囲を問わず全件が対象51件であること（余分な紐づけを拒否）
    SELECT count(*) INTO n_jur_off FROM submission_jurisdictions j
    WHERE j.office_id IN (SELECT so.id FROM submission_offices so JOIN _m4_offices o
                           ON so.office_category = 'municipal_tax' AND so.name = o.office_name);

    SELECT count(*) INTO n_jur_exact
    FROM _m4_wards w
    JOIN _m4_offices o ON o.city = w.city
    JOIN municipalities m ON m.code = w.code
    JOIN submission_offices so ON so.office_category = 'municipal_tax' AND so.name = o.office_name
    JOIN submission_jurisdictions j ON j.municipality_scope_id = m.id AND j.office_category = 'municipal_tax'
    WHERE j.office_id = so.id AND j.scope_type = 'municipality' AND j.prefecture_scope_id IS NULL
      AND j.is_primary AND j.priority = 0 AND j.effective_from = DATE '2026-12-07' AND j.effective_to IS NULL AND j.notes IS NOT DISTINCT FROM o.juris_notes;

    IF n_off = 3 AND n_off_exact = 3 AND n_src_all = 3 AND n_src_exact = 3 AND n_jur = 51 AND n_jur_exact = 51 AND n_jur_off = 51 THEN
      RAISE NOTICE 'municipal-tax-stage4: 既に完全に適用済みです（3/3/51）。何もしません（no-op）。';
      RETURN;
    END IF;
    RAISE EXCEPTION 'municipal-tax-stage4: 同じ市・同じ区分の窓口または管轄が既に存在し、完全な適用済み状態ではありません（窓口%件/一致%、情報源%件/一致%、管轄%件/一致%/窓口に紐づく全管轄%件）。上書きせず中止します。',
      n_off, n_off_exact, n_src_all, n_src_exact, n_jur, n_jur_exact, n_jur_off;
  END IF;

  -- 5. 初回の追加。事前件数と既存行の指紋を控える。
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_off, h_off FROM submission_offices t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_src, h_src FROM office_sources t;
  SELECT count(*), coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') INTO b_jur, h_jur FROM submission_jurisdictions t;

  FOR c IN SELECT * FROM _m4_offices ORDER BY city LOOP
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
    FROM _m4_wards w JOIN municipalities m ON m.code = w.code
    WHERE w.city = c.city;
  END LOOP;

  -- 6. 追加後の確認（+3/+3/+51、現行情報源3、既存行は不変）
  SELECT count(*) INTO a_off FROM submission_offices;
  SELECT count(*) INTO a_src FROM office_sources;
  SELECT count(*) INTO a_jur FROM submission_jurisdictions;
  IF a_off <> b_off + 3 OR a_src <> b_src + 3 OR a_jur <> b_jur + 51 THEN
    RAISE EXCEPTION 'municipal-tax-stage4: 追加件数が想定（+3/+3/+51）と異なります（%/%/%）。', a_off - b_off, a_src - b_src, a_jur - b_jur;
  END IF;
  IF (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_offices t
        WHERE t.id NOT IN (SELECT so.id FROM submission_offices so JOIN _m4_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_off
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM office_sources t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m4_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_src
     OR (SELECT coalesce(md5(string_agg(to_jsonb(t)::text, '|' ORDER BY t.id)), '') FROM submission_jurisdictions t
        WHERE t.office_id NOT IN (SELECT so.id FROM submission_offices so JOIN _m4_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name)) <> h_jur THEN
    RAISE EXCEPTION 'municipal-tax-stage4: 既存行が変化しています。中止します。';
  END IF;
  SELECT count(*) INTO n_ok FROM office_sources s JOIN submission_offices so ON so.id = s.office_id
  JOIN _m4_offices o ON so.office_category = 'municipal_tax' AND so.name = o.office_name
  WHERE s.is_current AND s.status = 'active';
  IF n_ok <> 3 THEN
    RAISE EXCEPTION 'municipal-tax-stage4: 現行の情報源が3件ではありません（%件）。', n_ok;
  END IF;
  RAISE NOTICE 'municipal-tax-stage4: 追加完了（窓口+3 / 情報源+3 / 管轄+51）。';
END
$m4$;

COMMIT;
