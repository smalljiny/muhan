import { describe, it, expect } from 'vitest'
import {
  clientCommandSchema,
  serverEventSchema,
  errorCodeSchema,
  freeTextPayloadSchema,
  noArgsPayloadSchema,
  targetOrdinalPayloadSchema,
  targetSecondaryPayloadSchema,
  characterSummarySchema,
  promptKindSchema,
  promptOptionSchema,
  PROTOCOL_VERSION,
  COMMAND_ID_MAX,
  CHAT_TEXT_MAX,
  COMMAND_TARGET_MAX,
  pvpAttackedEventSchema,
  pvpReceivedEventSchema,
  pvpObservedEventSchema,
  magicPvpReceivedEventSchema,
  magicPvpObservedEventSchema,
  magicDebuffReceivedEventSchema,
  wireAttackSchema,
  setOptionCommandSchema,
  clearOptionCommandSchema,
  characterOptionsEventSchema,
  characterOptionClearedEventSchema,
  quitCommandSchema,
  saveCommandSchema,
  sessionFarewellEventSchema,
  characterSavedEventSchema,
  characterOptionSetEventSchema,
  chatMessageCommandSchema,
  chatActionCommandSchema,
  chatActedEventSchema,
  chatSaidEventSchema,
  chatGlobalCommandSchema,
  chatTellCommandSchema,
  chatReplyCommandSchema,
  chatIgnoreCommandSchema,
  chatYellEchoedEventSchema,
  chatTellSentEventSchema,
  chatToldEventSchema,
  chatIgnoreListEventSchema,
  chatIgnoreChangedEventSchema,
  selfBuffCommandSchema,
  selfBuffResultEventSchema,
  selfBuffObservedEventSchema,
  selfBuffExpiredEventSchema,
} from '../index.js'

describe('shared 루트 배럴 re-export', () => {
  it('프로토콜 스키마·상수를 이름 충돌 없이 노출한다', () => {
    expect(clientCommandSchema).toBeDefined()
    expect(serverEventSchema).toBeDefined()
    expect(errorCodeSchema).toBeDefined()
    expect(setOptionCommandSchema).toBeDefined()
    expect(clearOptionCommandSchema).toBeDefined()
    expect(characterOptionsEventSchema).toBeDefined()
    expect(characterOptionClearedEventSchema).toBeDefined()
    expect(quitCommandSchema).toBeDefined()
    expect(saveCommandSchema).toBeDefined()
    expect(sessionFarewellEventSchema).toBeDefined()
    expect(characterSavedEventSchema).toBeDefined()
    expect(characterOptionSetEventSchema).toBeDefined()
    expect(chatMessageCommandSchema).toBeDefined()
    expect(chatActionCommandSchema).toBeDefined()
    expect(chatActedEventSchema).toBeDefined()
    expect(chatSaidEventSchema).toBeDefined()
    expect(chatGlobalCommandSchema).toBeDefined()
    expect(chatTellCommandSchema).toBeDefined()
    expect(chatReplyCommandSchema).toBeDefined()
    expect(chatIgnoreCommandSchema).toBeDefined()
    expect(chatYellEchoedEventSchema).toBeDefined()
    expect(chatTellSentEventSchema).toBeDefined()
    expect(chatToldEventSchema).toBeDefined()
    expect(chatIgnoreListEventSchema).toBeDefined()
    expect(chatIgnoreChangedEventSchema).toBeDefined()
    expect(selfBuffCommandSchema).toBeDefined()
    expect(selfBuffResultEventSchema).toBeDefined()
    expect(selfBuffObservedEventSchema).toBeDefined()
    expect(selfBuffExpiredEventSchema).toBeDefined()
    expect(freeTextPayloadSchema).toBeDefined()
    expect(noArgsPayloadSchema).toBeDefined()
    expect(targetOrdinalPayloadSchema).toBeDefined()
    expect(targetSecondaryPayloadSchema).toBeDefined()
    expect(characterSummarySchema).toBeDefined()
    expect(promptKindSchema).toBeDefined()
    expect(promptOptionSchema).toBeDefined()
    expect(pvpAttackedEventSchema).toBeDefined()
    expect(pvpReceivedEventSchema).toBeDefined()
    expect(pvpObservedEventSchema).toBeDefined()
    expect(magicPvpReceivedEventSchema).toBeDefined()
    expect(magicPvpObservedEventSchema).toBeDefined()
    expect(magicDebuffReceivedEventSchema).toBeDefined()
    expect(wireAttackSchema).toBeDefined()
    expect(PROTOCOL_VERSION).toBe(65)
    expect(COMMAND_ID_MAX).toBe(64)
    expect(CHAT_TEXT_MAX).toBe(512)
    expect(COMMAND_TARGET_MAX).toBe(32)
  })

  it('세션 command·event variant를 루트 배럴로 파싱한다', () => {
    expect(
      clientCommandSchema.safeParse({
        type: 'session:selectCharacter',
        characterId: 'char-1',
      }).success,
    ).toBe(true)
    expect(
      serverEventSchema.safeParse({
        type: 'session:characterList',
        characters: [{ characterId: 'char-1', name: '테스토스', class: 1, race: 2, level: 5 }],
      }).success,
    ).toBe(true)
    expect(errorCodeSchema.safeParse('unauthorized').success).toBe(true)
  })

  it('핸드셰이크 왕복이 버전 상수로 일치한다', () => {
    expect(
      clientCommandSchema.safeParse({ type: 'system:ready', protocolVersion: PROTOCOL_VERSION })
        .success,
    ).toBe(true)
    expect(
      serverEventSchema.safeParse({ type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
        .success,
    ).toBe(true)
  })
})
