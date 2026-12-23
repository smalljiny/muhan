import { describe, expect, it } from 'vitest'
import type { CreatureInstance, RoomNode } from 'shared'
import { FIGHTER, SUB_DM } from '../combat/constants.js'
import { XCLOSD, XLOCKD } from './door.js'
import {
  evaluateGoDepartureGates,
  evaluateGoDestinationGates,
  GO_DEPARTURE_GATE_ORDER,
  GO_DEPARTURE_GATES,
  GO_DESTINATION_GATE_ORDER,
  GO_DESTINATION_GATES,
  type GoGate,
} from './goGates.js'
import { MDINVI, MPGUAR, PFAMIL, PINVIS, PSILNC } from './hexFlags.js'
import {
  evaluateDepartureGates,
  MOVE_DESTINATION_GATE_ORDER,
  RFAMIL,
  RONEPL,
  RONFML,
  RONMAR,
  XDAYON,
  XFEMAL,
  XFLYSP,
  XMALES,
  XNAKED,
  XNGHTO,
  XPGUAR,
  type MoveGateActor,
  type MoveGateInput,
} from './moveGates.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExit,
  makeRoom,
  NO_FLAGS,
  roomFlags,
} from './roomFixtures.testutil.js'

// 중립 이동자 — level 10·FIGHTER·플래그 없음·여성(2)·소지 무게 0·패거리 없음.
const actor: MoveGateActor = {
  characterId: 'me',
  level: 10,
  class: FIGHTER,
  flags: NO_FLAGS,
  gender: 2,
  carriedWeight: 0,
  familyId: 0,
  houseId: 0,
  isInvitedTo: () => false,
}

// 모든 게이트를 통과하는 중립 입력. 각 케이스는 한 게이트만 토글한다.
function baseInput(over: Partial<MoveGateInput> = {}): MoveGateInput {
  return {
    exit: makeExit('문'),
    sourceRoom: makeRoom(),
    targetRoom: makeRoom({ roomId: 2 }),
    actor,
    currentHour: 12,
    ...over,
  }
}

function withActor(over: Partial<MoveGateActor>): MoveGateActor {
  return { ...actor, ...over }
}

function monster(name: string, ...bits: number[]): CreatureInstance {
  return makeCreature(`m-${name}`, name, { flags: flagsHex(...bits) })
}

function sourceWith(...creatures: CreatureInstance[]): RoomNode {
  return makeRoom({ creatures })
}

/** 입력을 거부하는 게이트의 이름을 모두 모은다. */
function rejectingGates(gates: readonly GoGate[], input: MoveGateInput): string[] {
  return gates.filter((gate) => !gate.evaluate(input).ok).map((gate) => gate.name)
}

/** 고정 문구 사례 — `over`는 `gate` 하나만 거부하게 만든다. 문구는 원문 문자열로 적는다. */
interface FixedReasonCase {
  readonly gate: string
  readonly over: Partial<MoveGateInput>
  readonly reason: string
}

describe('go 게이트 순서', () => {
  it('출발 측은 무소지가 성별보다 앞이다', () => {
    // command6.c:159 무소지 → command6.c:164 여성 전용 → command6.c:169 남성 전용
    expect(GO_DEPARTURE_GATE_ORDER).toEqual([
      'dangling',
      '침묵',
      '전투',
      'XLOCKD',
      'XCLOSD',
      '비행',
      '시간',
      '경비',
      '무소지',
      '성별',
    ])
  })

  it('목적지 측은 이동 목적지 순서와 같다', () => {
    // command6.c:253-291
    expect(GO_DESTINATION_GATE_ORDER).toEqual(MOVE_DESTINATION_GATE_ORDER)
  })

  it('XNAKED + XFEMAL 출구에서 남성·소지자에게 go는 무소지, move는 성별 문구를 낸다', () => {
    const input = baseInput({
      exit: makeExit('문', exitFlags(XNAKED, XFEMAL)),
      actor: withActor({ gender: 1, carriedWeight: 5 }),
    })
    // command6.c:159
    expect(evaluateGoDepartureGates(input)).toEqual({
      ok: false,
      reason: '뭘 가지고는 들어갈 수 없습니다.',
    })
    // command2.c:428
    expect(evaluateDepartureGates(input)).toEqual({
      ok: false,
      reason: '여성만 들어갈수 있습니다. 여탕인가~~',
    })
  })
})

