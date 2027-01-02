import type { ObjectTemplateIndex } from '../items/objectTemplate.js'
import { loadTalkCorpus, type TalkEntriesByFile } from '../talk/talkCorpus.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import type { TradeItemDeps } from './tradeDeps.js'

/** 주기가 쓰는 아이템 명령 seam — 새 문서 upsert, 임무 완료 캐릭터, `_id` 생성기. 지우는 아이템이 없어 툼스톤은 없다. */
export type TalkItemDeps = Pick<
  TradeItemDeps,
  'markObjectDirty' | 'markCharacterDirtyRelocating' | 'newObjectId'
>

/**
 * 대화 명령(`talk:ask`) 의존 묶음 — 시전 deps와 아이템 명령 묶음의 부분집합에 아이템 템플릿 인덱스와 대화 말뭉치를
 * 더한다(`tradeDeps.ts` 선례, monster-keyword-talk D14).
 *
 * 캐릭터 저장 표시는 은신 해제 헬퍼, 주문 대상 반영기, 임무 완료 확정에서 일어난다(D12, monster-talk-cast D11).
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */
export type TalkHandlerDeps = Pick<
  CastHandlerDeps,
  | 'liveRegistry'
  | 'resolveRoom'
  | 'now'
  | 'sendToRoom'
  | 'resolveCharacterName'
  | 'resolveActorFlags'
  | 'releaseStealth'
  | 'rng'
  | 'logger'
  | 'combatRegistry'
  | 'markCharacterDirty'
  | 'sendToCharacter'
  | 'fireCreatureDeath'
  | 'firePlayerDeath'
  | 'presence'
  | 'pvp'
  | 'resolveSightTraits'
  | 'resolveKnownRoom'
  | 'currentHour'
  | 'spellWorld'
> &
  TalkItemDeps & {
    /** 주기 아이템 생성의 출처 — 부팅 때 한 번 로드한 인스턴스. */
    readonly objectTemplates: ObjectTemplateIndex
    /** 원본 대화 파일 이름 → 항목 목록. */
    readonly corpus: TalkEntriesByFile
  }

/**
 * 대화 명령 묶음을 조립한다 — 받은 인스턴스를 참조 그대로 싣는다(재생성 없음).
 *
 * @param corpus 생략하면 조립 때 커밋된 자원을 한 번 읽는다. 자원이 잘못됐으면 던져 기동을 실패시킨다(D6).
 */
export function assembleTalkDeps(
  castDeps: CastHandlerDeps,
  itemDeps: TalkItemDeps,
  objectTemplates: ObjectTemplateIndex,
  corpus: TalkEntriesByFile = loadTalkCorpus(),
): TalkHandlerDeps {
  return {
    liveRegistry: castDeps.liveRegistry,
    resolveRoom: castDeps.resolveRoom,
    now: castDeps.now,
    sendToRoom: castDeps.sendToRoom,
    resolveCharacterName: castDeps.resolveCharacterName,
    resolveActorFlags: castDeps.resolveActorFlags,
    releaseStealth: castDeps.releaseStealth,
    rng: castDeps.rng,
    logger: castDeps.logger,
    combatRegistry: castDeps.combatRegistry,
    markCharacterDirty: castDeps.markCharacterDirty,
    sendToCharacter: castDeps.sendToCharacter,
    fireCreatureDeath: castDeps.fireCreatureDeath,
    firePlayerDeath: castDeps.firePlayerDeath,
    presence: castDeps.presence,
    pvp: castDeps.pvp,
    resolveSightTraits: castDeps.resolveSightTraits,
    resolveKnownRoom: castDeps.resolveKnownRoom,
    currentHour: castDeps.currentHour,
    spellWorld: castDeps.spellWorld,
    markObjectDirty: itemDeps.markObjectDirty,
    markCharacterDirtyRelocating: itemDeps.markCharacterDirtyRelocating,
    newObjectId: itemDeps.newObjectId,
    objectTemplates,
    corpus,
  }
}
