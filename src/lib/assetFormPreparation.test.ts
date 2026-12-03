import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSET_CITY_GROUPS, lookupAssetSubmissionDestination } from './assetSubmissionDestination.ts';

// R9手引に基づく年度案内を出す9市（札幌・京都・新潟＋2026-12-03確認の6市）。
const R9_CITIES = ['札幌市', '京都市', '新潟市', '北九州市', '千葉市', '静岡市', '名古屋市', '大阪市', '堺市'];

test('確認済み17市の全区だけに利用条件を出し、残る市へ代用しない', () => {
  const cities = ['福岡市', '北九州市', 'さいたま市', '千葉市', '静岡市', '浜松市', '名古屋市', '京都市', '大阪市', '神戸市', '札幌市', '川崎市', '相模原市', '新潟市', '堺市', '広島市', '熊本市'];
  let covered = 0;
  for (const group of ASSET_CITY_GROUPS) for (const ward of group.wards) {
    const d = lookupAssetSubmissionDestination(ward.code)!;
    assert.equal(Boolean(d.formPreparation), cities.includes(group.cityLabel), group.cityLabel);
    if (!d.formPreparation) continue;
    covered++;
    assert.match(d.formPreparation.sourceUrl, /^https:\/\/www\.city\.[^/]+\/.+\.pdf$/);
    assert.match(d.formPreparation.sourcePages, /ページ/);
    if (group.cityLabel === '大阪市') assert.match(d.formNotice!.text, /令和9年度は、市が現在掲載している申告用紙を使います/);
    else if (group.cityLabel === '新潟市') assert.equal(d.formNotice!.text, '令和9年度の手引を確認できます。申告用紙は市の案内から入手してください（2026/12/03確認）。');
    else if (R9_CITIES.includes(group.cityLabel)) assert.match(d.formNotice!.text, /令和9年度の手引.*申告用紙を確認できます/);
    else assert.match(d.formNotice!.text, /令和9年度に使えるか確認中/);
    assert.doesNotMatch(JSON.stringify(d.formPreparation), /令和9年度.*使えます|提出準備完了/);
  }
  assert.equal(covered, 144);
  assert.equal(lookupAssetSubmissionDestination('other'), null);
});

test('郵送の同封条件と電子申告の例外を残す', () => {
  const nagoya = lookupAssetSubmissionDestination('231011')!.formPreparation!;
  assert.match(nagoya.items.join(''), /二次元コードがある場合.*同封.*電子申告では同封不要/);
  const saitama = lookupAssetSubmissionDestination('111015')!.formPreparation!;
  assert.match(saitama.items.join(''), /電算申告の独自用紙.*未記入の申告書も添付/);
  const sapporo = lookupAssetSubmissionDestination('011011')!.formPreparation!;
  assert.match(sapporo.scope, /電算処理.*全資産/);
  assert.match(sapporo.items.join(''), /お持ちの種類別明細書も一緒に/);
});

test('コードの違いと独自用紙の方法の制約を残す', () => {
  assert.match(lookupAssetSubmissionDestination('281018')!.formPreparation!.scope, /電算処理.*全資産/);
  assert.match(lookupAssetSubmissionDestination('281018')!.formPreparation!.items.join(''), /13桁/);
  assert.match(lookupAssetSubmissionDestination('121011')!.formPreparation!.items.join(''), /11桁/);
  assert.match(lookupAssetSubmissionDestination('221015')!.formPreparation!.items.join(''), /整理番号/);
  assert.match(lookupAssetSubmissionDestination('261017')!.formPreparation!.items.join(''), /納税者コード/);
});

test('残り6市は必須とお願いを分け、独自用紙の許可を一般化しない', () => {
  const get = (code: string) => lookupAssetSubmissionDestination(code)!.formPreparation!;
  assert.match(get('141313').items.join(''), /所有者コード.*11桁/);
  assert.match(get('141518').items.join(''), /所在区.*所有者コード/);
  assert.match(get('151017').items.join(''), /提出できれば.*修正申告用/);
  assert.match(get('271411').items.join(''), /電算申告で特例・非課税.*可能な限り/);
  for (const code of ['151017', '271411', '341011']) {
    assert.doesNotMatch(get(code).items.join(''), /独自用紙.*使えます|私製.*使用可/);
    // 堺・新潟は2026-12-03にR9手引で再確認（条件文は不変）。
    assert.equal(get(code).checkedOn, code === '341011' ? '2026/11/27' : '2026/12/03');
  }
});

test('熊本の既知のR9控え返送廃止を、用紙の利用可否と区別する', () => {
  const d = lookupAssetSubmissionDestination('431010')!;
  assert.match(d.formPreparation!.items.join(''), /紙申告.*市から届いた申告書も必ず添付/);
  assert.match(d.formPreparation!.items.join(''), /令和9年1月受付分.*押印・返送.*廃止/);
  assert.match(d.formPreparation!.items.join(''), /令和9年度に使えるかは別途確認中/);
  assert.ok(d.formPreparation!.sourceLinks!.some(s => s.url === 'https://www.city.kumamoto.jp/kiji00364398/index.html'));
});

test('広島の分割手引は複数の根拠へ案内し、同じPDFを重複表示しない', () => {
  const d = lookupAssetSubmissionDestination('341011')!.formPreparation!;
  assert.equal(d.sourceLinks!.length, 5);
  assert.equal(new Set(d.sourceLinks!.map(s => s.url)).size, 5);
  for (const suffix of ['256152.pdf', '256153.pdf', '256154.pdf', '256155.pdf'])
    assert.ok(d.sourceLinks!.some(s => s.url.endsWith(suffix)), suffix);
  assert.match(d.items.join(''), /短縮・増加償却.*写し/);
});


