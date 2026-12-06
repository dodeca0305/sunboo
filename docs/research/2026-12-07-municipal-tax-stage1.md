# 法人市民税申告（procedure 65）第1弾：仙台市・さいたま市・千葉市の提出先（2026-12-07）

## 範囲
- 法人市民税申告 procedure 65 のみ。会社所在地に対する提出先の案内で、多拠点法人の全申告義務は判定しない。
- 年度・税率・期限・申告義務は変更しない。償却資産66、給与67、71、既存3市（札幌・福岡・北九州）、その他地域は不変。
- 管轄21行は会社所在地の区コードから提出先を照合する検索単位。「区ごとに別々の法人申告書を作る」という意味ではない。

## 提出先（公式HTML確認 2026-12-07、Codex提示の候補）
| 市（区コード） | 提出先 | 来庁所在地 | 電話 | 主URL / 補助URL |
|---|---|---|---|---|
| 仙台市 5区 | 財政局 市民税企画課 法人課税係（窓口：北庁舎4階） | 980-8671 青葉区二日町1番1号（北庁舎4階） | 022-214-1101 | todokede.html / soshiki/024/033.html |
| さいたま市 10区 | 財政局 北部市税事務所 法人課税課 法人・諸税係（大宮区役所5階） | 330-8501 大宮区吉敷町1丁目124番地1 | 048-646-3272 | p002998.html / p068809.html |
| 千葉市 6区 | 東部市税事務所 法人課 法人班（若葉区役所内） | 264-8582 若葉区桜木北2丁目1番1号 | 043-233-8142 | houjinshiminzeishinkokusyo.html / houjinshiminzeiq-a.html |

- 仙台: addressは来庁先。郵送先は別（〒980-8671 青葉区国分町3丁目7番1号 市民税企画課）でnotesとsource snapshotに記載。区役所・総合支所は受付なし。電話は組織案内の直通1101（申告案内ページ末尾の課の番号1102とは区別）。
- さいたま: 償却資産担当の南部市税事務所とは別。3272は法人・諸税係、3271は特別徴収係。受付時間は令和9年1月4日変更のため、最新の公式案内を確認（business_hoursはNULL）。
- 千葉: 持参は西部市税事務所市民税課・市税出張所でも可。市民センター・連絡所は受付なし。8142は法人班、8146は償却資産班。
- email/fax/business_hours/e_filing/downloadは今回の登録対象外としてNULL。全様式・全項目の確認済みを意味しない。

## 実装
- `scripts/sql/20261207-municipal-tax-stage1.sql`: INSERT専用の手動レビュー用SQL（本番未承認・未実行）。submission_offices 3 / office_sources 3 / submission_jurisdictions 21（office_category='municipal_tax'）。
  UPDATE/DELETE/永続DDL/GRANT/RLS/規則追加なし。procedure 65の code/name/office_type と有効規則0件を表明。完全適用済みは3/3/21でno-op、部分・不一致・余分・衝突は例外で全体ロールバック。
- 規則は追加しない。procedure 65は明示ルールなしのまま既存の `procedures.office_type` フォールバックで解決される。
- `src/lib/submissionDirectoryCutover/decision.ts`: `PHASE5_2_CUTOVER_TARGETS` に新3市21区×65のみ追加。既存3市の定義、resolver、orchestrator、リンク安全、画面は変更なし。
- 検証: `node scripts/validate-municipal-tax-stage1.mjs`（ローカルPGlite・合成データのみ）。

## 未確認・制限
- Codexが承認済み公開マスターを2026-12-07に読み取り、21区の地理・各主管轄0件・対象3県/全国の代替管轄0件・procedure65のoffice_type=municipal_tax/明示規則0件を確認。Claude実装担当は本番に接続していない。SQLの表明を本番で実行する工程は未承認・未実施。
- 実Postgresでの同時トランザクション、本番権限・PostgREST経由の読み取りは未検証。
- 画面での実表示（実ブラウザ）は未確認。UIアダプタまでは純粋関数で確認。

## 公式出典

- 仙台：[提出先・郵送先](https://www.city.sendai.jp/hojinkaze/kurashi/tetsuzuki/zekin/hojin/todokede.html)／[担当係の直通](https://www.city.sendai.jp/soshikikanri/shise/gaiyo/soshiki/024/033.html)
- さいたま：[提出先](https://www.city.saitama.lg.jp/005/004/002/p002998.html)／[法人課税課](https://www.city.saitama.lg.jp/006/015/038/005/p068809.html)
- 千葉：[申告書と提出先](https://www.city.chiba.jp/zaiseikyoku/zeimu/kazeikanri/houjinshiminzeishinkokusyo.html)／[持参先等のFAQ](https://www.city.chiba.jp/zaiseikyoku/zeimu/tobushizei/hojin/houjinshiminzeiq-a.html)
