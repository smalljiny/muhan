/**
 * marriage/marriageLedger — 청혼 대기와 이혼 신청 원장. 원본의 PRDMAR(mtype.h:406)+`key[2]`와
 * PRDDIV(mtype.h:385)를 프로세스 메모리로 옮긴다(marriage-commands 스펙 §3.3·D2).
 *
 * - 키와 청혼 상대는 이름이 아니라 캐릭터 id다.
 * - 저장하지 않는다. 세션이 끝나도 지우지 않아 재접속 뒤에 이어지고, 서버 재시작에만 사라진다.
 */
export interface MarriageLedger {
  /** 내가 청혼한 상대의 캐릭터 id(PRDMAR + `key[2]`). 청혼 대기가 없으면 undefined. */
  proposalOf(characterId: string): string | undefined
  /** 청혼을 적는다. 앞선 청혼이 있으면 덮어쓴다. */
  propose(characterId: string, targetId: string): void
  /** 청혼을 취소한다. 있었으면 true. */
  cancelProposal(characterId: string): boolean
  /** 이혼을 신청해 두었는지(PRDDIV). */
  hasDivorceRequest(characterId: string): boolean
  requestDivorce(characterId: string): void
  /** 이혼 신청을 취소한다. 있었으면 true. */
  cancelDivorce(characterId: string): boolean
  /** 그 사람의 청혼과 이혼 신청을 모두 지운다. */
  clear(characterId: string): void
}

export function createMarriageLedger(): MarriageLedger {
  const proposals = new Map<string, string>()
  const divorceRequests = new Set<string>()

  return {
    proposalOf: (characterId) => proposals.get(characterId),
    propose(characterId, targetId) {
      proposals.set(characterId, targetId)
    },
    cancelProposal: (characterId) => proposals.delete(characterId),
    hasDivorceRequest: (characterId) => divorceRequests.has(characterId),
    requestDivorce(characterId) {
      divorceRequests.add(characterId)
    },
    cancelDivorce: (characterId) => divorceRequests.delete(characterId),
    clear(characterId) {
      proposals.delete(characterId)
      divorceRequests.delete(characterId)
    },
  }
}
