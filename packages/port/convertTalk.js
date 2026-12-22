'use strict';
/*
 * 원본 몬스터 대화 디렉터리(legacy/muhan/objmon/talk) → data/talk/talk.json 변환기.
 *
 * 한글 음절이 하나라도 있는 파일만 옮긴다(영문 잔재 제외, 스펙 §3.2).
 * 원본 적재 루프 load_crt_tlk·talk_crt_act(files3.c:255-374)를 바이트 단위로 흉내 내
 * 키·응답·행동 항목을 파일 안 순서로 만들고, 플레이어 입력과 일치할 수 없는
 * 유령 항목과 빈 키 항목은 버린다. 실데이터에 없는 형식 이상은 변환 실패로 둔다.
 * 출력은 키 순서를 고정한 JSON.stringify(value, null, 2) + '\n'이다.
 *
 * 사용: node packages/port/convertTalk.js [talkDir] [outFile]
 *   기본값 legacy/muhan/objmon/talk → data/talk/talk.json (저장소 루트 기준)
 */
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.join(__dirname, '../..');
const DEFAULT_TALK_DIR = path.join(REPO_ROOT, 'legacy/muhan/objmon/talk');
const DEFAULT_OUT_FILE = path.join(REPO_ROOT, 'data/talk/talk.json');

const LF = 0x0a;
const CR = 0x0d;
// fgets(keystr, 80)·fgets(responsestr, 1024)가 줄바꿈까지 한 번에 읽는 내용 길이 상한
const KEY_LINE_MAX = 78;
const RESPONSE_LINE_MAX = 1022;
const MAX_WORDS = 4;

/** 잘못된 EUC-KR 바이트를 지워도 되는 줄. 이 밖에서 나오면 throw한다. */
const KNOWN_BAD_BYTES = [{ file: '아파트_수위_아저씨-127', line: 6 }];

const LENIENT = new TextDecoder('euc-kr');
const DECODER = new TextDecoder('euc-kr', { fatal: true });

/** fatal 디코드. 잘못된 바이트면 undefined. 디코더가 C1 제어 문자로 통과시키는 바이트도 거부한다. */
function tryDecode(bytes) {
  try {
    const text = DECODER.decode(bytes);
    return /[\u0080-\u009F]/.test(text) ? undefined : text;
  } catch {
    return undefined;
  }
}

/** 글자로 풀리지 않는 바이트만 뺀 새 버퍼를 돌려준다. */
function dropBadBytes(bytes) {
  const kept = [];
  for (let i = 0; i < bytes.length; ) {
    const size = bytes[i] < 0x80 ? 1 : 2;
    const char = bytes.subarray(i, i + size);
    const ok = tryDecode(char) !== undefined;
    if (ok) kept.push(...char);
    i += ok ? size : 1;
  }
  return Buffer.from(kept);
}

/** 줄 바이트를 문자열로 푼다. 예외 목록의 줄이면 잘못된 바이트를 지우고 기록한다. */
function decodeLine(bytes, file, line, stats) {
  const text = tryDecode(bytes);
  if (text !== undefined) return text;
  if (!KNOWN_BAD_BYTES.some((known) => known.file === file && known.line === line)) {
    throw new Error(`invalid EUC-KR byte at ${file}:${line}`);
  }
  const cleaned = dropBadBytes(bytes);
  stats.droppedBytes.push({ file, line, count: bytes.length - cleaned.length });
  return DECODER.decode(cleaned);
}

/** 파일 바이트를 LF 없는 줄 버퍼 배열로 나눈다. CR·LF로 끝나지 않는 파일은 거부한다. */
function splitLines(bytes, file) {
  if (bytes.includes(CR)) throw new Error(`CR in ${file}`);
  if (bytes[bytes.length - 1] !== LF) throw new Error(`${file} does not end with LF`);
  const lines = [];
  for (let start = 0; start < bytes.length; ) {
    const end = bytes.indexOf(LF, start);
    lines.push(bytes.subarray(start, end));
    start = end + 1;
  }
  return lines;
}

/** 원본 단어 문자: 바이트 > 127, 영숫자, '-'. */
function isWordByte(b) {
  return b > 127 || /[A-Za-z0-9-]/.test(String.fromCharCode(b));
}

