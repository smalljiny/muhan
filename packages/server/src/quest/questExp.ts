/** 1~20번 임무의 경험치(global.c:111-113) — 원본에서 값이 따로 정해진 구간이다. */
const NAMED_QUEST_EXP = [
  120, 500, 1000, 1000, 5000, 8000, 10000, 20000, 50000, 80000, 100000, 200000, 500000, 800000,
  2500, 2500, 2500, 5, 5, 5,
]
/** 21~128번 임무의 경험치(global.c:113-126) — 원본이 같은 값으로 채운 구간이다. */
const FILLER_QUEST_EXP = Array.from({ length: 108 }, () => 125)

/** 임무 완료 경험치 표 — 원본 `quest_exp[]`(global.c:110-127). 0번 칸이 1번 임무다. */
export const QUEST_EXP: readonly number[] = [...NAMED_QUEST_EXP, ...FILLER_QUEST_EXP]
