import type {
  BoardListOptions,
  BoardPost,
  BoardPostInsert,
  BoardReadOptions,
} from '../repo/boardRepository.js'

/**
 * 게시판 저장소 계약(room-bulletin-boards 계획 "스펙과 다르게 판단한 점" 1·2).
 *
 * 게시판 흐름이 쓰는 저장소 메서드를 한 묶음으로 둔다. 부팅은 `BoardRepository` 인스턴스를
 * 그대로 싣는다(이름 조회가 필요 없어 합성 함수를 두지 않는다). 묶음 파일이 타입만 가져가도록
 * import는 모두 타입이다.
 */

/** 글 하나 저장 입력 — `_id`·`schemaVersion`·`lineCount`·`readnum`은 저장소가 채운다. */
export type BoardPostInput = BoardPostInsert

/** 저장소가 돌려주는 글 하나. */
export type StoredBoardPost = BoardPost

/** 목록 조회 옵션. */
type BoardListQuery = BoardListOptions

/** 조회수 갱신 옵션. */
type BoardReadQuery = BoardReadOptions

/** 게시판 흐름이 쓰는 저장소 계약. 모든 메서드는 저장소 오류를 그대로 throw한다. */
export interface BoardStore {
  /** 게시판의 다음 글 번호(첫 번호 2)를 원자 발급한다. */
  allocateNumber(board: number): Promise<number>
  insertPost(post: BoardPostInput): Promise<void>
  /** number 내림차순 목록. includeDeleted가 false면 삭제(readnum < 0) 글을 뺀다. */
  listPosts(board: number, query: BoardListQuery): Promise<StoredBoardPost[]>
  findPost(board: number, number: number): Promise<StoredBoardPost | null>
  /**
   * 조회수를 원자 갱신하고 갱신 전 글을 돌려준다. includeDeleted가 false면 삭제(readnum < 0) 글을 세지
   * 않는다. 맞는 글이 없으면 아무것도 바꾸지 않고 null.
   */
  readAndCount(
    board: number,
    number: number,
    query: BoardReadQuery,
  ): Promise<StoredBoardPost | null>
  /** 지우지 않은 글을 원자적으로 지우고 갱신 뒤 글을 돌려준다. 이미 지웠거나 없으면 바꾸지 않고 null. */
  deletePost(board: number, number: number): Promise<StoredBoardPost | null>
}
