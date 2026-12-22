import type { Character, ObjectInstance } from 'shared'
import { isMarried } from '../marriage/marriageRules.js'
import { FEMALE } from './flags.js'
import type { WearActor } from './wear.js'

/**
 * 캐릭터 문서 → 착용 주체 어댑터(스펙 D11).
 *
 * - `class`·`level`·`race`·`alignment`는 문서 값을 그대로 쓴다.
 * - `gender`가 없으면 여성으로 본다. 오라클 성별 판정은 PMALES 유무라(`command3.c:68`) 미설정은 남성이 아니다.
 * - `married`는 배우자 이름으로 판정한다. 원본은 착용할 때만 보므로(`command3.c:105`) 이혼해도 입은 것은 벗기지 않는다.
 *
 * 순수 함수다 — 입력 문서를 변형하지 않는다.
 */
export function toWearActor(
  character: Pick<Character, 'class' | 'level' | 'race' | 'alignment' | 'gender' | 'spouseName'>,
): WearActor {
  return {
    class: character.class,
    level: character.level,
    race: character.race,
    alignment: character.alignment,
    gender: character.gender ?? FEMALE,
    married: isMarried(character),
  }
}

/** ONEWEV 귀속 소유자 위치 — 오라클 `obj->key[2]`(command3.c:831). */
const BOUND_OWNER_KEY_INDEX = 2

/**
 * ONEWEV 귀속 소유 일치 — 오라클 `strcmp(obj->key[2], ply->name) == 0`(command3.c:831)을 인스턴스 `keys`로 옮긴다.
 * `keys[2]`가 없으면 일치하지 않는다.
 */
export function isBoundOwner(
  instance: Pick<ObjectInstance, 'keys'>,
  character: Pick<Character, 'name'>,
): boolean {
  return instance.keys[BOUND_OWNER_KEY_INDEX] === character.name
}