/** talk_crt_act의 단어 분해. 단어 문자가 아닌 곳에서는 나아가지 못해 빈 단어가 된다. */
function splitWords(keyLine) {
  const words = [];
  let at = 0;
  do {
    const start = at;
    while (at < keyLine.length && isWordByte(keyLine[at])) at++;
    words.push(keyLine.subarray(start, at));
    while (at < keyLine.length && /\s/.test(String.fromCharCode(keyLine[at]))) at++;
  } while (words.length < MAX_WORDS && at < keyLine.length);
  return words;
}

/** 키 뒤 단어들을 행동으로 바꾼다. 행동이 아니면 null. */
function toAction([, kind, arg, target]) {
  if (kind === 'ATTACK') return { kind: 'attack' };
  if (kind === 'ACTION' && arg !== undefined) {
    return { kind: 'social', verb: arg, targetPlayer: target === 'PLAYER' };
  }
  if (kind === 'CAST' && arg !== undefined) return { kind: 'cast', spell: arg };
  if (kind === 'GIVE') {
    const objectId = Number.parseInt(arg, 10); // atoi와 같이 앞쪽 숫자만 읽는다
    return objectId > 0 ? { kind: 'give', objectId } : null;
  }
  return null;
}

/** 파일 하나를 load_crt_tlk 루프대로 읽어 항목 배열을 만든다. */
function loadEntries(bytes, file, stats) {
  const lines = splitLines(bytes, file);
  lines.forEach((line, i) => {
    const max = i % 2 === 0 ? KEY_LINE_MAX : RESPONSE_LINE_MAX;
    if (line.length > max) throw new Error(`line too long at ${file}:${i + 1}`);
  });

  const entries = [];
  for (let i = 0; i < lines.length; i += 2) {
    const words = splitWords(lines[i]);
    const response = lines[i + 1];
    if (words[0].length === 0) {
      // 응답 줄이 없으면 원본은 직전 응답 버퍼를 다시 쓰고, 그 버퍼가 비었으면 항목을 만들지 않는다
      if (response !== undefined || lines[i - 1]?.length > 0) stats.emptyKey++;
      continue;
    }
    if (response === undefined) throw new Error(`missing response after ${file}:${i + 1}`);
    const decoded = words.map((word) => decodeLine(word, file, i + 1, stats));
    entries.push({
      key: decoded[0],
      response: decodeLine(response, file, i + 2, stats),
      action: toAction(decoded),
    });
  }

  // 응답 줄까지 읽고도 feof가 거짓이라 한 번 더 돌며 직전 버퍼로 만드는 유령 항목.
  // 직전 키나 응답이 비었으면 strlen 0으로 루프가 끝나 생기지 않는다.
  const [lastKey, lastResponse] = lines.slice(-2);
  if (lines.length % 2 === 0 && lastKey.length > 0 && lastResponse.length > 0) stats.phantom++;
  return entries;
}

/** talkDir의 한글 대화 파일을 { files, stats }로 읽는다. stats는 버린 것의 집계다. */
function loadTalk(talkDir) {
  const stats = { phantom: 0, emptyKey: 0, droppedBytes: [] };
  const sources = fs
    .readdirSync(talkDir)
    .map((name) => ({ key: name.normalize('NFC'), bytes: fs.readFileSync(path.join(talkDir, name)) }))
    .filter(({ bytes }) => /[\uAC00-\uD7A3]/.test(LENIENT.decode(bytes)))
    // UTF-8 바이트 순서는 코드 포인트 순서와 같다
    .sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)));
  // fromEntries는 `__proto__` 같은 이름도 자기 키로 만든다.
  const files = Object.fromEntries(
    sources.map(({ key, bytes }) => [key, loadEntries(bytes, key, stats)]),
  );
  return { files, stats };
}

/** talkDir을 변환한 JSON 문자열을 돌려준다. */
function convertTalk(talkDir) {
  const value = {
    generatedFrom: 'legacy/muhan/objmon/talk',
    encoding: 'EUC-KR→UTF-8',
    files: loadTalk(talkDir).files,
  };
  return JSON.stringify(value, null, 2) + '\n';
}

module.exports = { convertTalk, loadTalk };

if (require.main === module) {
  const talkDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_TALK_DIR;
  const outFile = process.argv[3] ? path.resolve(process.argv[3]) : DEFAULT_OUT_FILE;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, convertTalk(talkDir));
  console.log(`wrote ${path.relative(process.cwd(), outFile)}`);
}
