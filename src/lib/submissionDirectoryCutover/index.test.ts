import test from 'node:test';
import assert from 'node:assert/strict';

import { shouldUseCutoverResult, mergeOfficeOverlay, PHASE5_2_CUTOVER_TARGETS } from './decision.ts';
import type { PublicOfficeView, ResolutionStatus } from '../submissionDirectory/index.ts';

// ── Submission Directory Cutover のユニットテスト（Phase5-2）───────────────
// DBに一切接続しない。shouldUseCutoverResult（対象判定＋resolved判定）・mergeOfficeOverlay
// （非破壊的な重ね合わせ）という2つの純粋関数のみを検証する。
// 実行: `node --test src/lib/submissionDirectoryCutover/index.test.ts`
// （既存 resolve.test.ts / submissionDirectoryAdapter/index.test.ts と同じ運用、
// Node 24のネイティブTypeScript実行、追加パッケージ不要）。

const MUNICIPAL_RESIDENT_TAX_RETURN_ID = 65;
const DEPRECIABLE_ASSET_TAX_RETURN_ID = 66;
const SALARY_PAYMENT_REPORT_ID = 67;

function shouldUse(municipalityCode: string | null, procedureId: number, status: ResolutionStatus): boolean {
  return shouldUseCutoverResult({ municipalityCode, procedureId, status });
}

