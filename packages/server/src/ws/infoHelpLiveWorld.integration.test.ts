import { describe, expect, it } from 'vitest'
import type { WebSocket } from 'ws'
import { serverEventSchema } from 'shared'
import { loadHelpCorpus } from '../help/helpCorpus.js'
import { waitFor } from './wsTestClient.testutil.js'
import {
  enterAs,
  liveAccount,
  makeMultiAccountApp,
  shutdownApp,
  useLiveWorldTestEnv,
} from './multiAccountLiveWorld.testutil.js'

/*
 * 도움말·환영 실소켓 통합 테스트(help-welcome-commands 스펙 §3.3·§3.4, G3) — `buildApp({ liveWorldDeps })`
 * plugin 조립에 injectWS로 접속해 캐릭터를 고르고 command 상태에 진입한 뒤 `info:query` help·welcome 프레임을
 * 보낸다. 목차·명령 문서·주술 문서·없는 주제 거부·환영 응답을 커밋본 `data/help/help.json`과 비교하고,
 * 소켓으로 받은 원시 프레임 각각이 `serverEventSchema`를 통과하는지 확인한다.
 */

const CHAR_ID = 'char-help-reader'
const corpus = loadHelpCorpus()

/** 소켓이 받은 원시 JSON 프레임을 도착 순서대로 모은다(스키마 검증 전 값, 다른 리스너와 독립). */
function collectRaw(ws: WebSocket): unknown[] {
  const frames: unknown[] = []
  ws.on('message', (data: unknown) => {
    frames.push(JSON.parse(String(data)))
  })
  return frames
}

const isReply = (frame: unknown): boolean => {
  const type = (frame as { type?: unknown } | null)?.type
  return type === 'info:result' || type === 'error'
}

/** 명령 하나를 보내고 새로 도착한 첫 응답(info:result 또는 error) 원시 프레임을 돌려준다. */
async function ask(ws: WebSocket, raw: readonly unknown[], command: object): Promise<unknown> {
  const from = raw.length
  ws.send(JSON.stringify(command))
  await waitFor(() => raw.slice(from).some(isReply))
  return raw.slice(from).find(isReply)
}

describe('도움말·환영 — 실소켓 라이브 월드', () => {
  useLiveWorldTestEnv()

  it('목차·명령 문서·주술 문서·없는 주제 거부·환영 프레임이 계약대로 오간다', async () => {
    const acc = liveAccount(CHAR_ID, '배우는이')
    const { app } = makeMultiAccountApp([acc])
    await app.ready()
    const { ws } = await enterAs(app, acc)
    const raw = collectRaw(ws)

    const replies: unknown[] = []
    const run = async (command: object): Promise<unknown> => {
      const frame = await ask(ws, raw, command)
      replies.push(frame)
      return frame
    }

    // 1. 빈 주제 → 목차
    expect(await run({ type: 'info:query', action: 'help', topic: '', handler: null })).toEqual({
      type: 'info:result',
      action: 'help',
      lines: corpus.index,
    })

    // 2. 명령 handler say → 명령 문서 4
    expect(await run({ type: 'info:query', action: 'help', topic: '말', handler: 'say' })).toEqual({
      type: 'info:result',
      action: 'help',
      lines: corpus.commands['4'],
    })

    // 3. handler 없는 주술 이름 → 주술 문서 0(회복)
    expect(await run({ type: 'info:query', action: 'help', topic: '회복', handler: null })).toEqual(
      { type: 'info:result', action: 'help', lines: corpus.spellDocs['0'] },
    )

    // 4. 없는 주제 → 원문 거부, 명령 id 반향
    expect(
      await run({ type: 'info:query', action: 'help', topic: '없는주제', handler: null, id: 'x1' }),
    ).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '그 명령어에 대한 도움말은 없습니다.',
      correlationId: 'x1',
    })

    // 5. 환영 → 환영 문서 121줄
    const welcome = await run({ type: 'info:query', action: 'welcome' })
    expect(welcome).toEqual({ type: 'info:result', action: 'welcome', lines: corpus.welcome })
    expect(corpus.welcome).toHaveLength(121)

    expect(replies).toHaveLength(5)
    for (const frame of replies) {
      expect(serverEventSchema.safeParse(frame).success, JSON.stringify(frame)).toBe(true)
    }
    expect(corpus.commands['4']?.length).toBeGreaterThan(0)
    expect(corpus.spellDocs['0']?.length).toBeGreaterThan(0)

    await shutdownApp(app, [ws])
  })
})
