import { describe, it, expect } from 'vitest'
import type { FingerProfile } from '../../finger/fingerStore.js'
import { fingerCommand, setupFinger, type FingerSetupOptions } from './finger.testutil.js'
import { CHAR_ID, KIM_ID, ruleError, settle } from './mail.testutil.js'

/**
 * 사용자정보 조회 흐름(user-finger-lookup 스펙 §3.5·§3.10 T1~T16) — 행 이름의 줄 번호는 command11.c다.
 * 기대 문구는 원문 리터럴이다(구현 상수로 만들지 않는다). 레인·오류는 `finger.lane.test.ts`가 맡는다.
 */

const NO_SUCH_USER = '그런 사용자는 없습니다.'
const FORBIDDEN = '당신은 그 사용자의 정보를 볼 수 없습니다.'
const SEEN_AT = 1_766_000_000_123
const MAIL_AT = 1_766_100_000_456

const KIM_HEAD = { type: 'finger:result', name: 'Kim', race: 2, class: 4 }
const ONLINE = { kind: 'online' }
const NO_MAIL = { kind: 'none' }

/** 조회 한 번을 끝까지 돌리고 하네스를 돌려준다. */
async function lookup(options: FingerSetupOptions, name = 'Kim') {
  const h = setupFinger(options)
  expect(h.run(fingerCommand(name))).toBeUndefined()
  expect(h.sent()).toEqual([])
  await settle()
  expect(h.logger.error).not.toHaveBeenCalled()
  return h
}

describe('사용자정보 — 인자·없는 이름', () => {
  it('T1 :405-408 빈 이름은 저장소 없이 동기로 거부한다', async () => {
    const h = setupFinger()

    expect(h.run(fingerCommand('', 'corr'))).toEqual(
      ruleError('누구의 정보를 보고 싶으세요?', 'corr'),
    )
    await settle()

    expect(h.store.findProfileByName).not.toHaveBeenCalled()
    expect(h.store.latestMailAt).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([])
  })

  it('T2 :414-417 없는 이름은 원문으로 거부하고 명령 id를 반향한다', async () => {
    const h = setupFinger()

    h.run(fingerCommand('park', 'corr'))
    await settle()

    expect(h.sent()).toEqual([ruleError(NO_SUCH_USER, 'corr')])
    expect(h.store.latestMailAt).not.toHaveBeenCalled()
  })
})

describe('사용자정보 — 비접속 갈래', () => {
  it('T3 :419-422 SUB_DM 관찰자에게 비접속 DM은 거부된다', async () => {
    const h = await lookup({ viewerClass: 11, profile: { class: 12 } })

    expect(h.sent()).toEqual([ruleError(FORBIDDEN)])
    expect(h.store.latestMailAt).not.toHaveBeenCalled()
  })

  it('T4 :419-422 DM 관찰자는 비접속 DM을 본다', async () => {
    const h = await lookup({ viewerClass: 12, profile: { class: 12 } })

    expect(h.sent()).toMatchObject([{ class: 12, presence: { kind: 'offline' } }])
  })

  it('T5 :419 비접속 갈래는 투명을 보지 않는다', async () => {
    const invisible = { class: 11, dmInvisible: true } as Partial<FingerProfile>
    const h = await lookup({ viewerClass: 0, profile: invisible })

    expect(h.sent()).toMatchObject([
      { type: 'finger:result', class: 11, presence: { kind: 'offline' } },
    ])
  })

  it.each([
    { name: 'lastSeenAtMs', profile: { lastSeenAtMs: SEEN_AT }, lastSeenAt: SEEN_AT },
    { name: '틱 근사', profile: { lastSeenTick: 1_765_000_123 }, lastSeenAt: 1_765_000_123_000 },
    { name: '기록 없음', profile: {}, lastSeenAt: null },
  ])('T6 :430-432 프로필의 머리 줄과 마지막 접속 시각 — $name', async ({ profile, lastSeenAt }) => {
    const h = await lookup({ profile })

    // 정확 일치라 correlationId가 없는 것도 함께 고정한다.
    expect(h.sent()).toEqual([
      { ...KIM_HEAD, presence: { kind: 'offline', lastSeenAt }, mail: NO_MAIL },
    ])
    expect(h.store.latestMailAt).toHaveBeenCalledExactlyOnceWith(KIM_ID)
  })
})

