import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { FAMILY_TEXT, type ServerEvent } from 'shared'
import { makeFamily } from '../../family/fakeFamilyStore.testutil.js'
import { WORLD_NOTICE_INTERVAL_SEC } from '../worldNoticeCooldown.js'
import { membershipOf, setupFamily } from './family.testutil.js'
import { settle } from './mail.testutil.js'

/**
 * 선전포고 성질 — 임의의 명령 순서와 두목의 드나듦에서 상태와 결과가 원본 `call_war`(special1.c:178-256)를 옮긴
 * 참조 모형과 같다. 모형은 포트의 판정과 상태를 쓰지 않고 원본의 전역 변수와 문구를 그대로 갖는다.
 */

/** 원본의 `family_str`과 `fmboss_str`. 빈 번호는 `undefined`이고, 해체한 패거리는 두목이 `*해체*`다. */
const FAMILY_STR: readonly (string | undefined)[] = [
  undefined,
  '낭인',
  '사악',
  undefined,
  '회용',
  '백호',
]
const FMBOSS_STR: readonly (string | undefined)[] = [
  undefined,
  '가람',
  '나래',
  undefined,
  '다솜',
  '*해체*',
]

interface Player {
  readonly id: string
  readonly name: string
  /** 원본 `daily[DL_EXPND].max` */
  readonly fnum: number
  /** 원본 PFMBOS */
  readonly boss: boolean
}
const PLAYERS: readonly Player[] = [
  { id: 'garam', name: '가람', fnum: 1, boss: true },
  { id: 'narae', name: '나래', fnum: 2, boss: true },
  { id: 'dasom', name: '다솜', fnum: 4, boss: true },
  { id: 'maru', name: '마루', fnum: 2, boss: false },
  { id: 'goyo', name: '고요', fnum: 0, boss: false },
]

/** 원본의 전역 변수와 `call_war`. 되돌린 문자열은 화면 글이며, 공지는 `all`이 받는 사람의 범위다. */
class OriginalWar {
  AT_WAR = 0
  CALLWAR1 = 0
  CALLWAR2 = 0

  callWar(player: Player, args: readonly string[], online: ReadonlySet<string>): string {
    const { fnum } = player
    if (!player.boss || fnum === 0) return '당신은 선전 포고할 권리가 없습니다.'
    if (args.length !== 1) return '어느 패거리와 전쟁을 하시려고요?'

    let num = 1
    let fal = 0
    for (; num < 16; num += 1) {
      if (args[0] === FAMILY_STR[num]) {
        const boss = FMBOSS_STR[num] ?? ''
        if (!online.has(boss)) return `상대편의 두목인 ${boss}님이 이용중이 아닙니다.`
        break
      }
      fal += 1
    }
    if (fal >= 15) return '그런 패거리는 없습니다.'
    if (fnum === num) return '자기 자신들과 싸우시려고요?'
    if (this.AT_WAR !== 0) return '벌써 전쟁중입니다.'

    const mine = FAMILY_STR[fnum] ?? ''
    if (this.CALLWAR2 === 0) {
      this.CALLWAR1 = fnum
      this.CALLWAR2 = num
      return `### ${mine} 패거리가 ${FAMILY_STR[num] ?? ''}에게 선전포고를 합니다.`
    }
    if (this.CALLWAR1 === fnum) {
      this.CALLWAR1 = this.CALLWAR2 = 0
      return `### ${mine} 패거리에서 선전포고를 취소합니다.`
    }
    if (this.CALLWAR2 !== fnum) return '다른 패거리에서 먼저 전쟁을 준비중입니다.'
    if (this.CALLWAR1 !== num) return '다른 패거리에서 전쟁을 신청해두고 있습니다.'
    this.AT_WAR = fnum * 16 + num
    return `### ${mine} 패거리에서 선전포고를 받아들였습니다.`
  }
}

/** 포트의 이벤트를 화면 글로 바꾼다. */
function textOf(event: ServerEvent): string {
  if (event.type === 'error') return event.message
  if (event.type !== 'chat:notice') return `뜻밖의 이벤트: ${event.type}`
  const { notice } = event
  switch (notice.kind) {
    case 'warDeclared':
      return FAMILY_TEXT.warDeclaredNotice(notice.family, notice.target)
    case 'warCancelled':
      return FAMILY_TEXT.warCancelledNotice(notice.family)
    case 'warAccepted':
      return FAMILY_TEXT.warAcceptedNotice(notice.family)
    default:
      return `뜻밖의 공지: ${notice.kind}`
  }
}

