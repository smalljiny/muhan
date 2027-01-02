import { describe, expect, it } from 'vitest'
import { MARRIAGE_TEXT, type ServerEvent } from 'shared'
import { FEMALE, MALE } from '../items/flags.js'
import { FINGER1 } from '../items/taxonomy.js'
import {
  idOf,
  marriageFrames,
  ringIdOf,
  useMarriageLiveWorld,
  type MarriageSeed,
} from './marriageLiveWorld.testutil.js'
import { WORLD_NOTICE_INTERVAL_SEC } from './worldNoticeCooldown.js'

/**
 * 결혼 라이브 월드 통합 테스트(marriage-commands 스펙 §3.10) — 실 소켓·실 Mongo에서 청혼부터 성혼·봐·사랑말·
 * 결혼반지·재접속·이혼까지 한 흐름으로 잇는다. 단계마다 접속자 넷이 받은 결혼 프레임을 모두 비교하므로, 받지 않아야
 * 할 사람의 빈 목록과 공지가 한 번뿐임도 함께 고정된다.
 */

/** 25세가 되는 첫 초(7 × 86400). */
const AGE_25 = 604_800
const RING_NAME = '다이아몬드 결혼반지'
const RING_SLOT = FINGER1 - 1

const A: MarriageSeed = {
  key: 'a',
  name: '견우',
  character: { gender: MALE, playedSeconds: AGE_25 },
  ring: true,
}
const B: MarriageSeed = {
  key: 'b',
  name: '직녀',
  character: { gender: FEMALE, playedSeconds: AGE_25 },
}
const C: MarriageSeed = {
  key: 'c',
  name: '돌쇠',
  character: { gender: MALE, playedSeconds: 0, noBroadcast: true },
}
const D: MarriageSeed = {
  key: 'd',
  name: '향단',
  character: { gender: FEMALE, playedSeconds: 0 },
  ring: true,
}

const MARRIED: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'married', first: A.name, second: B.name },
}
const DIVORCED: ServerEvent = {
  type: 'chat:notice',
  notice: { kind: 'divorced', first: B.name, second: A.name },
}

/** 전체 테스트를 병렬로 돌릴 때를 위한 여유. */
const TEST_TIMEOUT_MS = 20_000