test('R9手引の年度案内は9市92区だけ、残る市へ確認済みを広げない', () => {
  let confirmed = 0;
  let kyoto = 0;
  let r9 = 0;
  let pendingPrep = 0;
  for (const group of ASSET_CITY_GROUPS) for (const ward of group.wards) {
    const d = lookupAssetSubmissionDestination(ward.code)!;
    if (group.cityLabel === '札幌市') {
      confirmed++;
      assert.match(d.formNotice!.text, /令和9年度の手引.*2026\/11\/27確認/);
      assert.equal(d.formPreparation!.sourceUrl, 'https://www.city.sapporo.jp/documents/114194/09_shokyaku_tebiki.pdf');
      assert.match(d.formPreparation!.yearNotice!, /令和9年度の手引に基づく/);
      assert.equal(d.formPreparation!.checkedOn, '2026/11/27');
      assert.match(d.formPreparation!.items.join(''), /全項目.*毎年.*全資産.*市の申告書.*種類別明細書/);
      assert.match(d.formPreparation!.items.join(''), /協力/);
      assert.doesNotMatch(JSON.stringify(d), /旧用紙.*使えます|提出準備完了/);
    } else if (group.cityLabel === '京都市') {
      kyoto++;
      assert.equal(d.formNotice!.text, '令和9年度の手引と、市が掲載している申告用紙を確認できます（2026/11/28確認）。');
      assert.equal(d.formNotice!.url, 'https://www.city.kyoto.lg.jp/gyozai/page/0000052941.html');
      assert.equal(d.formNotice!.url, d.officialUrl);
      // 既存2条件はそのまま。出典・確認日・年度案内だけをR9へ切り替える。
      assert.deepEqual({ ...d.formPreparation! }, {
        scope: '独自に作った用紙を使う場合',
        items: [
          '手引の17・19・21ページの様式どおりに作成します。',
          '市から申告書が届いている場合は、納税者コード確認のため、その申告書も一緒に提出します。',
        ],
        sourceUrl: 'https://www.city.kyoto.lg.jp/gyozai/cmsfiles/contents/0000052/52941/09tebiki02.pdf',
        sourcePages: '12ページ',
        checkedOn: '2026/11/28',
        yearNotice: '令和9年度の手引に基づく案内です。',
      });
      // 掲載中の用紙と任意の旧用紙を区別し、旧用紙の一般的な利用可を示さない。
      assert.doesNotMatch(JSON.stringify(d), /R8tebiki|令和8年度|旧用紙|以前の用紙|どの用紙でも|使えます|提出準備完了|確認中/);
    } else if (R9_CITIES.includes(group.cityLabel)) {
      assert.equal(d.formPreparation!.yearNotice, '令和9年度の手引に基づく案内です。', group.cityLabel);
      assert.equal(d.formPreparation!.checkedOn, '2026/12/03', group.cityLabel);
    } else if (d.formPreparation) {
      assert.equal(d.formPreparation.yearNotice, undefined, group.cityLabel);
    }
    if (d.formPreparation?.yearNotice) r9++;
    else if (d.formPreparation) pendingPrep++;
    if (group.cityLabel !== '京都市') assert.doesNotMatch(JSON.stringify(d), /09tebiki02|2026\/11\/28/, group.cityLabel);
    if (!R9_CITIES.includes(group.cityLabel)) assert.doesNotMatch(JSON.stringify(d), /2026\/12\/03/, group.cityLabel);
  }
  assert.equal(confirmed, 10);
  assert.equal(kyoto, 11);
  // 札幌10＋京都11＋新潟8＋6市63＝92区、条件のある残り8市＝52区（合計144区）。
  assert.equal(r9, 92);
  assert.equal(pendingPrep, 52);
});

test('新潟8区：既存4条件は不変で、R9手引・用紙入手先・確認日だけを案内する', () => {
  const WARDS = ['151017', '151025', '151033', '151041', '151050', '151068', '151076', '151084'];
  const items = [
    '一般方式の初回は申告書と全資産の明細を用意し、翌年以降は増減・訂正に応じた明細を用意します。',
    '電算申告は評価額等を計算し、毎年、申告書と全資産明細を用意します。増減明細も提出できれば添付します。',
    '特例の初回申告は、特例適用申告書と必要な添付書類を用意します。',
    '控えのコピーが使える案内は修正申告用です。翌年度の申告に使えるという意味ではありません。',
  ];
  const pdf = 'https://www.city.niigata.lg.jp/kurashi/zei/siraberu/koteishisan/sinkoku.files/2027TEBIKIZENTAI.pdf.pdf';
  for (const code of WARDS) {
    const d = lookupAssetSubmissionDestination(code)!;
    assert.deepEqual(d.formNotice, {
      text: '令和9年度の手引を確認できます。申告用紙は市の案内から入手してください（2026/12/03確認）。',
      actionLabel: '様式と記入方法を確認',
      url: 'https://www.city.niigata.lg.jp/kurashi/zei/siraberu/koteishisan/sinkoku.html',
    }, code);
    assert.deepEqual(d.formPreparation, {
      scope: '一般方式・電算処理方式で用意する書類',
      items,
      sourceUrl: pdf,
      sourcePages: '10・11・18・22ページ',
      checkedOn: '2026/12/03',
      sourceLinks: [{ label: '令和9年度手引 10・11・18・22ページ（PDF・別タブ）', url: pdf }],
      yearNotice: '令和9年度の手引に基づく案内です。',
    }, code);
    assert.doesNotMatch(JSON.stringify({ n: d.formNotice, p: d.formPreparation }), /確認中|年度欄は空欄|2026TEBIKI|令和8|旧用紙|以前の用紙|どの用紙でも|使えます|提出準備完了|Excel|農業/, code);
  }
});
