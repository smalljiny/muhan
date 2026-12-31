import { describe, it, expect, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { makeCreature, makeItem, makeRoom, flagsHex, NO_FLAGS } from './roomFixtures.testutil.js'
import {
  PDMINV,
  PDINVI,
  MINVIS,
  MHIDDN,
  OINVIS,
  OHIDDN,
  OSCENE,
  PHIDDN,
  PINVIS,
} from './hexFlags.js'
import {
  resolveRoomCreature,
  resolveRoomItem,
  createRoomPlayerResolver,
  resolveRoomCreatureById,
  resolveRoomItemById,
  createRoomPlayerByIdResolver,
} from './roomTargetResolvers.js'

/**
 * 방 스코프 리졸버 2종 — 오라클 `creature.c:29-60 find_crt`의 가시성 게이트 + 순수 매처 위임.
 *
 * 게이트가 `match++` **앞**에 있다는 것이 이 테스트 스위트의 핵심 단정이다 — 걸린 후보는 서수
 * 슬롯을 소모하지 않는다. 서수 케이스는 게이트를 mock으로 제거하지 않고 실제 게이트를 통과하는
 * 입력으로 구성한다(`.harness/rules/testing.md` 다층 guard 원칙).
 */

/** CARETAKER(초인) 클래스 인덱스 — mtype.h:103. 테스트가 구현 상수를 재사용하지 않고 독립적으로 옮겨 적는다. */
const CARETAKER_CLASS = 10

/** 플레이어 리졸버 기본 관찰자 — 방 밖 id, 감지 없음. 점유자 flags 리졸버는 전원 빈 hex다. */
const OBSERVER = { characterId: 'observer', flags: NO_FLAGS }
const NO_ACTOR_FLAGS = (): string => NO_FLAGS

function roomWithCreatures(...creatures: RoomNode['creatures']): RoomNode {
  return makeRoom({ creatures })
}

describe('resolveRoomCreature — DM 투명 게이트(class >= CARETAKER && PDMINV 결합)', () => {
  it('class >= CARETAKER이고 PDMINV면 후보에서 스킵한다', () => {
    const room = roomWithCreatures(
      makeCreature('c-dm', '고블린', { class: CARETAKER_CLASS, flags: flagsHex(PDMINV) }),
      makeCreature('c-normal', '고블린'),
    )

    expect(resolveRoomCreature(room, '고블린', NO_FLAGS)?.instanceId).toBe('c-normal')
  })

  it('class = CARETAKER이지만 PDMINV 미보유면 후보로 남는다(결합 조건 — 실측 52마리 미스킵 lock)', () => {
    const room = roomWithCreatures(
      makeCreature('c-caretaker', '고블린', { class: CARETAKER_CLASS, flags: NO_FLAGS }),
    )

    expect(resolveRoomCreature(room, '고블린', NO_FLAGS)?.instanceId).toBe('c-caretaker')
  })

  it('PDMINV 보유지만 class < CARETAKER면 후보로 남는다(결합 조건 반대 방향)', () => {
    const room = roomWithCreatures(
      makeCreature('c-invis-dm', '고블린', {
        class: CARETAKER_CLASS - 1,
        flags: flagsHex(PDMINV),
      }),
    )

    expect(resolveRoomCreature(room, '고블린', NO_FLAGS)?.instanceId).toBe('c-invis-dm')
  })

  it('DM 투명 후보는 서수 슬롯도 소모하지 않는다(게이트가 match++ 앞)', () => {
    const room = roomWithCreatures(
      makeCreature('c-dm', '고블린', { class: CARETAKER_CLASS, flags: flagsHex(PDMINV) }),
      makeCreature('c-1', '고블린'),
      makeCreature('c-2', '고블린'),
    )

    expect(resolveRoomCreature(room, '고블린', NO_FLAGS, 1)?.instanceId).toBe('c-1')
    expect(resolveRoomCreature(room, '고블린', NO_FLAGS, 2)?.instanceId).toBe('c-2')
    expect(resolveRoomCreature(room, '고블린', NO_FLAGS, 3)).toBeUndefined()
  })
})

describe('resolveRoomCreature — MINVIS 게이트와 관찰자 PDINVI 예외', () => {
  it('MINVIS 몬스터는 PDINVI 미보유 관찰자에게 해석되지 않는다', () => {
    const room = roomWithCreatures(makeCreature('c-invis', '유령', { flags: flagsHex(MINVIS) }))

    expect(resolveRoomCreature(room, '유령', NO_FLAGS)).toBeUndefined()
  })

  it('MINVIS 몬스터도 PDINVI 보유 관찰자에게는 해석된다', () => {
    const room = roomWithCreatures(makeCreature('c-invis', '유령', { flags: flagsHex(MINVIS) }))

    expect(resolveRoomCreature(room, '유령', flagsHex(PDINVI))?.instanceId).toBe('c-invis')
  })

  it('MINVIS 없는 몬스터는 관찰자 flags와 무관하게 해석된다', () => {
    const room = roomWithCreatures(makeCreature('c-plain', '유령'))

    expect(resolveRoomCreature(room, '유령', NO_FLAGS)?.instanceId).toBe('c-plain')
    expect(resolveRoomCreature(room, '유령', flagsHex(PDINVI))?.instanceId).toBe('c-plain')
  })
})

describe('resolveRoomCreature — 서수 × 가시성 교차', () => {
  // 세 후보가 **같은 질의에 전부 매치**해야 필터-후-매칭 구현(매칭 뒤 게이트 적용)이 실패한다.
  const invisibleMiddle = (): RoomNode =>
    roomWithCreatures(
      makeCreature('c-a', '고블린'),
      makeCreature('c-b', '고블린', { flags: flagsHex(MINVIS) }),
      makeCreature('c-c', '고블린'),
    )

  it('PDINVI 미보유 관찰자에게 ordinal=2는 숨은 B를 건너뛰고 C를 준다', () => {
    expect(resolveRoomCreature(invisibleMiddle(), '고블린', NO_FLAGS, 2)?.instanceId).toBe('c-c')
  })

  it('PDINVI 미보유 관찰자에게 ordinal=3은 미달이다(숨은 후보가 슬롯을 채우지 않음)', () => {
    expect(resolveRoomCreature(invisibleMiddle(), '고블린', NO_FLAGS, 3)).toBeUndefined()
  })

  it('PDINVI 보유 관찰자에게는 같은 방에서 ordinal=2가 B를 준다(예외 통과로 슬롯 복원)', () => {
    const observer = flagsHex(PDINVI)
    expect(resolveRoomCreature(invisibleMiddle(), '고블린', observer, 2)?.instanceId).toBe('c-b')
    expect(resolveRoomCreature(invisibleMiddle(), '고블린', observer, 3)?.instanceId).toBe('c-c')
  })
})

describe('resolveRoomCreature — 매칭 규칙은 순수 매처에 위임한다', () => {
  it('별칭(keys)으로만 일치하는 후보도 해석된다', () => {
    const room = roomWithCreatures(makeCreature('c-1', '작은 거미', { keys: ['거미'] }))

    expect(resolveRoomCreature(room, '거미', NO_FLAGS)?.instanceId).toBe('c-1')
  })

  it('접두가 아니면 해석되지 않고, ordinal 기본값은 1이다', () => {
    const room = roomWithCreatures(makeCreature('c-1', '고블린'), makeCreature('c-2', '고블린'))

    expect(resolveRoomCreature(room, '오크', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomCreature(room, '고블린', NO_FLAGS)?.instanceId).toBe('c-1')
  })

  it('입력 방·몬스터 배열을 변형하지 않는다(순수)', () => {
    const room = roomWithCreatures(
      makeCreature('c-dm', '고블린', { class: CARETAKER_CLASS, flags: flagsHex(PDMINV) }),
      makeCreature('c-1', '고블린'),
    )
    const before = room.creatures.map((c) => c.instanceId)

    resolveRoomCreature(room, '고블린', NO_FLAGS, 2)

    expect(room.creatures.map((c) => c.instanceId)).toEqual(before)
  })

  // 삽입이 오라클 순서를 만든다(모듈 헤더 참조) — 오라클 `add_crt_rom`(room.c:246-261)처럼 스폰·리스폰·
  // 침공·소환이 `insertCreature`로 이름 순서 자리에 넣는다. 리졸버는 그 배열 순서를 그대로 서수로 쓰며
  // 다시 정렬하지 않는다 — 파일 순서로 시작한 방은 전체 정렬과 다를 수 있으므로 누가 `.sort()`를 넣으면
  // 오라클과 어긋난다. 그래서 배열을 일부러 비정렬로 두고 배열 순서를 단언한다. (플레이어 쪽은 아래 별도 케이스가 잡는다.)
  it('서수는 room.creatures 배열 순서를 따르고 리졸버는 다시 정렬하지 않는다', () => {
    // 이름 순이라면 '고블린'이 '고블린 대장'보다 앞서지만, 배열(예: 파일 순서 초기 로드)은 대장이 먼저다.
    const room = roomWithCreatures(
      makeCreature('c-boss', '고블린 대장'),
      makeCreature('c-mob', '고블린'),
    )

    expect(resolveRoomCreature(room, '고', NO_FLAGS, 1)?.instanceId).toBe('c-boss')
    expect(resolveRoomCreature(room, '고', NO_FLAGS, 2)?.instanceId).toBe('c-mob')
  })
})

describe('createRoomPlayerResolver', () => {
  const names: Record<string, string> = {
    'char-1': '테스토스',
    'char-2': '테이',
    'char-3': '타이',
  }
  const resolveName = (characterId: string): string | undefined => names[characterId]

  it('occupants 이름 접두로 characterId를 해석한다', () => {
    const resolve = createRoomPlayerResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-1', 'char-2', 'char-3']) })

    expect(resolve(room, '테스', OBSERVER)).toBe('char-1')
    expect(resolve(room, '타', OBSERVER)).toBe('char-3')
    expect(resolve(room, '없는이름', OBSERVER)).toBeUndefined()
  })

  it('ordinal을 크리처 리졸버와 동일 규칙으로 처리한다', () => {
    const resolve = createRoomPlayerResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-1', 'char-2']) })

    expect(resolve(room, '테', OBSERVER)).toBe('char-1')
    expect(resolve(room, '테', OBSERVER, 1)).toBe('char-1')
    expect(resolve(room, '테', OBSERVER, 2)).toBe('char-2')
    expect(resolve(room, '테', OBSERVER, 3)).toBeUndefined()
  })

  // 오라클 `add_ply_rom`(room.c:58-72)은 first_ply에 strcmp 이름 정렬로 삽입하므로 서수가 EUC-KR
  // 바이트 사전순이다. 리졸버는 Set 도착 순서와 무관하게 이름 순서로 읽는다.
  it('서수는 도착 순서와 무관하게 이름(EUC-KR 바이트) 순서를 따른다', () => {
    const resolve = createRoomPlayerResolver(resolveName, NO_ACTOR_FLAGS)
    // '테이'(char-2)가 먼저 도착해도 둘째 글자 '스'(BDBA) < '이'(C0CC)라 '테스토스'(char-1)가 앞선다.
    const room = makeRoom({ occupants: new Set(['char-2', 'char-1']) })

    expect(resolve(room, '테', OBSERVER, 1)).toBe('char-1')
    expect(resolve(room, '테', OBSERVER, 2)).toBe('char-2')
  })

  it('이름이 해석되지 않는 점유자는 후보에서 빠지고 서수 슬롯도 소모하지 않는다', () => {
    const resolve = createRoomPlayerResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['ghost', 'char-1', 'char-2']) })

    expect(resolve(room, '테', OBSERVER)).toBe('char-1')
    expect(resolve(room, '테', OBSERVER, 2)).toBe('char-2')
    expect(resolve(room, '테', OBSERVER, 3)).toBeUndefined()
  })

  it('빈 문자열 이름을 돌려주는 점유자도 후보에서 빠진다', () => {
    const resolve = createRoomPlayerResolver(
      (id) => (id === 'blank' ? '' : names[id]),
      NO_ACTOR_FLAGS,
    )
    const room = makeRoom({ occupants: new Set(['blank', 'char-1']) })

    expect(resolve(room, '테', OBSERVER)).toBe('char-1')
  })

  it('주입된 이름 리졸버에만 위임한다(자체 조회 경로 없음)', () => {
    const spy = vi.fn((characterId: string) => names[characterId])
    const resolve = createRoomPlayerResolver(spy, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-1']) })

    expect(resolve(room, '테', OBSERVER)).toBe('char-1')
    expect(spy).toHaveBeenCalledWith('char-1')
  })

  it('입력 방·occupants를 변형하지 않는다(순수)', () => {
    const resolve = createRoomPlayerResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-1', 'char-2']) })

    resolve(room, '테', OBSERVER, 2)

    expect([...room.occupants]).toEqual(['char-1', 'char-2'])
  })
})

