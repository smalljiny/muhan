# Implementation Plan: world-room-files-sync

## Overview
PR #287이 번들 `data/world/rooms.json`만 다시 커밋해, 방별 파일 `data/world/rooms/r#####.json` 2,341개 가운데 482개에 방 몬스터의 `carry` 필드가 빠져 있다. 이 계획은 현재 변환기로 `data/world/`를 다시 만들어 방별 파일을 번들과 맞추고(Story 1), 커밋된 방별 파일과 번들이 다시 어긋나면 어긋난 방 id와 재생성 명령을 알려 주며 실패하는 가드 테스트를 `packages/port`에 둔다(Story 2). 변환기(`convertWorld.js`·`parseRoom.js`·`templates.js`)와 서버 로딩 경로, `events.json`은 바꾸지 않는다.

참조 문서: 변환기 산출물을 설명하는 기준 스펙은 `docs/specs/creature-spawn.md`의 "converter 확장" 절(방 몬스터 `carry`, 번들 `rooms.json` 언급)이다. 가드 테스트를 알리는 한 줄은 구현 뒤 참조 문서 갱신 단계에서 이 절에 더하며, 이 계획의 Story로 두지 않는다.

## Spec Reference
> Based on: `docs/topics/world-room-files-sync/spec.md`

## Story List

### [x] Story 1: 방별 방 파일을 현재 변환기로 재생성
- **Type**: config
- **Goal**: 현재 변환기로 `data/world/`를 다시 만들어 방별 파일 482개의 `carry` 누락을 고치고, 다른 산출물은 바뀌지 않게 한다(spec Goal 1).
- **Tasks**:
  - [x] T1.1 — Run convertWorld.js on legacy/muhan into data/world without --pretty
    - 명령: `node packages/port/convertWorld.js legacy/muhan data/world` (저장소 루트에서, `--pretty` 없이)
    - 변환기·`legacy/muhan`은 수정하지 않는다
  - [x] T1.2 — Verify the diff is limited to the 482 per-room files
    - 바뀐 경로가 `data/world/rooms/r#####.json` 밖에 있으면(`rooms.json`·`objects.json`·`creatures.json`·`meta.json`·`events.json` 포함) 커밋하지 않고 멈춰 원인을 확인한다(spec §3.1)
    - 새로 생기거나 지워진 방별 파일이 없어야 한다(`git status --porcelain data/world`에 `??`·`D` 없음)
  - [x] T1.3 — Verify each per-room file deep-equals its bundle room
  - [x] T1.4 — Run port and shared test suites to confirm nothing breaks
- **Completion Criteria**:
  - [x] `git diff --name-only -- packages/port legacy/muhan` 출력이 비어 있다 — 변환기와 원본 데이터를 고치지 않았다
  - [x] `git diff --name-only -- data/world | wc -l` 출력이 `482`다
  - [x] `git diff --name-only -- data/world | grep -v -E '^data/world/rooms/r[0-9]{5}\.json$'`가 출력 없이 exit 1로 끝난다(방별 파일 밖 변경 0)
  - [x] `git status --porcelain data/world | grep -v '^ M '`가 출력 없이 exit 1로 끝난다(추가·삭제·미추적 파일 0)
  - [x] 다음 명령이 exit 0으로 끝나고 `ok 2341`을 출력한다(모든 방별 파일이 번들의 같은 `id` 방과 깊은 비교로 같고, 개수가 같음):
    ```bash
    node -e "const fs=require('fs'),p=require('path'),u=require('util');const d='data/world';const b=new Map(JSON.parse(fs.readFileSync(p.join(d,'rooms.json'))).map(r=>[r.id,r]));const fs2=fs.readdirSync(p.join(d,'rooms')).filter(f=>/^r\d{5}\.json$/.test(f));let bad=0;for(const f of fs2){const r=JSON.parse(fs.readFileSync(p.join(d,'rooms',f)));if(!u.isDeepStrictEqual(r,b.get(r.id)))bad++;}if(bad||fs2.length!==b.size){console.error('bad',bad,fs2.length,b.size);process.exit(1)}console.log('ok',fs2.length)"
    ```
  - [x] `pnpm --filter @muhan/port test`가 통과한다
  - [x] `pnpm --filter shared test`가 통과한다(`worldLoader.test.ts`가 `rooms/r00000.json`을 읽는 경로 보존)
- **Done**: 7d62dd0aab6d11e8e649220f620a7035b834f92e
- **Commit**: `fix(world): 방별 방 파일을 재생성해 몬스터 carry 누락을 고친다`
  ```
  PR #287이 번들 rooms.json만 다시 커밋해 rooms/r#####.json 482개에
  방 몬스터 carry가 빠져 있었다. 현재 변환기 출력으로 맞춘다.
  다른 산출물은 바이트 단위로 같다.

  Refs #289
  ```

