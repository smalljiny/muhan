import type { LiveWorldBinding } from './liveWorldBinding.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { assembleItemUseDeps } from './itemUseDeps.js'
import { assembleDoorDeps } from './doorDeps.js'
import { assembleGiveDeps } from './giveDeps.js'
import { assembleShopDeps } from './shopDeps.js'
import { assembleBankDeps, type BankWiringInputs } from './bankDeps.js'
import { assembleMerchantDeps } from './merchantDeps.js'
import { assembleIncinerateDeps } from './incinerateDeps.js'
import { assembleTradeDeps } from './tradeDeps.js'
import { assembleTalkDeps } from './talkDeps.js'
import { assembleForgeDeps } from './forgeDeps.js'
import { assembleRenameRememberDeps } from './renameRememberDeps.js'
import { assembleMemoDeps } from './memoDeps.js'
import { assembleFingerDeps } from './fingerDeps.js'
import { assembleAdminDeps } from './adminDeps.js'
import type { AdminSessions } from './adminSessions.js'
import { assembleVoteDeps } from './voteDeps.js'
import { assembleStatUpgradeDeps } from './statUpgradeDeps.js'
import { assembleTeachDeps } from './teachDeps.js'
import { assembleSocialChatDeps } from './chatChannelDeps.js'
import { noConnection, type ResolveConnection } from './chatSessionState.js'
import { assembleInfoDeps } from './infoDeps.js'
import { resolveNoSpeakerName, type GameCommandDeps } from './router.js'
import { createMoveDeps } from './moveWiring.js'
import { assemblePrepareDeps, assemblePushDeps, assembleRecallDeps } from './movementCommandDeps.js'
import { assembleQuitDeps, assembleSaveDeps } from './accountCommandDeps.js'
import { assembleSelfBuffDeps } from './selfBuffDeps.js'
import { assembleSearchTrackDeps } from './searchTrackDeps.js'
import { assemblePeekStealDeps } from './peekStealDeps.js'
import { assembleMailDeps } from './mailDeps.js'
import { assembleGroupDeps } from './groupDeps.js'
import { assembleFamilyDeps } from './familyDeps.js'
import { assembleMarriageDeps } from './marriageDeps.js'
import { assembleHouseDeps } from './houseDeps.js'
import { assembleMapDeps } from './mapDeps.js'
import { assembleBoardDeps } from './boardDeps.js'
import { createWorldAnnouncer } from './worldNotice.js'
import { createWorldNoticeCooldown } from './worldNoticeCooldown.js'

/** 명령 deps 조립이 읽는 라이브 월드 묶음 필드. */
export type CommandDepsWiring = Pick<
  LiveWorldWiring,
  | 'liveWorldBinding'
  | 'moveDeps'
  | 'trainDeps'
  | 'studyDeps'
  | 'attackDeps'
  | 'castDeps'
  | 'getDeps'
  | 'itemDeps'
  | 'inventoryDeps'
  | 'fleeDeps'
  | 'hideDeps'
  | 'hideItemDeps'
  | 'upDmgDeps'
  | 'optionsDeps'
  | 'releaseStealth'
  | 'readCooldowns'
  | 'pickCooldowns'
  | 'resolveRoomById'
  | 'objectTemplates'
  | 'mailStore'
  | 'followRegistry'
  | 'boardStore'
  | 'memoStore'
  | 'fingerStore'
  | 'adminStore'
  | 'voteStore'
  | 'familyStore'
  | 'houseDirectory'
  | 'houseInviteStore'
  | 'recordExploredRoom'
  | 'worldMap'
>