/**
 * 방 아이템 리졸버 — 오라클 `object.c:143-147 find_obj`. OINVIS 게이트가 `match++` 앞이라 관찰자가
 * PDINVI가 없으면 투명 아이템은 서수 슬롯을 차지하지 않는다. OHIDDN은 `find_obj`가 보지 않는다.
 */
describe('resolveRoomItem', () => {
  it('이름 접두로 방 아이템을 고르고 room.items의 같은 참조를 돌려준다', () => {
    const coin = makeItem('i-coin', '금화 5개')
    const room = makeRoom({ items: [makeItem('i-sword', '단검'), coin] })

    expect(resolveRoomItem(room, '금화', NO_FLAGS)).toBe(coin)
  })

  it('별칭(keys) 접두로도 고른다', () => {
    const coin = { ...makeItem('i-coin', '금화 5개'), keys: ['동전', '돈', '금'] }
    const room = makeRoom({ items: [coin] })

    expect(resolveRoomItem(room, '동', NO_FLAGS)).toBe(coin)
  })

  it('서수는 room.items 배열 순서를 따른다(D11)', () => {
    const room = makeRoom({
      items: [makeItem('i-1', '동전'), makeItem('i-2', '동전'), makeItem('i-3', '동전')],
    })

    expect(resolveRoomItem(room, '동전', NO_FLAGS, 1)?.instanceId).toBe('i-1')
    expect(resolveRoomItem(room, '동전', NO_FLAGS, 2)?.instanceId).toBe('i-2')
    expect(resolveRoomItem(room, '동전', NO_FLAGS, 3)?.instanceId).toBe('i-3')
    expect(resolveRoomItem(room, '동전', NO_FLAGS, 4)).toBeUndefined()
  })

  it('매치가 없으면 undefined', () => {
    const room = makeRoom({ items: [makeItem('i-1', '단검')] })

    expect(resolveRoomItem(room, '동전', NO_FLAGS)).toBeUndefined()
  })

  it('OINVIS 아이템은 PDINVI 없는 관찰자에게 후보가 아니며 서수 슬롯을 차지하지 않는다', () => {
    const room = makeRoom({
      items: [makeItem('i-invis', '동전', flagsHex(OINVIS)), makeItem('i-visible', '동전')],
    })

    expect(resolveRoomItem(room, '동전', NO_FLAGS, 1)?.instanceId).toBe('i-visible')
    expect(resolveRoomItem(room, '동전', NO_FLAGS, 2)).toBeUndefined()
  })

  it('OINVIS 아이템도 PDINVI 관찰자에게는 후보로 남아 서수 슬롯을 차지한다', () => {
    const room = makeRoom({
      items: [makeItem('i-invis', '동전', flagsHex(OINVIS)), makeItem('i-visible', '동전')],
    })

    expect(resolveRoomItem(room, '동전', flagsHex(PDINVI), 1)?.instanceId).toBe('i-invis')
    expect(resolveRoomItem(room, '동전', flagsHex(PDINVI), 2)?.instanceId).toBe('i-visible')
  })

  it('OHIDDN 아이템은 후보로 남는다(find_obj가 검사하지 않음)', () => {
    const room = makeRoom({ items: [makeItem('i-hidden', '동전', flagsHex(OHIDDN))] })

    expect(resolveRoomItem(room, '동전', NO_FLAGS)?.instanceId).toBe('i-hidden')
  })

  it('중첩 contains 안의 아이템은 후보가 아니다(방 바닥 목록만)', () => {
    const room = makeRoom({
      items: [makeItem('i-bag', '자루', NO_FLAGS, [makeItem('i-inner', '동전')])],
    })

    expect(resolveRoomItem(room, '동전', NO_FLAGS)).toBeUndefined()
  })

  it('room과 room.items를 변형하지 않는다', () => {
    const items = [makeItem('i-invis', '동전', flagsHex(OINVIS)), makeItem('i-visible', '동전')]
    const room = makeRoom({ items })
    const snapshot = structuredClone(items)

    resolveRoomItem(room, '동전', NO_FLAGS, 1)

    expect(room.items).toBe(items)
    expect(room.items).toEqual(snapshot)
  })
})

