/** 장비 조회 거부 코드 — 오라클 판정 순서(착용 없음 → 실명) 그대로 둔다. */
export const EQUIPMENT_REJECT_CODES = ['nothing-worn', 'blind'] as const
export type EquipmentRejectCode = (typeof EQUIPMENT_REJECT_CODES)[number]