/**
 * 명령 레지스트리 deps를 조립한다.
 *
 * 채팅 화자 이름은 호출자가 넘기는 리졸버를 쓴다. 규칙 명령(move·train·study·teach·attack·cast·get·drop·dropGold·put·take·inventory·flee·hide·hideItem·upDmg·selfBuff·meleeSkill·options·
 * 아이템 사용 — 시전·아이템 명령·이동 deps 조합, 문 명령 — 시전·아이템 명령 deps 조합,
 * 상점 명령 — 시전·아이템 명령 deps와 방 번호 리졸버 조합, 몬스터 상점 명령 — 시전·아이템 명령 deps와 아이템
 * 템플릿 인덱스 조합, 전수 명령 — 시전 deps의 부분집합, 정보 명령 — 시전 deps의 부분집합과 이동 deps의 게임 시각 조합)
 * deps는 묶음에서만 온다 — 묶음이 없으면 미등록(unknown_type)이다. 둘 다 없으면 undefined(채팅은 이름 출처가 없어 미전달).
 * 채팅 은신 해제 헬퍼(#247)와 침묵 판정 플래그 출처(시전 deps 참조)도 묶음에서만 온다.
 * 은행 명령은 묶음과 별도 인자 `bankInputs`가 둘 다 있을 때만 싣는다(스펙 D13) — 없으면 `item:bank` 미등록이다.
 * 소셜 채팅(잡담·환호)은 묶음의 시전 deps와 세션 연결 리졸버 `resolveConnection`(D9)으로 조립한다. 리졸버가
 * 없으면 `noConnection`이라 접속 단위 상태(비용 기준 시각)를 기록하지 않는다.
 * 관리 명령은 묶음의 저장소와 접속 목록 `adminSessions`가 둘 다 있을 때만 싣는다 — 없으면 `admin:run` 미등록이다.
 */
