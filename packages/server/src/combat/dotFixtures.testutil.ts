import type { Character, RoomNode } from 'shared'
import type { CombatRng } from './dice.js'
import type { PlayerDotContext } from './dot.js'
import { NO_FLAGS, makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'

/**
 * DoT·health-pulse 픽스처 — test-only. `dot.test.ts`(resolvePlayerDot)와 `healthPulse.test.ts`
 * (resolveHealthPulse)가 같은 기준 캐릭터·상태이상·컨텍스트·방을 공유한다. 방은
 * `world/roomFixtures.testutil.ts`의 `makeRoom`·`roomFlags` 위에 얹는다.
 *
 * 파일명이 `.testutil.ts`라 server build·coverage glob에서 자동 제외된다.
 */

/** 기준 절대 틱. */
export const NOW = 1000

/**
 * con 16(bonus 1)·int 10·piety 14(bonus 1)·class 4·level 7(hpmax 74·mpmax 53) 기준 캐릭터.
 * 분기 C 말단 재생량: hp max(1,3+1)=4, mp max(1,2)=2.
 */
export function makeChar(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [16, 18, 16, 10, 14],
    gold: 0,
    currentRoom: 1,
    hpCurrent: 50,
    mpCurrent: 20,
    level: 7,
    experience: 0,
    // v5 spell store 시드(빈 지식 비트마스크·realm [0,0,0,0]) — Character required 필드 충족.
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'acct-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}

/** 활성 poison(until>NOW). */
export const ACTIVE_POISON = { poison: { until: NOW + 100, interval: 30 } }
/** 활성 disease(until>NOW). */
export const ACTIVE_DISEASE = { disease: { until: NOW + 100, interval: 20 } }

/** 고정 roll을 반환하고 (min,max) 호출 인자를 기록하는 rng 스텁. */
export function fixedRng(roll: number, calls: Array<[number, number]> = []): CombatRng {
  return (min, max) => {
    calls.push([min, max])
    return roll
  }
}

/** NOW 기준 DoT/health-pulse 컨텍스트. flags 생략 시 저항 플래그 없음. */
export function ctxOf(rng: CombatRng, flags: string = NO_FLAGS): PlayerDotContext {
  return { rng, now: NOW, flags }
}

/** 지정 방 플래그 비트만 세팅한 방. 두 resolver는 room.flags만 읽는다. */
export function roomWith(...bits: number[]): RoomNode {
  return makeRoom({ flags: roomFlags(...bits) })
}
