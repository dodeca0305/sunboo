# 法人市民税申告（procedure 65）第3弾：新潟市・静岡市・浜松市の提出先（2026-12-07）

## 範囲
- 法人市民税申告 procedure 65 のみ。会社所在地に対する提出先の案内で、多拠点法人の申告義務は判定しない。
- 年度・税率・期限・申告義務・様式は変更しない。66/67/71、既存9対象、他市は不変。resolver/UI/スキーマ/権限/規則の変更なし。
- 静岡市と浜松市の区コードは先頭3桁が221で重なる。接頭辞ではなく市ごとの正確な区コード一覧（新潟8／静岡3／浜松3＝14）で区別する。
- 管轄14行は会社所在地の区コードから提出先を照合する検索単位。「区ごとに別々の法人申告書を作る」という意味ではない。
- 浜松市は2024年再編後の現行3区のみ。旧7区のコードは対象外。

## 区コードと区名（公開マスター2026-12-07の読み取り結果。Codex独立確認）
- 新潟市（県15）: 151017北／151025東／151033中央／151041江南／151050秋葉／151068南／151076西／151084西蒲。
- 静岡市（県22）: 221015葵／221023駿河／221031清水。
- 浜松市（県22）: 221384中央／221392浜名／221406天竜。
- 名称は「市名＋区名」（例: 新潟市北区）で照合する。

## 提出先（公式ページ確認 2026-12-07、Codex提示）
| 市 | 提出先 | 来庁所在地 | 電話 | 公式URL |
|---|---|---|---|---|
| 新潟市 8区 | 財務部 市民税課 法人・諸税係（古町ルフル3階） | 〒951-8554 中央区古町通7番町1010番地 | 025-226-2249 | [法人市民税](https://www.city.niigata.lg.jp/kurashi/zei/shinkoku_todokede/hojinshiminzei.html) / [e-NIIGATA](https://lgpos.task-asp.net/cu/151009/ea/residents/procedures/apply/2d923400-cdd8-4a75-80f2-b967e6d24536/start) / [組織](https://www.city.niigata.lg.jp/shisei/soshiki/soshikiinfo/zaimu/shiminzei.html) |
| 静岡市 3区 | 財政局 税務部 市民税課 法人課税係（静岡庁舎新館2階） | 〒420-8602 葵区追手町5番1号 | 054-221-1039 | [申請案内](https://www.city.shizuoka.lg.jp/shinsei/s8374/p1929.html) / [関連](https://www.city.shizuoka.lg.jp/s8374/s000513.html) |
| 浜松市 3区 | 財務部 市民税課 法人・事業所税グループ（元目分庁舎1階） | 〒430-0948 中央区元目町120番地の1 | 053-457-2152 | [窓口一覧](https://www.city.hamamatsu.shizuoka.jp/zei-soumu/zei/yellowpage.html) / [市民税](https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/info.html) / [組織](https://www.city.hamamatsu.shizuoka.jp/koho2/sosiki/city-office003.html) / [法人FAQ](https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/qahoujin.html) / [区再編](https://www.city.hamamatsu.shizuoka.jp/shiminze/zei/ku_saihen.html) |

- 新潟: 公式本文に持参・郵送・eLTAXの記載。中央区を除く各区役所の区民生活課も持参受付。中央区の窓口サービス課が受付するとは記録しない。e-NIIGATAは市がリンクする手続き案内で、e-NIIGATAで申告を送信できるとは主張しない（電子申告はeLTAXの案内）。
- 静岡: 郵送・持参は静岡庁舎新館2階。清水市税事務所市民税係（清水区旭町6番8号 清水庁舎2階）は持参のみで、郵送先にしない。
- 浜松: 窓口は元目分庁舎1階（市公式の窓口一覧）。電話2152は窓口問い合わせ表、郵便番号と住所は組織案内で確認。複数区でも申告書は1通、eLTAXは区でなく浜松市を選択（FAQ・区再編Q7）。
- email/fax/business_hours/e_filing/downloadはNULL。全様式・全項目の確認済みを意味しない（all_forms_checked:false）。

## 浜松市の郵送先は未確認
- 法人申告の専用案内で郵送先を確認できていない。`mail_address`はNULL、`checked_fields`にも含めない。notesは「郵送前に担当へ確認」と明示。
- 来庁先（元目分庁舎1階、確認済み）と未確認の郵送先を区別する。特別徴収グループの郵送先、代表電話2144、資産2156、3階は流用しない。
- 確認できた時点で別途データ追加が必要（本件では郵送先を推測・作成しない）。

## 実装
- `scripts/sql/20261207-municipal-tax-stage3.sql`: INSERT専用の手動レビュー用SQL（本番未承認・未実行）。窓口3/情報源3/管轄14（municipal_tax）。UPDATE/DELETE/永続DDL/GRANT/RLS/規則追加なし。
  現状の表明: 14区の都道府県（15/22）・正式名称一致、procedure 65のcode/name/office_type、有効規則0件、新潟県・静岡県全体・全国の法人市民税管轄0件。完全適用済み（3/3/14）はno-op、部分・改変・余分・衝突は例外で全体ロールバック。既存行は指紋で不変を確認。
- `src/lib/submissionDirectoryCutover/decision.ts`: `PHASE5_2_CUTOVER_TARGETS` に新潟・静岡・浜松を65のみで追加（既存9対象は不変、合計12）。
- 検証: `scripts/validate-municipal-tax-stage3.mjs`（ローカルPGlite・合成データのみ）。実SQL適用→全14行の解決→状態/検証→cutover/統合→`buildRoadmapSubmissionInfo`の窓口名・URL、3市の相互混入なし、浜松の郵送先null・チェック項目除外・改変の拒否を確認。

## 未確認・制限
- 本番に接続していない。SQLの本番実行は未承認・未実施。
- 実Postgresの同時トランザクション、本番権限・PostgREST経由の読み取りは未検証。実ブラウザでの表示は未確認。
- 浜松市の郵送先、および3市の全様式・全項目は未確認。