test('1. 札幌市中央区 × 法人市民税申告 + resolved → 新結果採用', () => {
  assert.equal(shouldUse('011011', MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true);
});

test('2. 札幌市清田区 × 償却資産申告 + resolved → 新結果採用', () => {
  assert.equal(shouldUse('011100', DEPRECIABLE_ASSET_TAX_RETURN_ID, 'resolved'), true);
});

test('3. 福岡市中央区 × 法人市民税申告 + resolved → 新結果採用', () => {
  assert.equal(shouldUse('401331', MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true);
});

test('4. 北九州市門司区 × 法人市民税申告 + resolved → 新結果採用', () => {
  assert.equal(shouldUse('401013', MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true);
});

test('5. 北九州市門司区 × 償却資産申告 + not_supported → 旧結果維持（対象外の組み合わせ、かつresolvedでもない）', () => {
  assert.equal(shouldUse('401013', DEPRECIABLE_ASSET_TAX_RETURN_ID, 'not_supported'), false);
});

test('6. 給与支払報告書 + requires_employee_address → 旧結果維持（procedureId自体が対象外）', () => {
  assert.equal(shouldUse('011011', SALARY_PAYMENT_REPORT_ID, 'requires_employee_address'), false);
});

test('7. 未対応自治体 + resolved相当入力でも対象外 → 旧結果維持（municipalityCode自体が対象外、statusがresolvedでも採用しない）', () => {
  assert.equal(shouldUse('999999', MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false);
});

test('8. 対象自治体 × 対象手続き + insufficient_profile → 旧結果維持（対象だがresolvedではない）', () => {
  assert.equal(shouldUse('011011', MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'insufficient_profile'), false);
});

// municipalityCode が null（会社プロフィール未確定）の場合も必ずfalse
test('9. municipalityCode=null + resolved相当入力でも対象外 → 旧結果維持', () => {
  assert.equal(shouldUse(null, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false);
});

// ── mergeOfficeOverlay: 非破壊的な重ね合わせ ──────────────────────────────

function office(partial: Partial<PublicOfficeView> & Pick<PublicOfficeView, 'name'>): PublicOfficeView {
  return {
    officeCategory: 'municipal_tax',
    organizationName: null,
    address: null,
    phone: null,
    officialUrl: null,
    websiteUrl: null,
    mapUrl: null,
    fallbackUrl: null,
    ...partial,
  };
}

test('mergeOfficeOverlay: 新Resolverの値が揃っている場合、officialUrl等はすべて新値を採用する', () => {
  const oldOffice = {
    name: '旧窓口名',
    official_url: 'https://old.example.com',
    website_url: 'https://old-website.example.com',
    map_url: 'https://old-map.example.com',
    fallback_url: 'https://old-fallback.example.com',
    official_url_status: 'ok' as const,
  };
  const newOffice = office({
    name: '新窓口名',
    officialUrl: 'https://new.example.com',
    websiteUrl: 'https://new-website.example.com',
    mapUrl: 'https://new-map.example.com',
    fallbackUrl: 'https://new-fallback.example.com',
  });

  const merged = mergeOfficeOverlay(oldOffice, newOffice, 'verified');

  assert.equal(merged.name, '新窓口名');
  assert.equal(merged.official_url, 'https://new.example.com');
  assert.equal(merged.website_url, 'https://new-website.example.com');
  assert.equal(merged.map_url, 'https://new-map.example.com');
  assert.equal(merged.fallback_url, 'https://new-fallback.example.com');
  assert.equal(merged.official_url_status, 'ok');
});

test('mergeOfficeOverlay: 新Resolverにofficial_url等が無い場合、旧値を消さずに維持する', () => {
  const oldOffice = {
    name: '旧窓口名',
    official_url: 'https://old.example.com',
    website_url: 'https://old-website.example.com',
    map_url: null,
    fallback_url: 'https://old-fallback.example.com',
    official_url_status: 'ok' as const,
  };
  const newOffice = office({ name: '新窓口名' }); // officialUrl等はすべてnull

  const merged = mergeOfficeOverlay(oldOffice, newOffice, null);

  assert.equal(merged.name, '新窓口名'); // 窓口名は常に新値
  assert.equal(merged.official_url, 'https://old.example.com'); // 旧値を維持
  assert.equal(merged.website_url, 'https://old-website.example.com'); // 旧値を維持
  assert.equal(merged.map_url, null);
  assert.equal(merged.fallback_url, 'https://old-fallback.example.com'); // 旧値を維持
  assert.equal(merged.official_url_status, 'ok'); // verificationStatusがnullのため旧値を維持
});

test('mergeOfficeOverlay: verificationStatus=unverifiedはofficial_url_status=uncheckedへ変換される', () => {
  const merged = mergeOfficeOverlay(null, office({ name: '窓口' }), 'unverified');
  assert.equal(merged.official_url_status, 'unchecked');
});

// ── 仙台市・さいたま市・千葉市（法人市民税申告65のみ、2026-12-07追加）──────────────

const NEW_CITY_CODES = [
  '041017', '041025', '041033', '041041', '041050',
  '111015', '111023', '111031', '111040', '111058', '111066', '111074', '111082', '111091', '111104',
  '121011', '121029', '121037', '121045', '121053', '121061',
];

test('10. 仙台5区・さいたま10区・千葉6区 × 法人市民税申告65 + resolved → 新結果採用（21区）', () => {
  assert.equal(NEW_CITY_CODES.length, 21);
  for (const code of NEW_CITY_CODES) assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true, code);
});

test('11. 新21区 × 65 でも resolved 以外（未登録・複数候補・情報不足）は旧結果維持', () => {
  for (const code of NEW_CITY_CODES) {
    for (const status of ['not_supported', 'multiple_candidates', 'insufficient_profile', 'requires_employee_address'] as const) {
      assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, status), false, code + '/' + status);
    }
  }
});

test('12. 新21区 × 償却資産66・給与67・71 は対象外（resolvedでも旧結果維持）', () => {
  for (const code of NEW_CITY_CODES) {
    for (const id of [DEPRECIABLE_ASSET_TAX_RETURN_ID, SALARY_PAYMENT_REPORT_ID, 71]) {
      assert.equal(shouldUse(code, id, 'resolved'), false, code + '/' + id);
    }
  }
});

test('13. 他の政令市・東京・各市の市役所コード・未知は対象外のまま', () => {
  for (const code of ['141003', '271004', '131130', '041009', '111007', '121002', '999999']) {
    assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false, code);
  }
});

// ── 横浜市18区・川崎市7区・相模原市3区（法人市民税申告65のみ、2026-12-07追加）──────────

const YOKOHAMA_CODES = [
  '141011', '141020', '141038', '141046', '141054', '141062', '141071', '141089', '141097',
  '141101', '141119', '141127', '141135', '141143', '141151', '141160', '141178', '141186',
];
const KAWASAKI_CODES = ['141313', '141321', '141330', '141348', '141356', '141364', '141372'];
const SAGAMIHARA_CODES = ['141518', '141526', '141534'];
const KANAGAWA_CODES = [...YOKOHAMA_CODES, ...KAWASAKI_CODES, ...SAGAMIHARA_CODES];

test('14. 神奈川3市28区（横浜18・川崎7・相模原3）× 65 + resolved → 新結果採用、市ごとに独立した対象', () => {
  assert.equal(new Set(KANAGAWA_CODES).size, 28);
  for (const code of KANAGAWA_CODES) assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true, code);
  const t = PHASE5_2_CUTOVER_TARGETS.slice(6, 9);
  assert.deepEqual(t.map((x) => [x.cityLabel, [...x.municipalityCodes], [...x.procedureIds]]), [
    ['横浜市', YOKOHAMA_CODES, [65]], ['川崎市', KAWASAKI_CODES, [65]], ['相模原市', SAGAMIHARA_CODES, [65]],
  ]);
  assert.equal(PHASE5_2_CUTOVER_TARGETS.slice(0, 9).length, 9);
});

