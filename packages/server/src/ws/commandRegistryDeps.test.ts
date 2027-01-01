import { describe, it, expect } from 'vitest'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { GameCommandDeps } from './router.js'
import type { BankWiringInputs } from './bankDeps.js'
import { noConnection, type ResolveConnection } from './chatSessionState.js'

/**
 * 명령 레지스트리 deps 조립 — 채팅 화자 이름 출처는 호출자가 넘기는 라이브 월드 리졸버이고, 규칙 명령 deps는
 * 묶음에서만 가져온다. 프로덕션 호출자(`registerWebsocket`)는 묶음 파생 binding(`wiring?.liveWorldBinding`)만
 * 넘긴다 — 명시 liveWorld 인자는 #133에서 제거됐다. 아래 "명시 라이브 월드" 케이스는 이 함수의 인자 계약만 고정한다.
 */

const resolveFromWiring = (_id: string): string | undefined => '묶음이름'
const resolveFromExplicit = (_id: string): string | undefined => '명시이름'

// 핸들러 deps는 조립 함수가 참조만 옮기므로 식별 가능한 표지 객체로 충분하다.
const wiring = {
  liveWorldBinding: { resolveCharacterName: resolveFromWiring },
  moveDeps: {
    tag: 'move',
    tryMoveDeps: { tag: 'tryMove', resolveRoom: () => undefined, currentHour: () => 13 },
    markCharacterDirty: () => {},
  },
  trainDeps: { tag: 'train' },
  studyDeps: { tag: 'study' },
  attackDeps: { tag: 'attack' },
  castDeps: {
    tag: 'cast',
    liveRegistry: { tag: 'live' },
    resolveRoomCreature: () => undefined,
    resolveActorFlags: () => '',
  },
  getDeps: { tag: 'get' },
  itemDeps: {
    tag: 'item',
    markObjectDirty: () => {},
    markObjectDeleted: () => {},
    markCharacterDirty: () => {},
    markCharacterDirtyRelocating: () => {},
    newObjectId: () => 'new-id',
  },
  inventoryDeps: { tag: 'inventory' },
  fleeDeps: { tag: 'flee' },
  hideDeps: { tag: 'hide' },
  hideItemDeps: { tag: 'hideItem' },
  upDmgDeps: { tag: 'upDmg' },
  optionsDeps: { tag: 'options' },
  releaseStealth: () => undefined,
  readCooldowns: { tag: 'readCooldowns' },
  pickCooldowns: { tag: 'pickCooldowns' },
  resolveRoomById: () => undefined,
  objectTemplates: new Map(),
} as unknown as CommandDepsWiring

// 이동 deps는 `createMoveDeps`가 base 위에 낙상 의존을 더한 새 객체다 — base 필드가 같은 참조로 실렸는지 본다.
function expectMoveFromWiring(move: GameCommandDeps['move']): void {
  const { tryMoveDeps, ...rest } = wiring.moveDeps
  for (const [key, value] of Object.entries(rest)) {
    expect(move?.[key as keyof typeof rest], key).toBe(value)
  }
  for (const [key, value] of Object.entries(tryMoveDeps)) {
    expect(move?.tryMoveDeps[key as keyof typeof tryMoveDeps], key).toBe(value)
  }
}