describe('go 문구 선택 — 출발 측', () => {
  it('중립 입력은 통과한다', () => {
    expect(evaluateGoDepartureGates(baseInput())).toEqual({ ok: true })
  })

  it('dangling은 지도 없음 문구다', () => {
    // command6.c:247
    expect(evaluateGoDepartureGates(baseInput({ targetRoom: undefined }))).toEqual({
      ok: false,
      reason: '그 방향의 지도가 없습니다.',
    })
  })

  it('XNGHTO 출구는 낮에 밤 전용 문구, XDAYON 출구는 밤에 낮 전용 문구다', () => {
    // command6.c:133
    expect(
      evaluateGoDepartureGates(
        baseInput({ exit: makeExit('문', exitFlags(XNGHTO)), currentHour: 12 }),
      ),
    ).toEqual({ ok: false, reason: '그 출구는 밤에만 갈 수 있습니다.' })
    // command6.c:138
    expect(
      evaluateGoDepartureGates(
        baseInput({ exit: makeExit('문', exitFlags(XDAYON)), currentHour: 2 }),
      ),
    ).toEqual({ ok: false, reason: '그 출구로는 낮에만 갈 수 있습니다.' })
  })

  it('XFEMAL 남성은 여성 전용, XMALES 여성·미설정은 남성 전용 문구다', () => {
    // command6.c:165
    expect(
      evaluateGoDepartureGates(
        baseInput({ exit: makeExit('문', exitFlags(XFEMAL)), actor: withActor({ gender: 1 }) }),
      ),
    ).toEqual({ ok: false, reason: '여성만 들어갈 수 있습니다. 여탕인가~~' })
    // command6.c:170
    for (const gender of [2, undefined]) {
      expect(
        evaluateGoDepartureGates(
          baseInput({ exit: makeExit('문', exitFlags(XMALES)), actor: withActor({ gender }) }),
        ),
      ).toEqual({ ok: false, reason: '남성만 들어갈 수 있습니다.' })
    }
  })

  it('경비: PINVIS 없는 이동자는 첫 MPGUAR 몬스터 이름으로 막힌다', () => {
    const input = baseInput({
      exit: makeExit('문', exitFlags(XPGUAR)),
      sourceRoom: sourceWith(monster('토끼'), monster('문지기', MPGUAR), monster('경비병', MPGUAR)),
    })
    // command6.c:147
    expect(evaluateGoDepartureGates(input)).toEqual({
      ok: false,
      reason: '문지기가 당신의 길을 막습니다.',
    })
  })

  it('경비: 투명 이동자는 MDINVI 몬스터만 막는다', () => {
    const invisible = withActor({ flags: flagsHex(PINVIS) })
    const exit = makeExit('문', exitFlags(XPGUAR))
    // command6.c:151
    expect(
      evaluateGoDepartureGates(
        baseInput({
          exit,
          actor: invisible,
          sourceRoom: sourceWith(monster('문지기', MPGUAR), monster('파수꾼', MPGUAR, MDINVI)),
        }),
      ),
    ).toEqual({ ok: false, reason: '파수꾼이 당신의 길을 막습니다.' })
    expect(
      evaluateGoDepartureGates(
        baseInput({ exit, actor: invisible, sourceRoom: sourceWith(monster('문지기', MPGUAR)) }),
      ),
    ).toEqual({ ok: true })
  })

  it('경비: class ≥ SUB_DM은 통과한다', () => {
    // command6.c:146
    expect(
      evaluateGoDepartureGates(
        baseInput({
          exit: makeExit('문', exitFlags(XPGUAR)),
          actor: withActor({ class: SUB_DM }),
          sourceRoom: sourceWith(monster('문지기', MPGUAR)),
        }),
      ),
    ).toEqual({ ok: true })
  })
})