test('15. 神奈川28区でも resolved 以外は旧結果維持、66/67/71は対象外', () => {
  for (const code of KANAGAWA_CODES) {
    for (const status of ['not_supported', 'multiple_candidates', 'insufficient_profile', 'requires_employee_address'] as const) {
      assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, status), false, code + '/' + status);
    }
    for (const id of [DEPRECIABLE_ASSET_TAX_RETURN_ID, SALARY_PAYMENT_REPORT_ID, 71]) assert.equal(shouldUse(code, id, 'resolved'), false, code + '/' + id);
  }
});

test('16. 141始まりでも他の神奈川市町村や欠番は対象外', () => {
  for (const code of ['141003', '142018', '141000', '141194', '141380', '141500', '141542', '141399', '131130']) {
    assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false, code);
  }
});

test('17. 既存6市の定義は不変', () => {
  assert.deepEqual(PHASE5_2_CUTOVER_TARGETS.slice(0, 6).map((x) => [x.cityLabel, x.municipalityCodes.length, [...x.procedureIds]]), [
    ['札幌市', 10, [65, 66]], ['福岡市', 7, [65]], ['北九州市', 7, [65]], ['仙台市', 5, [65]], ['さいたま市', 10, [65]], ['千葉市', 6, [65]],
  ]);
});

// ── 新潟市8区・静岡市3区・浜松市3区（法人市民税申告65のみ、2026-12-07追加）──────────

const NIIGATA_CODES = ['151017', '151025', '151033', '151041', '151050', '151068', '151076', '151084'];
const SHIZUOKA_CODES = ['221015', '221023', '221031'];
const HAMAMATSU_CODES = ['221384', '221392', '221406'];
const STAGE3_CODES = [...NIIGATA_CODES, ...SHIZUOKA_CODES, ...HAMAMATSU_CODES];

test('18. 新潟8・静岡3・浜松3＝14区 × 65 + resolved → 新結果採用、市ごとに独立した対象（合計12対象）', () => {
  assert.equal(new Set(STAGE3_CODES).size, 14);
  for (const code of STAGE3_CODES) assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true, code);
  const t = PHASE5_2_CUTOVER_TARGETS.slice(9, 12);
  assert.deepEqual(t.map((x) => [x.cityLabel, [...x.municipalityCodes], [...x.procedureIds]]), [
    ['新潟市', NIIGATA_CODES, [65]], ['静岡市', SHIZUOKA_CODES, [65]], ['浜松市', HAMAMATSU_CODES, [65]],
  ]);
  assert.equal(PHASE5_2_CUTOVER_TARGETS.slice(0, 12).length, 12);
});

test('19. 新14区でも resolved 以外は旧結果維持、66/67/71は対象外', () => {
  for (const code of STAGE3_CODES) {
    for (const status of ['not_supported', 'multiple_candidates', 'insufficient_profile', 'requires_employee_address'] as const) {
      assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, status), false, code + '/' + status);
    }
    for (const id of [DEPRECIABLE_ASSET_TAX_RETURN_ID, SALARY_PAYMENT_REPORT_ID, 71]) assert.equal(shouldUse(code, id, 'resolved'), false, code + '/' + id);
  }
});

test('20. 近接コード・浜松の旧コード・欠番・null は対象外のまま（221接頭辞で静岡と浜松を混同しない）', () => {
  // 旧浜松7区のコード（2024年再編前）は使わない。市役所コード・欠番・未知も対象外。
  for (const code of ['151009', '151000', '151092', '151106', '221007', '221000', '221040', '221309', '221317', '221325', '221333', '221341', '221350', '221368', '221376', '221414', '999999']) {
    assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false, code);
  }
  assert.equal(shouldUse(null, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false);
});

test('21. 静岡市の3区は浜松市の対象に、浜松市の3区は静岡市の対象に含まれない', () => {
  const byCity = (label: string) => PHASE5_2_CUTOVER_TARGETS.find((x) => x.cityLabel === label)!;
  for (const code of SHIZUOKA_CODES) assert.equal(byCity('浜松市').municipalityCodes.includes(code), false, code);
  for (const code of HAMAMATSU_CODES) assert.equal(byCity('静岡市').municipalityCodes.includes(code), false, code);
  assert.equal(byCity('新潟市').municipalityCodes.length, 8);
});

test('22. 既存9対象の定義は不変（先頭9件）', () => {
  assert.deepEqual(PHASE5_2_CUTOVER_TARGETS.slice(0, 9).map((x) => [x.cityLabel, x.municipalityCodes.length, [...x.procedureIds]]), [
    ['札幌市', 10, [65, 66]], ['福岡市', 7, [65]], ['北九州市', 7, [65]], ['仙台市', 5, [65]], ['さいたま市', 10, [65]],
    ['千葉市', 6, [65]], ['横浜市', 18, [65]], ['川崎市', 7, [65]], ['相模原市', 3, [65]],
  ]);
});

