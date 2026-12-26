/**
 * 직업·종족·칭호 표시 표 — 원본 표를 원문 그대로 옮긴 순수 모듈.
 *
 * - `CLASS_LABELS`: `class_str`(legacy/muhan/src/global.c:63), 13개
 * - `RACE_LABELS`: `race_str`(legacy/muhan/src/global.c:67), 10개
 * - `LEVEL_TITLES`: `lev_title`(legacy/muhan/src/global.c:172), 직업 13행 × 8단계
 * - `levelTitle`: `title_ply`(legacy/muhan/src/player.c:947)의 칭호 단계 식
 *
 * ```c
 * titlnum = (((ply_ptr->level+3)/4)-1)/3;
 * if(titlnum > 7) titlnum = 7;
 * return(lev_title[ply_ptr->class][titlnum]);
 * ```
 *
 * 원본은 범위 검사 없이 배열을 읽는다. 이 모듈은 범위 밖 코드를 직업·종족 `'?'`,
 * 칭호 빈 문자열로 돌려준다. 사용자가 고른 칭호(`ply_titles`)는 다루지 않는다.
 */

export const CLASS_LABELS: readonly string[] = Object.freeze([
  '제작',
  '자객',
  '권법가',
  '불제자',
  '검사',
  '도술사',
  '무사',
  '포졸',
  '도둑',
  '무적',
  '초인',
  '운영자',
  '관리자',
])

export const RACE_LABELS: readonly string[] = Object.freeze([
  'Unknown',
  '난장이족',
  '용신족',
  '요괴족',
  '토신족',
  '인간족',
  '도깨비족',
  '거인족',
  '땅귀신족',
  '개구리족',
])

export const LEVEL_TITLES: readonly (readonly string[])[] = Object.freeze(
  [
    ['', '', '', '', '', '', '', ''],
    ['깡패', '강도', '살인자', '도살자', '왕자객', '응징자', '살성', '살신'],
    ['초보', '수련생', '무협', '철권', '권성', '권황', '지존', '무신'],
    ['땡중', '사미승', '소승', '감찰승', '주지', '대사', '국사', '부처'],
    ['백정', '칼잡이', '무인', '용병', '검객', '검성', '검황', '무림파천'],
    ['심부름꾼', '도제자', '마술사', '도객', '마인', '도인', '신선', '마존'],
    ['골목대장', '무객', '협객', '의협', '정전자', '용전사', '수호자', '성전사'],
    ['쫄따구', '순찰병', '감찰원', '도성지기', '포교', '포도대장', '감찰어사', '감찰장군'],
    ['바늘도둑', '개도둑', '좀도둑', '소도둑', '왕도둑', '도성', '도신', '신수'],
    ['무적', '무적', '무적', '무적', '무적', '무적', '무적', '무적'],
    ['초인', '초인', '초인', '초인', '초인', '초인', '초인', '초인'],
    ['도우미', '도우미', '도우미', '도우미', '도우미', '도우미', '도우미', '도우미'],
    ['바보', '멍청이', '또라이', '머저리', '띨띨이', '왕바보', '백치황제', '바보들의신'],
  ].map((row) => Object.freeze(row)),
)

const UNKNOWN_LABEL = '?'

// 정수이고 표 범위 안이면 표 값, 아니면 undefined
function lookup<T>(table: readonly T[], code: number): T | undefined {
  if (!Number.isInteger(code) || code < 0 || code >= table.length) return undefined
  return table[code]
}

/** 직업 코드의 표시 이름. 범위 밖이면 `'?'`. */
export function classLabel(code: number): string {
  return lookup(CLASS_LABELS, code) ?? UNKNOWN_LABEL
}

/** 종족 코드의 표시 이름. 범위 밖이면 `'?'`. */
export function raceLabel(code: number): string {
  return lookup(RACE_LABELS, code) ?? UNKNOWN_LABEL
}

/** 직업·레벨의 칭호(player.c:947 식). 직업 행이 없으면 빈 문자열. */
export function levelTitle(classCode: number, level: number): string {
  const row = lookup(LEVEL_TITLES, classCode)
  if (row === undefined) return ''
  // C 정수 나눗셈은 0 쪽으로 자른다
  const stage = Math.min(7, Math.trunc((Math.trunc((level + 3) / 4) - 1) / 3))
  return row[stage] ?? ''
}

/** 칭호 한 단계의 레벨 수. 위 식의 4 × 3이다. */
const LEVELS_PER_TITLE = 12

/** 직업의 칭호 단계와 그 칭호가 시작하는 레벨. 직업 행이 없으면 비어 있다. */
export function titleSteps(classCode: number): { title: string; level: number }[] {
  const row = lookup(LEVEL_TITLES, classCode) ?? []
  return row.map((title, stage) => ({ title, level: stage * LEVELS_PER_TITLE + 1 }))
}