describe('go 문구 선택 — 목적지 측', () => {
  it('중립 입력은 통과한다', () => {
    expect(evaluateGoDestinationGates(baseInput())).toEqual({ ok: true })
  })

  it('레벨 하한은 lolevel, 상한은 hilevel + 1을 표시한다', () => {
    // command6.c:254
    expect(
      evaluateGoDestinationGates(baseInput({ targetRoom: makeRoom({ roomId: 2, lolevel: 20 }) })),
    ).toEqual({ ok: false, reason: '레벨 20 이상이어야 그 곳으로 갈 수 있습니다.' })
    // command6.c:260
    expect(
      evaluateGoDestinationGates(
        baseInput({
          targetRoom: makeRoom({ roomId: 2, hilevel: 10 }),
          actor: withActor({ level: 11 }),
        }),
      ),
    ).toEqual({ ok: false, reason: '그곳으로 갈려면 레벨 11이하여야만 합니다.' })
  })
})

describe('go 고정 문구 — 한 게이트만 거부하는 입력', () => {
  const departureCases: FixedReasonCase[] = [
    {
      gate: '침묵',
      over: { actor: withActor({ flags: flagsHex(PSILNC) }) },
      reason: '당신은 움직일 수가 없습니다.', // command6.c:108
    },
    {
      gate: '전투',
      over: { sourceRoom: sourceWith(makeCreature('m-늑대', '늑대', { enemies: ['me'] })) },
      reason: '싸우는 중에는 이동할 수 없습니다.', // command6.c:113
    },
    {
      gate: 'XLOCKD',
      over: { exit: makeExit('문', exitFlags(XLOCKD)) },
      reason: '그 출구는 잠겨 있습니다.', // command6.c:118
    },
    {
      gate: 'XCLOSD',
      over: { exit: makeExit('문', exitFlags(XCLOSD)) },
      reason: '그 출구는 닫혀 있습니다.', // command6.c:122
    },
    {
      gate: '비행',
      over: { exit: makeExit('문', exitFlags(XFLYSP)) },
      reason: '그곳에는 날아서만 갈 수 있습니다.', // command6.c:127
    },
    {
      gate: '무소지',
      over: { exit: makeExit('문', exitFlags(XNAKED)), actor: withActor({ carriedWeight: 5 }) },
      reason: '뭘 가지고는 들어갈 수 없습니다.', // command6.c:160
    },
  ]

  it.each(departureCases)('출발 측 $gate: $reason', ({ gate, over, reason }) => {
    const input = baseInput(over)
    expect(rejectingGates(GO_DEPARTURE_GATES, input)).toEqual([gate])
    expect(evaluateGoDepartureGates(input)).toEqual({ ok: false, reason })
  })

  const destinationCases: FixedReasonCase[] = [
    {
      gate: '정원',
      over: {
        targetRoom: makeRoom({
          roomId: 2,
          flags: roomFlags(RONEPL),
          occupants: new Set(['other']),
        }),
      },
      reason: '그 방에 있는 사용자가 너무 많습니다.', // command6.c:267
    },
    {
      gate: '패거리',
      over: { targetRoom: makeRoom({ roomId: 2, flags: roomFlags(RFAMIL) }) },
      reason: '그곳에는 패거리 가입자만 갈 수 있습니다.', // command6.c:271
    },
    {
      // 가입자지만 패거리 번호가 방 special과 다르다.
      gate: '패거리전용',
      over: {
        targetRoom: makeRoom({ roomId: 2, flags: roomFlags(RFAMIL, RONFML), special: 3 }),
        actor: withActor({ flags: flagsHex(PFAMIL), familyId: 2 }),
      },
      reason: '그곳은 당신이 갈 수 없는 곳입니다.', // command6.c:275
    },
    {
      gate: '결혼',
      over: { targetRoom: makeRoom({ roomId: 2, flags: roomFlags(RONMAR), special: 7 }) },
      reason: '그곳은 사유지입니다.', // command6.c:289
    },
  ]

  it.each(destinationCases)('목적지 측 $gate: $reason', ({ gate, over, reason }) => {
    const input = baseInput(over)
    expect(rejectingGates(GO_DESTINATION_GATES, input)).toEqual([gate])
    expect(evaluateGoDestinationGates(input)).toEqual({ ok: false, reason })
  })
})