describe('사용자정보 — 접속 갈래', () => {
  it('T7 :439-444 투명 SUB_DM은 직전 접속 시각만 보이고 편지를 조회하지 않는다', async () => {
    const online = { class: 11, dmInvisible: true, lastSeenAtMs: SEEN_AT }
    const h = await lookup({ viewerClass: 10, online, mailAt: MAIL_AT })

    expect(h.sent()).toEqual([
      {
        ...KIM_HEAD,
        class: 11,
        presence: { kind: 'offline', lastSeenAt: SEEN_AT },
        mail: null,
      },
    ])
    expect(h.store.latestMailAt).not.toHaveBeenCalled()
  })

  it.each([
    { row: 'T8 :445-450', viewerClass: 10, targetClass: 12 },
    { row: 'T9 :445-450', viewerClass: 11, targetClass: 12 },
    { row: 'T11 :445', viewerClass: 0, targetClass: 5 },
  ])(
    '$row 관찰자 $viewerClass에게 투명 대상 $targetClass은 거부된다',
    async ({ viewerClass, targetClass }) => {
      const h = await lookup({ viewerClass, online: { class: targetClass, dmInvisible: true } })

      expect(h.sent()).toEqual([ruleError(FORBIDDEN)])
      expect(h.store.latestMailAt).not.toHaveBeenCalled()
    },
  )

  it.each([
    { row: 'T10 :445-450', viewerClass: 11, online: { class: 11, dmInvisible: true } },
    { row: 'T12 :452-454', viewerClass: 0, online: { class: 12 } },
  ])('$row 관찰자 $viewerClass에게 접속 중으로 보인다', async ({ viewerClass, online }) => {
    const h = await lookup({ viewerClass, online })

    expect(h.sent()).toEqual([
      { ...KIM_HEAD, class: online.class, presence: ONLINE, mail: NO_MAIL },
    ])
  })

  it('T15 :409-410 소문자 이름도 접속 중인 Kim을 찾고 저장소 프로필은 읽지 않는다', async () => {
    const h = await lookup({ online: {} }, 'kim')

    expect(h.sent()).toEqual([{ ...KIM_HEAD, presence: ONLINE, mail: NO_MAIL }])
    expect(h.store.findProfileByName).not.toHaveBeenCalled()
  })

  it('자기 자신도 접속 중으로 조회된다', async () => {
    const h = await lookup({}, '철수')

    expect(h.sent()).toMatchObject([{ name: '철수', presence: ONLINE }])
    expect(h.store.latestMailAt).toHaveBeenCalledExactlyOnceWith(CHAR_ID)
  })

  it('T16 조회를 기다리는 동안 접속한 대상은 라이브 값으로 접속 갈래를 탄다', async () => {
    const h = setupFinger({ profile: { class: 12, race: 1 } })
    let finish = (_profile: FingerProfile): void => undefined
    h.store.findProfileByName.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )

    h.run(fingerCommand('Kim'))
    await settle()
    expect(h.sent()).toEqual([])
    h.connectKim({ class: 5, race: 3 })
    // 프로필대로라면 비접속 DM이라 거부될 조회다.
    finish({ _id: KIM_ID, name: 'Kim', class: 12, race: 1 })
    await settle()

    expect(h.sent()).toEqual([{ ...KIM_HEAD, class: 5, race: 3, presence: ONLINE, mail: NO_MAIL }])
  })
})

describe('사용자정보 — 편지 줄', () => {
  it.each([
    { name: '접속', options: { online: {} } },
    { name: '비접속', options: {} },
  ])('T13 :457-461 $name 대상의 우편함이 비었으면 none이다', async ({ options }) => {
    const h = await lookup({ ...options, mailAt: null })

    expect(h.sent()).toMatchObject([{ mail: NO_MAIL }])
  })

  it.each([
    { name: '접속', options: { online: {} }, mailAt: MAIL_AT },
    { name: '비접속', options: {}, mailAt: MAIL_AT },
    { name: '시각 0', options: {}, mailAt: 0 },
  ])('T14 :465-466 $name — 가장 최근 편지 시각을 싣는다', async ({ options, mailAt }) => {
    const h = await lookup({ ...options, mailAt })

    expect(h.sent()).toMatchObject([{ mail: { kind: 'arrived', at: mailAt } }])
    expect(h.store.latestMailAt).toHaveBeenCalledExactlyOnceWith(KIM_ID)
  })
})
