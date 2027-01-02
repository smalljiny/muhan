/** 캐릭터를 만들 때 고를 수 있는 값의 범위, 계정의 캐릭터 상한, 지울 때 확인하는 글 — 서버와 화면이 함께 쓴다. */

/** 포인트바이 스탯 한 원소의 상·하한. */
export const CREATION_STAT_MIN = 3
export const CREATION_STAT_MAX = 18
/** 포인트바이 총점 상한(합 ≤ 54). */
export const CREATION_STAT_TOTAL = 54

/**
 * 고를 수 있는 직업·종족 코드의 끝. 직업은 ASSASSIN(1)~THIEF(8), 종족은 DWARF(1)~GNOME(8)이다.
 * 직업 9 이상은 무적·초인·운영자·관리자라 만들 때 고를 수 없다(command1.c create_ply).
 */
export const LAST_CREATE_CLASS = 8
export const LAST_CREATE_RACE = 8

/** 성별·무기·선악의 코드와 원작 create_ply의 이름. 선악은 PCHAOS 동의 선택이고 성향 스칼라가 아니다. */
export const GENDER_CHOICES = [
  { code: 1, name: '남자' },
  { code: 2, name: '여자' },
] as const

export const WEAPON_CHOICES = [
  { code: 1, name: '도' },
  { code: 2, name: '검' },
  { code: 3, name: '봉' },
  { code: 4, name: '창' },
  { code: 5, name: '궁' },
] as const

export const ALIGNMENT_CHOICES = [
  { code: 1, name: '선함' },
  { code: 2, name: '악함' },
] as const

/**
 * 한 계정이 가질 수 있는 살아 있는 캐릭터 수. 지운 캐릭터는 세지 않는다.
 * 값을 바꾸면 server `ws/fsm/characterRequests.ts`의 `characterLimitError`와 client
 * `components/CharacterSelect.tsx`의 문구도 함께 고친다.
 */
export const MAX_CHARACTERS_PER_ACCOUNT = 5

/**
 * 캐릭터를 지울 때 쳐야 하는 글. 원작 command5.c suicide가 `찐짜로? (찐짜로/뻥으로)`를 묻고 strcmp로 견주므로,
 * 다듬지 않고 정확히 같아야 한다. `찐짜로 `처럼 띄어쓰기가 붙은 글은 다른 글이다.
 */
export const DELETE_CONFIRM_VALUE = '찐짜로'