/**
 * id 리졸버 3종 — 이름 리졸버의 가시성 게이트·후보 자격을 지키면서 id **완전 일치**로 찾는다.
 * id 지목은 대상 해석 단계만 바꾸므로(D3) 게이트에 걸린 개체는 id가 맞아도 찾히지 않아야 한다.
 * 몬스터와 물건의 id 지목은 숨은 개체(MHIDDN, OHIDDN)도 거른다. 이름 지목은 숨은 개체를 찾는다.
 */
describe('resolveRoomCreatureById', () => {
  it('id가 완전 일치하는 몬스터를 room.creatures 원소 참조 그대로 돌려준다', () => {
    const target = makeCreature('c-2', '고블린')
    const room = roomWithCreatures(makeCreature('c-1', '고블린'), target)

    expect(resolveRoomCreatureById(room, 'c-2', NO_FLAGS)).toBe(target)
  })

  it('없는 id·접두만 맞는 id는 undefined', () => {
    const room = roomWithCreatures(makeCreature('c-10', '고블린'))

    expect(resolveRoomCreatureById(room, 'c-99', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomCreatureById(room, 'c-1', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomCreatureById(room, '', NO_FLAGS)).toBeUndefined()
  })

  it('DM 투명(class >= CARETAKER && PDMINV) 몬스터는 id가 맞아도 undefined', () => {
    const room = roomWithCreatures(
      makeCreature('c-dm', '고블린', { class: CARETAKER_CLASS, flags: flagsHex(PDMINV) }),
    )

    expect(resolveRoomCreatureById(room, 'c-dm', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomCreatureById(room, 'c-dm', flagsHex(PDINVI))).toBeUndefined()
  })

  it('DM 투명 결합 조건의 한쪽만 참이면 id로 찾힌다', () => {
    const room = roomWithCreatures(
      makeCreature('c-caretaker', '고블린', { class: CARETAKER_CLASS, flags: NO_FLAGS }),
      makeCreature('c-bit', '고블린', { class: CARETAKER_CLASS - 1, flags: flagsHex(PDMINV) }),
    )

    expect(resolveRoomCreatureById(room, 'c-caretaker', NO_FLAGS)?.instanceId).toBe('c-caretaker')
    expect(resolveRoomCreatureById(room, 'c-bit', NO_FLAGS)?.instanceId).toBe('c-bit')
  })

  it('MINVIS 몬스터는 PDINVI 없는 관찰자에게 undefined, PDINVI 관찰자에게는 찾힌다', () => {
    const room = roomWithCreatures(makeCreature('c-invis', '유령', { flags: flagsHex(MINVIS) }))

    expect(resolveRoomCreatureById(room, 'c-invis', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomCreatureById(room, 'c-invis', flagsHex(PDINVI))?.instanceId).toBe('c-invis')
  })

  it.each([
    { observer: 'PDINVI 없음', observerFlags: NO_FLAGS },
    { observer: 'PDINVI 있음', observerFlags: flagsHex(PDINVI) },
  ])(
    'MHIDDN(숨은) 몬스터는 id로 찾히지 않고 이름으로는 찾힌다 ($observer)',
    ({ observerFlags }) => {
      const hidden = makeCreature('c-hidden', '고블린', { flags: flagsHex(MHIDDN) })
      const room = roomWithCreatures(hidden)

      expect(resolveRoomCreatureById(room, 'c-hidden', observerFlags)).toBeUndefined()
      expect(resolveRoomCreature(room, '고블린', observerFlags)).toBe(hidden)
    },
  )

  it('같은 이름의 숨은 몬스터가 앞에 있어도 보이는 몬스터가 id로 찾히고 이름 서수는 숨은 쪽부터 센다', () => {
    const hidden = makeCreature('c-hidden', '고블린', { flags: flagsHex(MHIDDN) })
    const visible = makeCreature('c-visible', '고블린')
    const room = roomWithCreatures(hidden, visible)

    expect(resolveRoomCreatureById(room, 'c-visible', NO_FLAGS)).toBe(visible)
    expect(resolveRoomCreature(room, '고블린', NO_FLAGS, 1)).toBe(hidden)
    expect(resolveRoomCreature(room, '고블린', NO_FLAGS, 2)).toBe(visible)
  })

  it('room과 하위 배열을 변형하지 않는다', () => {
    const room = roomWithCreatures(
      makeCreature('c-dm', '고블린', { class: CARETAKER_CLASS, flags: flagsHex(PDMINV) }),
      makeCreature('c-1', '고블린'),
    )
    const creatures = room.creatures
    const snapshot = structuredClone(room)

    resolveRoomCreatureById(room, 'c-1', NO_FLAGS)
    resolveRoomCreatureById(room, 'c-dm', NO_FLAGS)

    expect(room.creatures).toBe(creatures)
    expect(room).toEqual(snapshot)
  })
})

describe('resolveRoomItemById', () => {
  it('id가 완전 일치하는 아이템을 room.items 원소 참조 그대로 돌려준다', () => {
    const coin = makeItem('i-coin', '금화 5개')
    const room = makeRoom({ items: [makeItem('i-sword', '단검'), coin] })

    expect(resolveRoomItemById(room, 'i-coin', NO_FLAGS)).toBe(coin)
  })

  it('없는 id·접두만 맞는 id는 undefined', () => {
    const room = makeRoom({ items: [makeItem('i-coin', '금화')] })

    expect(resolveRoomItemById(room, 'i-none', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomItemById(room, 'i-co', NO_FLAGS)).toBeUndefined()
  })

  it('OINVIS 아이템은 PDINVI 관찰자일 때만 후보다', () => {
    const invis = makeItem('i-invis', '동전', flagsHex(OINVIS))
    const room = makeRoom({ items: [invis] })

    expect(resolveRoomItemById(room, 'i-invis', NO_FLAGS)).toBeUndefined()
    expect(resolveRoomItemById(room, 'i-invis', flagsHex(PDINVI))).toBe(invis)
  })

  it.each([
    { observer: 'PDINVI 없음', observerFlags: NO_FLAGS },
    { observer: 'PDINVI 있음', observerFlags: flagsHex(PDINVI) },
  ])(
    'OHIDDN(숨은) 아이템은 id로 찾히지 않고 이름으로는 찾힌다 ($observer)',
    ({ observerFlags }) => {
      const hidden = makeItem('i-hidden', '동전', flagsHex(OHIDDN))
      const room = makeRoom({ items: [hidden] })

      expect(resolveRoomItemById(room, 'i-hidden', observerFlags)).toBeUndefined()
      expect(resolveRoomItem(room, '동전', observerFlags)).toBe(hidden)
    },
  )

  it('같은 이름의 숨은 아이템이 앞에 있어도 보이는 아이템이 id로 찾히고 이름 서수는 숨은 쪽부터 센다', () => {
    const hidden = makeItem('i-hidden', '동전', flagsHex(OHIDDN))
    const visible = makeItem('i-visible', '동전')
    const room = makeRoom({ items: [hidden, visible] })

    expect(resolveRoomItemById(room, 'i-visible', NO_FLAGS)).toBe(visible)
    expect(resolveRoomItem(room, '동전', NO_FLAGS, 1)).toBe(hidden)
    expect(resolveRoomItem(room, '동전', NO_FLAGS, 2)).toBe(visible)
  })

  it('장면물(OSCENE)은 id로 찾힌다', () => {
    const scene = makeItem('i-scene', '표지판', flagsHex(OSCENE))
    const room = makeRoom({ items: [scene] })

    expect(resolveRoomItemById(room, 'i-scene', NO_FLAGS)).toBe(scene)
  })

  it('중첩 contains 안의 아이템은 id로도 찾히지 않는다(방 바닥 목록만)', () => {
    const room = makeRoom({
      items: [makeItem('i-bag', '자루', NO_FLAGS, [makeItem('i-inner', '동전')])],
    })

    expect(resolveRoomItemById(room, 'i-inner', NO_FLAGS)).toBeUndefined()
  })

  it('room과 room.items를 변형하지 않는다', () => {
    const items = [makeItem('i-invis', '동전', flagsHex(OINVIS)), makeItem('i-visible', '동전')]
    const room = makeRoom({ items })
    const snapshot = structuredClone(room)

    resolveRoomItemById(room, 'i-visible', NO_FLAGS)
    resolveRoomItemById(room, 'i-invis', NO_FLAGS)

    expect(room.items).toBe(items)
    expect(room).toEqual(snapshot)
  })
})

describe('createRoomPlayerByIdResolver', () => {
  const names: Record<string, string> = {
    'char-1': '가람',
    'char-2': '가람별',
    blank: '',
  }
  const resolveName = (characterId: string): string | undefined => names[characterId]

  it('방 점유자이고 이름이 해석되는 characterId를 그대로 돌려준다', () => {
    const resolve = createRoomPlayerByIdResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-1', 'char-2']) })

    expect(resolve(room, 'char-1', OBSERVER)).toBe('char-1')
    expect(resolve(room, 'char-2', OBSERVER)).toBe('char-2')
  })

  it('접두 매칭을 하지 않는다 — id 완전 일치만, 이름으로도 지목되지 않는다', () => {
    const resolve = createRoomPlayerByIdResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-2']) })

    expect(resolve(room, 'char-', OBSERVER)).toBeUndefined()
    expect(resolve(room, '가람', OBSERVER)).toBeUndefined()
    expect(resolve(room, '가람별', OBSERVER)).toBeUndefined()
  })

  it('방에 없는 id는 이름이 해석돼도 undefined', () => {
    const resolve = createRoomPlayerByIdResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-2']) })

    expect(resolve(room, 'char-1', OBSERVER)).toBeUndefined()
  })

  it('이름 미해석(undefined)·빈 문자열 이름 점유자는 undefined', () => {
    const resolve = createRoomPlayerByIdResolver(resolveName, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['ghost', 'blank', 'char-1']) })

    expect(resolve(room, 'ghost', OBSERVER)).toBeUndefined()
    expect(resolve(room, 'blank', OBSERVER)).toBeUndefined()
    expect(resolve(room, 'char-1', OBSERVER)).toBe('char-1')
  })

  it('주입된 이름 리졸버에만 위임한다', () => {
    const spy = vi.fn((characterId: string) => names[characterId])
    const resolve = createRoomPlayerByIdResolver(spy, NO_ACTOR_FLAGS)
    const room = makeRoom({ occupants: new Set(['char-1']) })

    expect(resolve(room, 'char-1', OBSERVER)).toBe('char-1')
    expect(spy).toHaveBeenCalledWith('char-1')
  })

  it('room과 occupants를 변형하지 않는다', () => {
    const resolve = createRoomPlayerByIdResolver(resolveName, NO_ACTOR_FLAGS)
    const occupants = new Set(['char-1', 'ghost'])
    const room = makeRoom({ occupants })
    const snapshot = structuredClone(room)

    resolve(room, 'char-1', OBSERVER)
    resolve(room, 'ghost', OBSERVER)

    expect(room.occupants).toBe(occupants)
    expect(room).toEqual(snapshot)
  })
})

/**
 * 플레이어 리졸버 투명 게이트(스펙 §3.9 행 4, D12) — 오라클 `find_crt`(creature.c:44-46)의 가시성 판정을
 * `first_ply` 순회에도 적용한다. 관찰자에게 `isInvisibleTo`인 점유자(PINVIS, 관찰자 PDINVI 없음, 본인 아님)는
 * 매칭 **전에** 빠져 서수 슬롯을 소비하지 않는다. `find_crt`에 은신 게이트가 없으므로 PHIDDN은 거르지 않는다.
 */
describe('플레이어 리졸버 — 투명(PINVIS) 게이트', () => {
  const names: Record<string, string> = {
    caster: '가람',
    ghost: '테스토스',
    visible: '테이',
    hider: '테오',
  }
  const resolveName = (characterId: string): string | undefined => names[characterId]
  const actorFlags: Record<string, string> = {
    ghost: flagsHex(PINVIS),
    hider: flagsHex(PHIDDN),
  }
  const resolveFlags = (characterId: string): string => actorFlags[characterId] ?? NO_FLAGS
  const plain = { characterId: 'caster', flags: NO_FLAGS }
  const detector = { characterId: 'caster', flags: flagsHex(PDINVI) }

  it('PDINVI 없는 관찰자는 투명 점유자를 이름으로도 id로도 지목하지 못한다', () => {
    const byName = createRoomPlayerResolver(resolveName, resolveFlags)
    const byId = createRoomPlayerByIdResolver(resolveName, resolveFlags)
    const room = makeRoom({ occupants: new Set(['caster', 'ghost']) })

    expect(byName(room, '테스', plain)).toBeUndefined()
    expect(byId(room, 'ghost', plain)).toBeUndefined()
  })

  it('투명 후보는 서수 슬롯을 소비하지 않는다 — 앞에 있어도 ordinal 2는 다음 보이는 후보', () => {
    const resolve = createRoomPlayerResolver(resolveName, resolveFlags)
    const room = makeRoom({ occupants: new Set(['ghost', 'visible', 'hider']) })

    // 이름 순서는 '테스토스'(ghost, 투명) < '테오'(hider) < '테이'(visible)다.
    expect(resolve(room, '테', plain)).toBe('hider')
    expect(resolve(room, '테', plain, 2)).toBe('visible')
    expect(resolve(room, '테', plain, 3)).toBeUndefined()
  })

  it('PDINVI 관찰자는 투명 점유자를 이름·id로 지목하고 서수에도 센다', () => {
    const byName = createRoomPlayerResolver(resolveName, resolveFlags)
    const byId = createRoomPlayerByIdResolver(resolveName, resolveFlags)
    const room = makeRoom({ occupants: new Set(['ghost', 'visible']) })

    expect(byName(room, '테스', detector)).toBe('ghost')
    expect(byName(room, '테', detector, 2)).toBe('visible')
    expect(byId(room, 'ghost', detector)).toBe('ghost')
  })

  it('본인은 투명이어도 자기 이름·id로 자신을 지목한다', () => {
    const byName = createRoomPlayerResolver(resolveName, resolveFlags)
    const byId = createRoomPlayerByIdResolver(resolveName, resolveFlags)
    const room = makeRoom({ occupants: new Set(['ghost', 'visible']) })
    const self = { characterId: 'ghost', flags: flagsHex(PINVIS) }

    expect(byName(room, '테스', self)).toBe('ghost')
    expect(byName(room, '테', self, 2)).toBe('visible')
    expect(byId(room, 'ghost', self)).toBe('ghost')
  })

  it('은신(PHIDDN) 점유자는 감지 없는 관찰자에게도 지목된다 — find_crt에 은신 게이트가 없다', () => {
    const byName = createRoomPlayerResolver(resolveName, resolveFlags)
    const byId = createRoomPlayerByIdResolver(resolveName, resolveFlags)
    const room = makeRoom({ occupants: new Set(['caster', 'hider']) })

    expect(byName(room, '테오', plain)).toBe('hider')
    expect(byId(room, 'hider', plain)).toBe('hider')
  })

  it('점유자 flags는 주입된 리졸버로만 읽는다', () => {
    const spy = vi.fn(resolveFlags)
    const resolve = createRoomPlayerResolver(resolveName, spy)
    const room = makeRoom({ occupants: new Set(['ghost', 'visible']) })

    expect(resolve(room, '테', plain)).toBe('visible')
    expect(spy).toHaveBeenCalledWith('ghost')
  })

  it('관찰자가 PDINVI이거나 후보가 본인이면 점유자 flags를 읽지 않는다', () => {
    const spy = vi.fn(resolveFlags)
    const byName = createRoomPlayerResolver(resolveName, spy)
    const byId = createRoomPlayerByIdResolver(resolveName, spy)
    const room = makeRoom({ occupants: new Set(['ghost', 'visible']) })

    expect(byName(room, '테', detector)).toBe('ghost')
    expect(byId(room, 'ghost', { characterId: 'ghost', flags: NO_FLAGS })).toBe('ghost')
    expect(spy).not.toHaveBeenCalled()
  })
})
