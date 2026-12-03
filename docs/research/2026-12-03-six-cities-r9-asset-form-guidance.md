# 償却資産：6市63区の令和9年度 用紙案内（2026-12-03確認）

対象：北九州市7・千葉市6・静岡市3・名古屋市16・大阪市24・堺市7＝63区。基点 main 13baeab。
根拠：公式PDF/公式ページを2026-12-03に確認（プレビュー画像は outputs/2026-12-03-r9-remaining17/previews）。
レビュー済み更新案：outputs/2026-12-03-r9-remaining17/SUNBOO_6市の令和9年度案内_更新案.json。

## 出典（条件の印刷ページ／PDFの枚目）

| 市 | 用紙案内URL（formNotice） | R9手引PDF | 条件ページ |
|---|---|---|---|
| 北九州市 | https://www.city.kitakyushu.lg.jp/contents/division260list.html | https://www.city.kitakyushu.lg.jp/files/000820838.pdf | 9（PDF11） |
| 千葉市 | https://www.city.chiba.jp/zaiseikyoku/zeimu/tobushizei/hojin/syoukyakushisan.html | https://www.city.chiba.jp/zaiseikyoku/zeimu/tobushizei/hojin/documents/r9syoukyakusisanntebiki.pdf | 7（PDF8） |
| 静岡市 | https://www.city.shizuoka.lg.jp/shinsei/s5724/p2536.html | https://www.city.shizuoka.lg.jp/documents/49644/reiwa9tebiki.pdf | 13～14（PDF15～16） |
| 名古屋市 | https://www.city.nagoya.jp/kurashi/zeikin/1037356/1011931/1011953/1011956.html | https://www.city.nagoya.jp/_res/projects/default_project/_page_/001/011/956/r9sinnkokunotebiki.pdf | 11（PDF11） |
| 大阪市 | https://www.city.osaka.lg.jp/zaisei/page/0000006293.html | https://www.city.osaka.lg.jp/zaisei/cmsfiles/contents/0000004/4501/R9shinkokunotebiki.pdf | 7～8（PDF8～9） |
| 堺市 | https://www.city.sakai.lg.jp/benri/download/download_shimin/mokuteki/kurashi/zeikin/koteishisan/syoukyakushishanshinkoku.html | https://www.city.sakai.lg.jp/benri/download/download_shimin/mokuteki/kurashi/zeikin/koteishisan/syoukyakushishanshinkoku.files/r9shinkokutebiki.pdf | 10～11（PDF12～13） |

## 反映内容

- 6市の formNotice 文言を R9（2026/12/03確認）へ。URLは既存と同じ。
- 既存5市（北九州・千葉・静岡・名古屋・堺）は scope/items をバイト一致で維持し、出典PDF・確認日・年度案内だけ更新（堺は sourcePages 表記と sourceLinks のURLも）。
- 大阪市は条件3項目を新規追加：ハガキ添付、A4横の第26号様式の必要項目・全資産明細、手引8ページの条件付き書類。
- 千葉の発送変更（mailingNotice）は2区分・出典・日付を維持し、caveat だけを用紙案内へ誘導する文に変更。
- 窓口171区の値・note・sourceCheckedOn、税務判定・期限、他14市108区の出力は不変（基点ハッシュで試験）。札幌・京都のR9案内も不変。

## 制約・未確認

- 「市が現在掲載している用紙」と条件を満たす独自用紙の案内であり、手元の旧用紙を一律に使えるとはしない。
- Excelの年度欄・セル・数式・印刷は未検証。千葉の現掲載Excelはファイル名に r8 を含むが、ファイル名を年度の根拠にしない。
- 大阪のR10以降の様式変更予告は別件。今回R10へは適用しない。税額・免税点・期限・DB・本番は対象外。

## 実装前の訂正

- 更新案JSONの条件抽出を実装前に修正済み：既存条件は ASSET_CITY_GROUPS.destination ではなく lookupAssetSubmissionDestination の結果（条件はlookupで付与）から取得して照合。以前の案に混入していた大阪用の共通条件はアプリへ適用していない。
