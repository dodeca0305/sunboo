import type { LinkStatus } from '@/lib/types';
import type { ScheduleProcedure } from '@/lib/scheduleProcedure';
import type { PublicOfficeView, ResolutionStatus, VerificationStatus } from '@/lib/submissionDirectory';

// ── Submission Directory Cutover — 判定ロジック（DBアクセスなし、純粋関数のみ）───────
// 設計: docs/PHASE5_UI_CUTOVER_PLAN.md Part C。
//
// このファイルは意図的に「値」のimportを一切持たない（すべて import type のみ）。
// Node 24のネイティブTypeScript実行では型のみimportは実行時に消去されるため、DBアクセスを伴う
// src/lib/submissionDirectory/ を実際に読み込まずに単体テストできる（`node --test
// src/lib/submissionDirectoryCutover/index.test.ts` で直接実行可能）。
// 対象データ（旧targets.ts相当）もこのファイルへ統合してある。相対importを1つでも持つと、
// 本ファイルを拡張子なしで書く限りNode ESM解決で失敗し（既存resolve.test.tsと同じ既知の問題）、
// かといって拡張子を付けると`npm run build`がTS5097（`allowImportingTsExtensions`未設定）で
// 失敗する。相対importそのものを無くすことで両方を満たす（テストのためだけに本番仕様を歪めない、
// tsconfig.jsonも変更しない）。
// applyCutoverToProcedure等のDBアクセスを伴うオーケストレーションは index.ts 側に置く。

// ── 対象定義（旧 targets.ts） ────────────────────────────────────────────

export type CutoverTarget = {
  cityLabel: string;
  municipalityCodes: readonly string[];
  procedureIds: readonly number[];
};

// 札幌市10区（Phase4「Sapporo City Pilot」で投入済み）
const SAPPORO_WARD_CODES = [
  '011011', '011029', '011037', '011045', '011053',
  '011061', '011070', '011088', '011096', '011100',
] as const;

// 福岡市7区（Phase3C-2「Fukuoka City Pilot」で投入済み）
const FUKUOKA_CITY_WARD_CODES = [
  '401315', '401323', '401331', '401340', '401358', '401366', '401374',
] as const;

// 北九州市7区（Phase3C-3「Kitakyushu City Pilot」で投入済み）
const KITAKYUSHU_CITY_WARD_CODES = [
  '401013', '401030', '401056', '401064', '401072', '401081', '401099',
] as const;

// 仙台市5区（法人市民税申告の提出先案内。2026-12-07追加、会社所在地に対する案内のみ）
const SENDAI_CITY_WARD_CODES = [
  '041017', '041025', '041033', '041041', '041050',
] as const;

// さいたま市10区（同上）
const SAITAMA_CITY_WARD_CODES = [
  '111015', '111023', '111031', '111040', '111058',
  '111066', '111074', '111082', '111091', '111104',
] as const;

// 千葉市6区（同上）
const CHIBA_CITY_WARD_CODES = [
  '121011', '121029', '121037', '121045', '121053', '121061',
] as const;

// 横浜市18区・川崎市7区・相模原市3区（法人市民税申告のみ。2026-12-07追加）。
// 3市とも先頭3桁が141で重なるため、接頭辞ではなく市ごとの正確なコード一覧で区別する。
const YOKOHAMA_CITY_WARD_CODES = [
  '141011', '141020', '141038', '141046', '141054', '141062', '141071', '141089', '141097',
  '141101', '141119', '141127', '141135', '141143', '141151', '141160', '141178', '141186',
] as const;
const KAWASAKI_CITY_WARD_CODES = [
  '141313', '141321', '141330', '141348', '141356', '141364', '141372',
] as const;
const SAGAMIHARA_CITY_WARD_CODES = ['141518', '141526', '141534'] as const;