type Step =
  | { readonly kind: 'war'; readonly player: Player; readonly target: string }
  | { readonly kind: 'toggle'; readonly player: Player }

const bossArb = fc.constantFrom(...PLAYERS.filter(({ boss }) => boss))
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.record({
      kind: fc.constant('war' as const),
      player: fc.oneof({ weight: 6, arbitrary: bossArb }, fc.constantFrom(...PLAYERS)),
      target: fc.oneof(
        { weight: 8, arbitrary: fc.constantFrom('낭인', '사악', '회용') },
        fc.constantFrom('', '백호', '없는파'),
      ),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('toggle' as const), player: bossArb }) },
)

function setupPort() {
  return setupFamily({
    self: null,
    others: PLAYERS.map(({ id, name }) => ({ _id: id, name })),
    families: FAMILY_STR.flatMap((name, id) => {
      if (name === undefined) return []
      const bossName = FMBOSS_STR[id] ?? ''
      const dissolved = bossName === '*해체*'
      return [makeFamily({ id, name, bossName: dissolved ? '고요' : bossName, dissolved })]
    }),
    memberships: PLAYERS.filter(({ fnum }) => fnum !== 0).map(({ id, fnum }) =>
      membershipOf(id, 'member', fnum),
    ),
  })
}

/** 포트의 상태를 원본의 전역 변수로 옮긴다. 전쟁 중에는 원본도 두 선포 변수를 남긴다. */
function globalsOf({ store }: ReturnType<typeof setupPort>) {
  const status = store.war.current()
  const AT_WAR = store.war.atWar()
  switch (status.kind) {
    case 'none':
      return { AT_WAR, CALLWAR1: 0, CALLWAR2: 0 }
    case 'declared':
      return { AT_WAR, CALLWAR1: status.challenger.id, CALLWAR2: status.target.id }
    case 'war':
      return { AT_WAR, CALLWAR1: status.challenger.id, CALLWAR2: status.accepter.id }
  }
}

describe('family:war — 원본과 같은 상태 기계', () => {
  it('임의의 명령 순서에서 결과의 글과 전역 상태가 call_war와 같다', async () => {
    const reached = new Set<string>()
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 1, maxLength: 14 }), async (steps) => {
        const port = setupPort()
        const original = new OriginalWar()
        const online = new Map(
          PLAYERS.map(({ id, name }) => [name, port.liveRegistry.get(id)] as const),
        )
        for (const step of steps) {
          const { id, name } = step.player
          const live = port.liveRegistry.get(id)
          if (step.kind === 'toggle') {
            const away = online.get(name)
            if (live !== undefined) {
              online.set(name, live)
              port.liveRegistry.remove(id)
            } else if (away !== undefined) port.liveRegistry.register(away)
            continue
          }
          // 나간 사람은 명령을 치지 못한다.
          if (live === undefined) continue
          const names = new Set(port.liveRegistry.list().map(({ character }) => character.name))
          const args = step.target === '' ? [] : [step.target]
          port.sent.length = 0

          // 원본에는 공지의 대기시간이 없다. 명령마다 그만큼 지나게 한다.
          port.advance(WORLD_NOTICE_INTERVAL_SEC)
          port.run({ type: 'family:war', target: step.target }, id)
          await settle()
          const expected = original.callWar(step.player, args, names)

          reached.add(expected.replace(/낭인|사악|회용|가람|나래|다솜/g, '○'))
          expect(port.eventsTo(id).map(textOf)).toEqual([expected])
          const receivers = expected.startsWith('###') ? names.size : 1
          expect(port.sent).toHaveLength(receivers)
          const { AT_WAR, CALLWAR1, CALLWAR2 } = original
          expect(globalsOf(port)).toEqual({ AT_WAR, CALLWAR1, CALLWAR2 })
        }
      }),
      { numRuns: 300 },
    )
    // 열한 갈래를 모두 지났다. 상대 두목 부재는 접속하지 않음과 해체 둘로 센다.
    expect(reached.size).toBe(12)
  })
})
