// 감정 결과 info:result{action:'appraise'}의 로그 한 행 문구를 만드는 순수 함수(item-burn-appraise 스펙 §3.5).
// 원문은 legacy/muhan/src/command3.c의 info_obj(:958-1045)다. 원본 print의 줄바꿈은 한 문자열 안의 `\n`이
// 대신하고, GameLog가 info:result 행에 pre-wrap을 건다.
//
// 줄 순서: `이름: {item}`(:990) → `사용회수 {n}`(:993, 콜론 없음) → 종류 줄 → 특성 줄.
// 무기: `종류: {도|검|봉|창|궁} 무기.`(:995-1004) + `타격치: {s}면{n}굴림 더하기 {p}`(:1005) + 보정 ≠ 0이면 ` (+{adj})`
// (:1008, 음수도 원본처럼 `(+-3)`). 방어구: `종류: 방어구`(:1015) + `방어력: {%2.2d}`(:1016). 그 밖은 `종류: {이름}`
// (:1017-1023)이고 none(MONEY·CONTAINER2)은 이름 없이 `종류: `(끝 공백 보존)다.
// 특성: `특성 : ` 뒤에 항목을 `, `로 잇고 끝을 `.`로(:1028-1038), 없으면 `특성 없음.`(:1042).
import type { AppraiseResult, AppraiseTrait } from 'shared/protocol'

type AppraiseCategory = AppraiseResult['category']
type WeaponClass = NonNullable<AppraiseResult['weaponClass']>

/** 무기의 종류와 그 밖 종류의 이름. 품목 표(logTable)도 이 이름을 쓴다. */
export const ITEM_KIND_NAMES: Readonly<
  Record<WeaponClass | Exclude<AppraiseCategory, 'weapon' | 'misc' | 'none'>, string>
> = {
  sharp: '도',
  thrust: '검',
  blunt: '봉',
  pole: '창',
  missile: '궁',
  armor: '방어구',
  potion: '약',
  scroll: '주문서',
  wand: '주문걸린 물건',
  container: '담는 종류',
  key: '열쇠',
  light: '광원',
}

// 무기 밖 종류 이름. misc와 none은 감정에만 쓴다 — none은 원본이 이름을 찍지 않는다.
const CATEGORY_NAMES: Readonly<Record<Exclude<AppraiseCategory, 'weapon'>, string>> = {
  ...ITEM_KIND_NAMES,
  misc: '모르겠음',
  none: '',
}

const APPRAISE_TRAIT_LABELS: Record<AppraiseTrait, string> = {
  noMage: '도술사 불제자 거부',
  goodOnly: '선한 사람용',
  evilOnly: '악한 사람용',
  enchanted: '빙의 되있음',
  noMale: '남성 금지',
  noFemale: '여성 금지',
}

// C printf `%2.2d` — 절댓값을 최소 두 자리 0 채움하고 음수면 `-`를 앞에 둔다.
function formatPrecision2(value: number): string {
  const digits = String(Math.abs(value)).padStart(2, '0')
  return value < 0 ? `-${digits}` : digits
}

function describeCategory(event: AppraiseResult): string[] {
  if (event.category === 'weapon') {
    const kind = ITEM_KIND_NAMES[event.weaponClass ?? 'sharp']
    const dice = event.dice ?? { sdice: 0, ndice: 0, pdice: 0, adjustment: 0 }
    const bonus = dice.adjustment !== 0 ? ` (+${dice.adjustment})` : ''
    return [
      `종류: ${kind} 무기.`,
      `타격치: ${dice.sdice}면${dice.ndice}굴림 더하기 ${dice.pdice}${bonus}`,
    ]
  }
  const kind = `종류: ${CATEGORY_NAMES[event.category]}`
  if (event.category === 'armor') return [kind, `방어력: ${formatPrecision2(event.armor ?? 0)}`]
  return [kind]
}

function describeTraits(traits: readonly AppraiseTrait[]): string {
  if (traits.length === 0) return '특성 : 특성 없음.'
  return `특성 : ${traits.map((trait) => APPRAISE_TRAIT_LABELS[trait]).join(', ')}.`
}

/** 감정 결과를 원본 info_obj 줄 형식으로 `\n`으로 이은 한 문자열을 만든다. */
export function describeAppraise(event: AppraiseResult): string {
  return [
    `이름: ${event.item}`,
    `사용회수 ${event.shotscur}`,
    ...describeCategory(event),
    describeTraits(event.traits),
  ].join('\n')
}