// 新潟市8区・静岡市3区・浜松市3区（法人市民税申告のみ。2026-12-07追加）。
// 静岡市と浜松市は先頭3桁が221で重なるため、接頭辞ではなく市ごとの正確なコード一覧で区別する。
// 浜松市は2024年再編後の現行3区のみ（旧7区のコードは対象外）。
const NIIGATA_CITY_WARD_CODES = [
  '151017', '151025', '151033', '151041', '151050', '151068', '151076', '151084',
] as const;
const SHIZUOKA_CITY_WARD_CODES = ['221015', '221023', '221031'] as const;
const HAMAMATSU_CITY_WARD_CODES = ['221384', '221392', '221406'] as const;

// 名古屋市16区・京都市11区・大阪市24区（法人市民税申告のみ。2026-12-07追加）。
// 先頭3桁（231/261/271）による推測はせず、市ごとの正確なコード一覧で区別する。
const NAGOYA_CITY_WARD_CODES = [
  '231011', '231029', '231037', '231045', '231053', '231061', '231070', '231088',
  '231096', '231100', '231118', '231126', '231134', '231142', '231151', '231169',
] as const;
const KYOTO_CITY_WARD_CODES = [
  '261017', '261025', '261033', '261041', '261050', '261068',
  '261076', '261084', '261092', '261106', '261114',
] as const;
const OSAKA_CITY_WARD_CODES = [
  '271021', '271039', '271047', '271063', '271071', '271080', '271098', '271110',
  '271136', '271144', '271152', '271161', '271179', '271187', '271195', '271209',
  '271217', '271225', '271233', '271241', '271250', '271268', '271276', '271284',
] as const;

// procedures.id（本番DBの実値、Phase3〜4のMigration・Resolver検証で一貫して使用）
const MUNICIPAL_RESIDENT_TAX_RETURN_ID = 65; // 法人市民税申告
const DEPRECIABLE_ASSET_TAX_RETURN_ID = 66; // 償却資産申告