### [ ] Story 2: 방별 파일과 번들 rooms.json 일치 가드 테스트
- **Type**: tdd
- **Goal**: 커밋된 방별 파일과 번들 `rooms.json`이 내용·개수에서 어긋나면 어긋난 방 id와 재생성 명령을 담은 메시지로 실패하는 `node --test` 가드를 `packages/port`에 둔다(spec Goal 2·3, D2·D3).
- **Tasks**:
  - [ ] T2.1 — Write failing fixture tests for room file vs bundle comparison
    - 새 테스트 파일: `packages/port/roomFilesSync.test.js` (`node:test` + `node:assert/strict`, CommonJS — 기존 `convertWorld.carry.test.js` 형식을 따른다)
    - 픽스처: `fs.mkdtempSync(path.join(os.tmpdir(), 'muhan-roomsync-'))`에 `rooms.json`과 `rooms/r#####.json`을 직접 써서 만들고 `after`에서 지운다
    - 케이스: (a) 일치 → 어긋남 없음, (b) 키 순서만 다름 → 어긋남 없음(D2: 파싱 뒤 깊은 비교), (c) 방 하나의 몬스터 `carry` 누락 → `differing`에 그 id, (d) 방별 파일에만 있는 방 → `onlyInFiles`, (e) 번들에만 있는 방 → `onlyInBundle`, (f) `r#####.json` 패턴이 아닌 파일은 무시
    - 메시지 케이스: 어긋남이 있으면 메시지에 어긋난 방 id와 `node packages/port/convertWorld.js legacy/muhan data/world`가 들어간다
    - 구현이 없어 RED로 실패하는 것을 확인한다
  - [ ] T2.2 — Implement findRoomFileMismatches and formatRoomFileMismatches
    - 새 모듈: `packages/port/roomFilesSync.js` (CommonJS, 의존성 없음, 읽기만 함 — 변환기를 실행하지 않는다)
    - `findRoomFileMismatches(worldDir)` → `{ differing: number[], onlyInFiles: number[], onlyInBundle: number[], fileCount: number, bundleCount: number }`. 번들은 `id`로 색인, 방별 파일은 `rooms/` 안 `/^r\d{5}\.json$/` 파일을 파싱해 그 `id`로 대조, 비교는 `util.isDeepStrictEqual`. id 배열은 오름차순
    - `formatRoomFileMismatches(result)` → 세 분류별 id 목록(분류마다 앞 20개 + 총 개수)과 재생성 명령 한 줄을 담은 문자열
    - 변환기 파일(`convertWorld.js`·`parseRoom.js`·`templates.js`)은 수정하지 않는다
  - [ ] T2.3 — Add the real-data guard test over committed data/world
    - 같은 테스트 파일에 `path.join(__dirname, '../../data/world')`를 대상으로: 세 분류가 모두 비어 있고 `fileCount === bundleCount`임을 단언. 실패 시 `assert` 메시지로 `formatRoomFileMismatches` 결과를 넘긴다
  - [ ] T2.4 — Run port test and lint
- **Completion Criteria**:
  - [ ] `packages/port/roomFilesSync.test.js`의 픽스처 케이스 (a)~(f)와 메시지 케이스가 있고, 구현 전 RED 실패를 확인했다
  - [ ] `pnpm --filter @muhan/port test`가 통과하고, 실데이터 가드 테스트가 그 실행에 포함된다(`node --test packages/port/roomFilesSync.test.js` 출력에 실데이터 테스트 이름이 `ok`로 나온다)
  - [ ] 메시지 케이스가 어긋난 방 id와 문자열 `node packages/port/convertWorld.js legacy/muhan data/world`의 포함을 단언한다(spec Goal 3)
  - [ ] 개수 불일치 케이스((d)·(e))가 실패로 판정됨을 단언한다(spec Goal 2: 한쪽에만 있는 방이 있으면 실패)
  - [ ] `pnpm --filter @muhan/port lint`가 통과한다
  - [ ] 변환기 동작 보존: `git diff --name-only HEAD -- packages/port/convertWorld.js packages/port/parseRoom.js packages/port/templates.js`가 출력이 없다
  - [ ] 커밋된 데이터 보존: `git diff --name-only HEAD -- data/world`가 출력이 없다(가드는 데이터를 읽기만 함)
- **Commit**: `test(port): 방별 방 파일과 번들 rooms.json의 일치 가드를 둔다`
  ```
  변환기 산출물의 일부만 커밋하면 방별 파일과 번들이 어긋난다.
  커밋된 data/world를 읽어 같은 id 방을 깊은 비교하고 개수를 대조하며,
  어긋나면 방 id와 재생성 명령을 알려 준다.

  Refs #289
  ```