describe('buildGameCommandDeps', () => {
  it('묶음도 라이브 월드도 없으면 undefined다(규칙 명령 미등록, 채팅 미전달)', () => {
    expect(buildGameCommandDeps(undefined, undefined)).toBeUndefined()
  })

  it('묶음이 있으면 규칙 명령 deps를 그대로 싣고 채팅 이름 출처는 주어진 라이브 월드다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.chat?.resolveSpeakerName).toBe(resolveFromWiring)
    expect(deps?.chat?.releaseStealth).toBe(wiring.releaseStealth)
    expect(deps?.chat?.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expectMoveFromWiring(deps?.move)
    expect({ ...deps?.train, announce: typeof deps?.train?.announce }).toEqual({
      ...wiring.trainDeps,
      announce: 'function',
    })
    expect(deps?.study).toBe(wiring.studyDeps)
    expect(deps?.attack).toBe(wiring.attackDeps)
    expect(deps?.cast).toBe(wiring.castDeps)
    expect(deps?.get).toBe(wiring.getDeps)
    expect(deps?.item).toBe(wiring.itemDeps)
    expect(deps?.inventory).toBe(wiring.inventoryDeps)
    expect(deps?.flee).toBe(wiring.fleeDeps)
    expect(deps?.hide).toBe(wiring.hideDeps)
    expect(deps?.hideItem).toBe(wiring.hideItemDeps)
    expect(deps?.upDmg).toBe(wiring.upDmgDeps)
    expect(deps?.options).toBe(wiring.optionsDeps)
  })

  it('칭호·묘사 묶음은 연마 deps와 같은 참조이고 설정 묶음은 그대로다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.options).toBe(wiring.optionsDeps)
    expect(deps?.titleDescription).toBe(wiring.trainDeps)
  })

  it('자기 강화 기술 묶음은 잠력격발 deps에서 고르고 만료 루틴·굴림이 같은 참조다(D12)', () => {
    const upDmgDeps = { tag: 'upDmg', upDmgExpiry: () => 'none', upDmgRng: () => 1 }
    const deps = buildGameCommandDeps(
      { ...wiring, upDmgDeps } as unknown as CommandDepsWiring,
      wiring.liveWorldBinding,
    )

    expect(deps?.selfBuff).toBeDefined()
    expect(deps?.selfBuff?.upDmgExpiry).toBe(upDmgDeps.upDmgExpiry)
    expect(deps?.selfBuff?.upDmgExpiry).toBe(deps?.upDmg?.upDmgExpiry)
    expect(deps?.selfBuff?.selfBuffRng).toBe(upDmgDeps.upDmgRng)
  })

  it('아이템 사용 묶음은 시전·아이템 명령 deps를 합치고 방 이동 seam은 이동 deps의 참조를 그대로 싣는다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.itemUse).toMatchObject({ tag: 'cast' })
    expect(deps?.itemUse?.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps?.itemUse?.markObjectDeleted).toBe(wiring.itemDeps.markObjectDeleted)
    expect(deps?.itemUse?.relocate).toBe(wiring.moveDeps.tryMoveDeps)
    expect(deps?.itemUse?.relocate.resolveRoom).toBe(wiring.moveDeps.tryMoveDeps.resolveRoom)
  })

  it('아이템 사용 묶음은 묶음의 두루마리 읽기 대기 저장소를 같은 참조로 싣는다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.itemUse?.readCooldowns).toBe(wiring.readCooldowns)
  })

  it('묶음이 있으면 문 명령 묶음을 싣는다(참조 동일성은 doorDeps.test.ts)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.door?.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
  })

  it('묶음이 있으면 귀환 묶음을 싣는다(참조 동일성은 movementCommandDeps.test.ts)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.recall?.tryMoveDeps).toBe(wiring.moveDeps.tryMoveDeps)
  })

  it('묶음이 있으면 끝 묶음을 싣는다(참조 동일성은 accountCommandDeps.test.ts)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.quit?.tryMoveDeps).toBe(wiring.moveDeps.tryMoveDeps)
  })

  it('묶음이 있으면 저장 묶음을 싣는다(참조 동일성은 accountCommandDeps.test.ts)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.save?.markCharacterDirty).toBe(wiring.moveDeps.markCharacterDirty)
  })

  it('묶음이 있으면 경계 묶음을 싣는다(참조 동일성은 movementCommandDeps.test.ts)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.prepare?.tryMoveDeps).toBe(wiring.moveDeps.tryMoveDeps)
  })

  it('묶음이 있으면 눌러 묶음을 싣는다(참조 동일성은 movementCommandDeps.test.ts)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.push?.liveRegistry).toBe(wiring.itemDeps.liveRegistry)
  })

  it('묶음이 있으면 상점 명령 묶음을 싣는다 — 방 번호 리졸버와 마킹 seam은 묶음의 참조 그대로다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.shop?.resolveRoomById).toBe(wiring.resolveRoomById)
    expect(deps?.shop?.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps?.shop?.markObjectDeleted).toBe(wiring.itemDeps.markObjectDeleted)
    expect(deps?.shop?.markCharacterDirty).toBe(wiring.itemDeps.markCharacterDirty)
    expect(deps?.shop?.markCharacterDirtyRelocating).toBe(
      wiring.itemDeps.markCharacterDirtyRelocating,
    )
    expect(deps?.shop?.newObjectId).toBe(wiring.itemDeps.newObjectId)
  })

  it('묶음이 있으면 몬스터 상점 명령 묶음을 싣는다 — 템플릿 인덱스와 마킹 seam은 묶음의 참조 그대로다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.merchant?.objectTemplates).toBe(wiring.objectTemplates)
    expect(deps?.merchant?.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps?.merchant?.markCharacterDirty).toBe(wiring.itemDeps.markCharacterDirty)
    expect(deps?.merchant?.markCharacterDirtyRelocating).toBe(
      wiring.itemDeps.markCharacterDirtyRelocating,
    )
    expect(deps?.merchant?.newObjectId).toBe(wiring.itemDeps.newObjectId)
  })

  it('묶음이 있으면 정보 명령 묶음을 싣는다 — 리졸버·송신기·게임 시각·방 번호 해석은 묶음의 참조 그대로다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)
    const cast = wiring.castDeps

    expect(deps?.info?.resolveRoomCreature).toBe(cast.resolveRoomCreature)
    expect(deps?.info?.currentHour).toBe(wiring.moveDeps.tryMoveDeps.currentHour)
    expect(deps?.info?.liveRegistry).toBe(cast.liveRegistry)
    expect(deps?.info?.resolveRoomById).toBe(wiring.resolveRoomById)
    expect(deps?.info?.resolveRoomPlayer).toBe(cast.resolveRoomPlayer)
    expect(deps?.info?.resolveCharacterName).toBe(cast.resolveCharacterName)
    expect(deps?.info?.resolveActorFlags).toBe(cast.resolveActorFlags)
    expect(deps?.info?.sendToRoom).toBe(cast.sendToRoom)
  })

  it('묶음이 있으면 전수 명령 묶음을 싣는다 — 모든 seam이 시전 deps의 참조 그대로다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)
    const cast = wiring.castDeps

    expect(deps?.teach).toEqual({
      liveRegistry: cast.liveRegistry,
      resolveRoom: cast.resolveRoom,
      resolveRoomPlayer: cast.resolveRoomPlayer,
      resolveCharacterName: cast.resolveCharacterName,
      resolveActorFlags: cast.resolveActorFlags,
      now: cast.now,
      releaseStealth: cast.releaseStealth,
      markCharacterDirty: cast.markCharacterDirty,
      sendToCharacter: cast.sendToCharacter,
      sendToRoom: cast.sendToRoom,
      logger: cast.logger,
    })
    expect(deps?.teach?.markCharacterDirty).toBe(cast.markCharacterDirty)
    expect(deps?.teach?.releaseStealth).toBe(cast.releaseStealth)
  })

  it('은행 입력이 있으면 은행 명령 묶음을 싣는다 — 시전·아이템 deps와 은행 입력의 참조 그대로다', () => {
    const bankInputs: BankWiringInputs = {
      transactions: {
        deposit: () => Promise.reject(new Error('unused')),
        withdraw: () => Promise.reject(new Error('unused')),
        readBankGold: () => Promise.reject(new Error('unused')),
      },
      bankAccounts: {
        findByOwner: () => Promise.resolve(null),
        ensureForOwner: () => Promise.reject(new Error('unused')),
      },
      openFence: () => Promise.reject(new Error('unused')),
      peekPending: () => undefined,
      markDirty: () => {},
      newBankAccountId: () => 'bank-id',
      findObjectsByOwner: () => Promise.resolve([]),
      peekPendingObjects: () => [],
    }

    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding, bankInputs)

    expect(deps?.bank?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps?.bank?.markCharacterDirty).toBe(wiring.itemDeps.markCharacterDirty)
    expect(deps?.bank?.bankAccounts).toBe(bankInputs.bankAccounts)
    expect(deps?.bank?.newBankAccountId).toBe(bankInputs.newBankAccountId)
  })

  it('은행 입력이 없으면 은행 명령 묶음을 싣지 않는다(item:bank 미등록)', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.bank).toBeUndefined()
  })

  it('묶음이 있으면 소셜 채팅 묶음을 싣는다 — 연결 리졸버는 넘긴 참조, 미지정이면 noConnection이다', () => {
    const resolveConnection: ResolveConnection = () => undefined
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding, undefined, resolveConnection)

    expect(deps?.social?.resolveConnection).toBe(resolveConnection)
    expect(deps?.social?.resolveActorFlags).toBe(wiring.castDeps.resolveActorFlags)
    expect(buildGameCommandDeps(wiring, wiring.liveWorldBinding)?.social?.resolveConnection).toBe(
      noConnection,
    )
  })

  it('명시 라이브 월드만 있으면(묶음 없음) 채팅 이름 출처만 싣고 규칙 명령은 미등록이다', () => {
    const deps = buildGameCommandDeps(undefined, { resolveCharacterName: resolveFromExplicit })

    expect(deps).toEqual({ chat: { resolveSpeakerName: resolveFromExplicit } })
  })

  it('묶음이 없으면 채팅에 resolveActorFlags 키가 없다(라우터가 noActorFlags로 폴백)', () => {
    const deps = buildGameCommandDeps(undefined, { resolveCharacterName: resolveFromExplicit })

    expect(deps?.chat).toBeDefined()
    expect(deps?.chat).not.toHaveProperty('resolveActorFlags')
  })

  it('명시 라이브 월드가 묶음 파생 binding과 다르면 채팅 이름 출처는 명시 쪽이다', () => {
    const deps = buildGameCommandDeps(wiring, { resolveCharacterName: resolveFromExplicit })

    expect(deps?.chat?.resolveSpeakerName).toBe(resolveFromExplicit)
    expectMoveFromWiring(deps?.move)
  })
})