// docs/PHASE5_UI_CUTOVER_PLAN.md C-3・C-4節の通り:
//   札幌市: 法人市民税・償却資産の両方が対象
//   福岡市: 法人市民税のみが対象
//   北九州市: 法人市民税のみが対象（償却資産は資産税担当データ未投入のため対象外）
export const PHASE5_2_CUTOVER_TARGETS: readonly CutoverTarget[] = [
  {
    cityLabel: '札幌市',
    municipalityCodes: SAPPORO_WARD_CODES,
    procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID, DEPRECIABLE_ASSET_TAX_RETURN_ID],
  },
  {
    cityLabel: '福岡市',
    municipalityCodes: FUKUOKA_CITY_WARD_CODES,
    procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID],
  },
  {
    cityLabel: '北九州市',
    municipalityCodes: KITAKYUSHU_CITY_WARD_CODES,
    procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID],
  },
  // 仙台市・さいたま市・千葉市: 法人市民税申告のみ（償却資産66/給与67/71は対象外のまま）。
  // 新窓口データ（レビューSQL）が未投入の間はresolvedにならず、旧結果が維持される。
  {
    cityLabel: '仙台市',
    municipalityCodes: SENDAI_CITY_WARD_CODES,
    procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID],
  },
  {
    cityLabel: 'さいたま市',
    municipalityCodes: SAITAMA_CITY_WARD_CODES,
    procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID],
  },
  {
    cityLabel: '千葉市',
    municipalityCodes: CHIBA_CITY_WARD_CODES,
    procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID],
  },
  // 横浜市・川崎市・相模原市: 法人市民税申告のみ（66/67/71は対象外のまま）。
  { cityLabel: '横浜市', municipalityCodes: YOKOHAMA_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  { cityLabel: '川崎市', municipalityCodes: KAWASAKI_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  { cityLabel: '相模原市', municipalityCodes: SAGAMIHARA_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  // 新潟市・静岡市・浜松市: 法人市民税申告のみ（66/67/71は対象外のまま）。
  { cityLabel: '新潟市', municipalityCodes: NIIGATA_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  { cityLabel: '静岡市', municipalityCodes: SHIZUOKA_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  { cityLabel: '浜松市', municipalityCodes: HAMAMATSU_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  // 名古屋市・京都市・大阪市: 法人市民税申告のみ（66/67/71は対象外のまま）。
  { cityLabel: '名古屋市', municipalityCodes: NAGOYA_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  { cityLabel: '京都市', municipalityCodes: KYOTO_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
  { cityLabel: '大阪市', municipalityCodes: OSAKA_CITY_WARD_CODES, procedureIds: [MUNICIPAL_RESIDENT_TAX_RETURN_ID] },
];

// (municipalityCode, procedureId) の組がPhase5-2初期対象かどうかを判定する。
// municipalityCodeがnull・未知の場合は必ずfalse（安全側に倒す、Unknown is better than Wrong）。
export function isPhase5_2Target(municipalityCode: string | null, procedureId: number): boolean {
  if (!municipalityCode) return false;
  return PHASE5_2_CUTOVER_TARGETS.some(
    (target) =>
      target.municipalityCodes.includes(municipalityCode) && target.procedureIds.includes(procedureId),
  );
}

// ── 切り替え判定 ────────────────────────────────────────────────────────

// Phase5-2の中核判定: 対象(municipalityCode, procedureId)であり、かつ新Resolverの結果が
// resolvedである場合にのみ新結果を採用してよい。この2条件のANDのみが「採用してよい」の根拠であり、
// どちらか一方でも欠ければ必ずfalse（旧結果維持）を返す。
export function shouldUseCutoverResult(params: {
  municipalityCode: string | null;
  procedureId: number;
  status: ResolutionStatus;
}): boolean {
  if (!isPhase5_2Target(params.municipalityCode, params.procedureId)) return false;
  return params.status === 'resolved';
}

// verificationStatus（新方式、2値）を、既存UIが読むofficial_url_status（LinkStatus、4値）へ
// 変換する。既存の表示コンポーネント（OfficialSiteLink・buildRoadmapSubmissionInfo）を
// 一切変更せずに新データを流し込むための橋渡し。'broken'/'redirected'に相当する状態は
// 新方式にまだ存在しないため生成しない（無い情報を捏造しない）。
function toLinkStatus(verificationStatus: VerificationStatus | null): LinkStatus | undefined {
  if (verificationStatus === 'unverified') return 'unchecked';
  if (verificationStatus === 'verified') return 'ok';
  return undefined;
}

// 新Resolverの窓口情報（PublicOfficeView）を、旧ScheduleProcedure.officeへ「重ね合わせる」。
// 新Resolverに値が無いフィールド（null）は旧値をそのまま残し、消さない
// （official_url/website_url/map_url/fallback_urlはいずれもnull許容のため、フィールドごとに
// 「新の値があれば新、無ければ旧を維持」という非破壊的マージにする）。officeNameは
// resolved時は必ず非nullであることが保証されているため常に新値を採用する。
// notesはScheduleProcedure.office型に元々存在しないフィールドのため引き継ぎ対象がない。
export function mergeOfficeOverlay(
  oldOffice: ScheduleProcedure['office'],
  newOffice: PublicOfficeView,
  verificationStatus: VerificationStatus | null,
): NonNullable<ScheduleProcedure['office']> {
  const newLinkStatus = toLinkStatus(verificationStatus);
  return {
    name: newOffice.name,
    official_url: newOffice.officialUrl ?? oldOffice?.official_url ?? null,
    website_url: newOffice.websiteUrl ?? oldOffice?.website_url ?? null,
    map_url: newOffice.mapUrl ?? oldOffice?.map_url ?? null,
    fallback_url: newOffice.fallbackUrl ?? oldOffice?.fallback_url ?? null,
    official_url_status: newLinkStatus ?? oldOffice?.official_url_status,
  };
}