// ── 名古屋市16区・京都市11区・大阪市24区（法人市民税申告65のみ、2026-12-07追加）──────────

const NAGOYA_CODES = ['231011', '231029', '231037', '231045', '231053', '231061', '231070', '231088', '231096', '231100', '231118', '231126', '231134', '231142', '231151', '231169'];
const KYOTO_CODES = ['261017', '261025', '261033', '261041', '261050', '261068', '261076', '261084', '261092', '261106', '261114'];
const OSAKA_CODES = ['271021', '271039', '271047', '271063', '271071', '271080', '271098', '271110', '271136', '271144', '271152', '271161', '271179', '271187', '271195', '271209', '271217', '271225', '271233', '271241', '271250', '271268', '271276', '271284'];
const STAGE4_CODES = [...NAGOYA_CODES, ...KYOTO_CODES, ...OSAKA_CODES];

test('23. 名古屋16・京都11・大阪24＝51区 × 65 + resolved → 新結果採用、市ごとに独立した対象（合計15対象）', () => {
  assert.equal(new Set(STAGE4_CODES).size, 51);
  for (const code of STAGE4_CODES) assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), true, code);
  const t = PHASE5_2_CUTOVER_TARGETS.slice(12, 15);
  assert.deepEqual(t.map((x) => [x.cityLabel, [...x.municipalityCodes], [...x.procedureIds]]), [
    ['名古屋市', NAGOYA_CODES, [65]], ['京都市', KYOTO_CODES, [65]], ['大阪市', OSAKA_CODES, [65]],
  ]);
  assert.equal(PHASE5_2_CUTOVER_TARGETS.length, 15);
});

test('24. 新51区でも resolved 以外は旧結果維持（未解決・複数候補等）、66/67/71は対象外', () => {
  for (const code of STAGE4_CODES) {
    for (const status of ['not_supported', 'multiple_candidates', 'insufficient_profile', 'requires_employee_address'] as const) {
      assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, status), false, code + '/' + status);
    }
    for (const id of [DEPRECIABLE_ASSET_TAX_RETURN_ID, SALARY_PAYMENT_REPORT_ID, 71]) assert.equal(shouldUse(code, id, 'resolved'), false, code + '/' + id);
  }
});

test('25. 市役所コード・欠番・隣接コード・null は対象外のまま（先頭3桁の推測で広げない）', () => {
  for (const code of ['231002', '231000', '231177', '231207', '261009', '261000', '261122', '261301', '271004', '271000', '271055', '271128', '271292', '271403', '999999']) {
    assert.equal(shouldUse(code, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false, code);
  }
  assert.equal(shouldUse(null, MUNICIPAL_RESIDENT_TAX_RETURN_ID, 'resolved'), false);
});

test('26. 3市のコードは自市の一覧にだけ属し、全対象で区コードの重複なし', () => {
  const byCity = (label: string) => PHASE5_2_CUTOVER_TARGETS.find((x) => x.cityLabel === label)!;
  assert.deepEqual([byCity('名古屋市'), byCity('京都市'), byCity('大阪市')].map((x) => x.municipalityCodes.length), [16, 11, 24]);
  for (const [label, own] of [['名古屋市', NAGOYA_CODES], ['京都市', KYOTO_CODES], ['大阪市', OSAKA_CODES]] as const) {
    for (const other of STAGE4_CODES.filter((c) => !own.includes(c))) assert.equal(byCity(label).municipalityCodes.includes(other), false, label + '/' + other);
  }
  const all = PHASE5_2_CUTOVER_TARGETS.flatMap((x) => [...x.municipalityCodes]);
  assert.equal(new Set(all).size, all.length);
});

test('27. 既存12対象の定義は不変（先頭12件）', () => {
  assert.deepEqual(PHASE5_2_CUTOVER_TARGETS.slice(0, 12).map((x) => [x.cityLabel, x.municipalityCodes.length, [...x.procedureIds]]), [
    ['札幌市', 10, [65, 66]], ['福岡市', 7, [65]], ['北九州市', 7, [65]], ['仙台市', 5, [65]], ['さいたま市', 10, [65]],
    ['千葉市', 6, [65]], ['横浜市', 18, [65]], ['川崎市', 7, [65]], ['相模原市', 3, [65]],
    ['新潟市', 8, [65]], ['静岡市', 3, [65]], ['浜松市', 3, [65]],
  ]);
});
