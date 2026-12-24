/**
 * 캐릭터 스키마 테스트의 바탕 문서 — test-only.
 *
 * `*.testutil.ts` glob으로 dist·커버리지에서 제외한다.
 */

import type { Character } from './index.js'

/** 유효한 캐릭터 문서를 만든다. 부를 때마다 배열과 객체까지 새로 만든다. */
export function validCharacter(overrides: Partial<Character> = {}): Character {
  return {
    _id: 'char-1',
    accountId: 'acc-1',
    name: '타이',
    class: 3,
    race: 1,
    stats: [10, 12, 14, 8, 16],
    gold: 500,
    currentRoom: 1,
    hpCurrent: 54,
    mpCurrent: 50,
    level: 1,
    experience: 0,
    // 지식 비트마스크(uint8[16]=128비트)와 realm 누적경험치[4]. v5에서 required로 도입.
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 8,
    status: 'active',
    alignment: 1,
    // 완치 일일 카운터. v7에서 required로 도입.
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...overrides,
  }
}
