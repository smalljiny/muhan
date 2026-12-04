import { SPELL_NO } from 'shared'
import { ospOrThrow } from '../magic/offensiveSpell.testutil.js'

/**
 * 주문 시전 라이브 테스트 공용 상수(test-only) — `castLiveWorld.integration`·`castLiveWorld.save.integration`·
 * `castLiveWorld.e2e`가 함께 쓴다. 굴림 값은 스크립트 큐(`scriptedCombatRng.testutil`)에 싣는 값이다.
 */

/** 삭풍(SHURTS) 주문번호. */
export const SHURTS = SPELL_NO.SHURTS
/** 삭풍 카탈로그 osp(WIND, 1d8, mp 3). */
export const SHURTS_OSP = ospOrThrow(SHURTS)
/** spell_fail 통과 굴림 — chance ≥ 1이면 성공. */
export const CAST_OK = 1
/** 삭풍 피해 주사위 최댓값 `rng(1,8)`. */
export const SHURTS_MAX = SHURTS_OSP.sdice