describe('결혼 — 청혼부터 이혼까지 (실 소켓 · 실 Mongo)', { timeout: TEST_TIMEOUT_MS }, () => {
  const live = useMarriageLiveWorld('muhan_marriage_live_world_test')

  it('청혼 → 성혼 → 봐 → 사랑말 → 반지 → 재접속 → 이혼', async () => {
    const world = await live.start([A, B, C, D])
    for (const person of [A, B, C, D]) await world.enter(person)
    await world.drainAll()

    // 나이 거부 — 결혼식장 안이라 다음 판정인 나이에서 걸린다.
    expect(
      await world.marriageAct(D, { type: 'marriage:marry', target: A.name, id: 'm0' }),
    ).toEqual({
      a: [],
      b: [],
      c: [],
      d: [
        {
          type: 'error',
          code: 'rule_rejected',
          message: MARRIAGE_TEXT.tooYoung,
          correlationId: 'm0',
        },
      ],
    })

    // 청혼 — 상대에게만 알린다.
    expect(await world.marriageAct(A, { type: 'marriage:marry', target: B.name })).toEqual({
      a: [{ type: 'marriage:result', result: { kind: 'proposed', name: B.name } }],
      b: [{ type: 'marriage:notice', notice: { kind: 'proposalReceived', name: A.name } }],
      c: [],
      d: [],
    })

    // 성혼 — 공지는 잡담 듣기를 끈 C까지 모두 한 번씩 받는다.
    expect(await world.marriageAct(B, { type: 'marriage:marry', target: A.name })).toEqual({
      a: [{ type: 'marriage:notice', notice: { kind: 'proposalAccepted', name: B.name } }, MARRIED],
      b: [{ type: 'marriage:result', result: { kind: 'accepted', name: A.name } }, MARRIED],
      c: [MARRIED],
      d: [MARRIED],
    })

    // 봐 — 기혼자의 배우자 이름이 실린다.
    const looked = await world.act(B, { type: 'info:query', action: 'look', target: A.name })
    expect(looked.b?.find((e) => e.type === 'info:result')).toMatchObject({
      kind: 'creature',
      subject: 'player',
      name: A.name,
      spouse: B.name,
    })

    // 사랑말 — 배우자만 받는다.
    expect(await world.marriageAct(A, { type: 'marriage:say', text: '안녕' })).toEqual({
      a: [{ type: 'marriage:said', direction: 'sent', name: B.name, text: '안녕' }],
      b: [{ type: 'marriage:said', direction: 'received', name: A.name, text: '안녕' }],
      c: [],
      d: [],
    })

    // 결혼반지 — 기혼자는 끼고 미혼자는 거부된다.
    const worn = await world.act(A, { type: 'item:wear', objectId: ringIdOf(A) })
    expect(worn.a).toContainEqual({
      type: 'inventory:updated',
      items: [
        { id: ringIdOf(A), name: RING_NAME, equipped: true, slot: RING_SLOT, equipVerb: 'wear' },
      ],
    })
    const refused = await world.act(D, { type: 'item:wear', objectId: ringIdOf(D), id: 'w1' })
    expect(marriageFrames(refused.d ?? [])).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: `${RING_NAME}는 결혼한 사람들만 입을 수 있습니다.`,
        correlationId: 'w1',
      },
    ])
    expect(refused.d?.some((e) => e.type === 'inventory:updated')).toBe(false)

    // 접속 종료·저장 — 두 문서가 서로를 가리킨다.
    await world.leave(A)
    await live.flushSpouse(world, A, B.name)
    await live.flushSpouse(world, B, A.name)

    // 재접속 — 저장 문서에서 읽은 새 세션에도 결혼과 반지가 남는다.
    await world.enter(A)
    await world.drainAll()
    const again = await world.act(A, { type: 'info:query', action: 'look', target: '나' })
    expect(again.a?.find((e) => e.type === 'info:result')).toMatchObject({
      subject: 'self',
      spouse: B.name,
      equipment: [{ slot: RING_SLOT, name: RING_NAME }],
    })

    // 이혼 신청 — 배우자에게만 알린다.
    expect(await world.marriageAct(A, { type: 'marriage:divorce' })).toEqual({
      a: [{ type: 'marriage:result', result: { kind: 'divorceRequested' } }],
      b: [{ type: 'marriage:notice', notice: { kind: 'divorceReceived', name: A.name } }],
      c: [],
      d: [],
    })

    // 이혼 수락 — 성혼을 받은 B는 공지의 대기시간이 지나야 수락할 수 있다.
    expect(await world.marriageAct(B, { type: 'marriage:divorce', id: 'v7' })).toEqual({
      a: [],
      b: [
        {
          type: 'error',
          code: 'rule_rejected',
          message: '60초동안 기다리세요.',
          correlationId: 'v7',
        },
      ],
      c: [],
      d: [],
    })
    world.advance(WORLD_NOTICE_INTERVAL_SEC)

    // 이혼 수락 — 공지는 잡담 듣기를 끈 C만 받지 않는다.
    expect(await world.marriageAct(B, { type: 'marriage:divorce' })).toEqual({
      a: [{ type: 'marriage:notice', notice: { kind: 'divorceAccepted', name: B.name } }, DIVORCED],
      b: [{ type: 'marriage:result', result: { kind: 'divorced', name: A.name } }, DIVORCED],
      c: [],
      d: [DIVORCED],
    })

    // 이혼해도 낀 반지는 그대로다(원본은 착용할 때만 본다, D9).
    const after = await world.act(A, { type: 'info:query', action: 'look', target: '나' })
    const self = after.a?.find((e) => e.type === 'info:result')
    expect(self).toMatchObject({ equipment: [{ slot: RING_SLOT, name: RING_NAME }] })
    expect('spouse' in (self ?? {})).toBe(false)

    await live.flushSpouse(world, A, null)
    await live.flushSpouse(world, B, null)
    expect(await live.ringOf(A)).toMatchObject({
      owner: { type: 'character', id: idOf(A) },
      equipped: true,
      slot: RING_SLOT,
    })
  })
})