export function buildGameCommandDeps(
  wiring: CommandDepsWiring | undefined,
  liveWorld: Pick<LiveWorldBinding, 'resolveCharacterName'> | undefined,
  bankInputs?: BankWiringInputs,
  resolveConnection: ResolveConnection = noConnection,
  adminSessions?: AdminSessions,
): GameCommandDeps | undefined {
  if (wiring === undefined) {
    return liveWorld === undefined
      ? undefined
      : { chat: { resolveSpeakerName: liveWorld.resolveCharacterName } }
  }
  // 게시판 묶음은 한 번만 만든다 — 직렬 레인 인스턴스를 명령 경로와 `봐` 분기가 나눈다(room-bulletin-boards D11).
  const board = assembleBoardDeps(wiring.castDeps, wiring.boardStore)
  // 전체 공지의 대기시간 표도 한 번만 만든다 — 공지를 내는 명령들이 한 사람의 시각 하나를 본다.
  const noticeCooldown = createWorldNoticeCooldown()
  // 채팅 은신 해제(#247)는 다른 해제 지점과 같은 헬퍼 참조다(#3). 이름 출처가 없어 발화가 미전달이어도
  // say·yell·소셜의 해제는 일어나야 하므로 이름 리졸버 유무와 무관하게 싣는다.
  return {
    chat: {
      resolveSpeakerName: liveWorld?.resolveCharacterName ?? resolveNoSpeakerName,
      releaseStealth: wiring.releaseStealth,
      // 방 채팅 침묵(PSILNC) 판정은 시전 deps와 같은 합성 플래그 참조다(#3).
      resolveActorFlags: wiring.castDeps.resolveActorFlags,
    },
    social: assembleSocialChatDeps(wiring.castDeps, resolveConnection),
    move: createMoveDeps(wiring.moveDeps, wiring.attackDeps),
    train: { ...wiring.trainDeps, announce: createWorldAnnouncer(wiring.castDeps) },
    classChange: wiring.trainDeps,
    titleDescription: wiring.trainDeps,
    study: wiring.studyDeps,
    teach: assembleTeachDeps(wiring.castDeps),
    attack: wiring.attackDeps,
    cast: wiring.castDeps,
    get: wiring.getDeps,
    item: wiring.itemDeps,
    itemUse: assembleItemUseDeps(
      wiring.castDeps,
      wiring.itemDeps,
      wiring.moveDeps.tryMoveDeps,
      wiring.readCooldowns,
    ),
    door: assembleDoorDeps(wiring.castDeps, wiring.itemDeps, wiring.pickCooldowns),
    give: assembleGiveDeps(wiring.castDeps, wiring.itemDeps),
    shop: assembleShopDeps(wiring.castDeps, wiring.itemDeps, wiring.resolveRoomById),
    ...(bankInputs === undefined
      ? {}
      : { bank: assembleBankDeps(wiring.castDeps, wiring.itemDeps, bankInputs) }),
    merchant: assembleMerchantDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),
    incinerate: assembleIncinerateDeps(wiring.castDeps, wiring.itemDeps),
    trade: assembleTradeDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),
    talk: assembleTalkDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),
    forge: assembleForgeDeps(wiring.castDeps, wiring.itemDeps, wiring.objectTemplates),
    renameRemember: assembleRenameRememberDeps(wiring.itemDeps),
    memo: assembleMemoDeps(wiring.castDeps, wiring.memoStore),
    statUpgrade: assembleStatUpgradeDeps(wiring.trainDeps, wiring.castDeps),
    finger: assembleFingerDeps(wiring.castDeps, wiring.fingerStore),
    admin: assembleAdminDeps(
      wiring.castDeps,
      wiring.adminStore,
      adminSessions,
      wiring.resolveRoomById,
    ),
    vote: assembleVoteDeps(wiring.castDeps, wiring.voteStore, wiring.resolveRoomById),
    info: assembleInfoDeps(
      wiring.castDeps,
      wiring.moveDeps.tryMoveDeps.currentHour,
      wiring.resolveRoomById,
      undefined, // 벽시계는 기본값
      board,
      wiring.familyStore?.directory,
      wiring.familyStore?.war,
      wiring.recordExploredRoom,
    ),
    inventory: wiring.inventoryDeps,
    flee: wiring.fleeDeps,
    hide: wiring.hideDeps,
    hideItem: wiring.hideItemDeps,
    searchTrack: assembleSearchTrackDeps(wiring.castDeps),
    peekSteal: assemblePeekStealDeps(wiring.castDeps, wiring.itemDeps),
    upDmg: wiring.upDmgDeps,
    selfBuff: assembleSelfBuffDeps(wiring.upDmgDeps),
    meleeSkill: wiring.attackDeps,
    turnCooldownSkill: wiring.attackDeps,
    options: wiring.optionsDeps,
    recall: assembleRecallDeps(wiring.moveDeps, wiring.attackDeps, wiring.followRegistry),
    prepare: assemblePrepareDeps(wiring.moveDeps, wiring.attackDeps),
    push: assemblePushDeps(wiring.moveDeps, wiring.itemDeps),
    quit: assembleQuitDeps(wiring.moveDeps, wiring.attackDeps),
    save: assembleSaveDeps(wiring.moveDeps, wiring.attackDeps),
    mail: assembleMailDeps(wiring.castDeps, wiring.mailStore),
    group: assembleGroupDeps(
      wiring.castDeps,
      wiring.attackDeps.combatRegistry,
      wiring.followRegistry,
      resolveConnection,
    ),
    family: assembleFamilyDeps(wiring, resolveConnection, noticeCooldown),
    marriage: assembleMarriageDeps(
      wiring.castDeps,
      wiring.attackDeps.combatRegistry,
      wiring.mailStore,
      noticeCooldown,
    ),
    house: assembleHouseDeps(wiring.castDeps, wiring.houseDirectory, wiring.houseInviteStore),
    map: assembleMapDeps(
      wiring.castDeps,
      wiring.moveDeps.tryMoveDeps.currentHour,
      wiring.resolveRoomById,
      wiring.worldMap,
      wiring.recordExploredRoom,
    ),
    board,
  }
}
