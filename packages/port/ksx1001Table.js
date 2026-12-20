'use strict';
/*
 * ksx1001Table.js — KS X 1001 정적 표 생성기 (수동 실행 전용, 의존성 없음)
 *
 * 변환기(parseRoom.js·templates.js)와 같은 Node euc-kr 디코더로
 * lead 0xA1~0xFE(94행) × trail 0xA1~0xFE(94칸)를 디코드해 TS 소스로 쓴다.
 * 디코드 실패 칸은 빈 칸 표시 U+0000(소스에는 `\u0000` 이스케이프)으로 채운다.
 * C9·FE 행은 Node 디코더가 PUA(U+E000~U+E0BB)로 디코드하므로 포함한다.
 * 출력은 결정적이다(타임스탬프 없음). 빌드·테스트 스크립트에 연결하지 않는다.
 *
 * 사용법: node packages/port/ksx1001Table.js <출력 경로>
 */

const fs = require('node:fs');

const LEAD_MIN = 0xa1;
const LEAD_MAX = 0xfe;
const TRAIL_MIN = 0xa1;
const TRAIL_MAX = 0xfe;

const dec = new TextDecoder('euc-kr', { fatal: true });

/** 2바이트를 디코드한다. 실패하면 빈 칸 표시 U+0000. */
function decodePair(lead, trail) {
  try {
    return dec.decode(Uint8Array.of(lead, trail));
  } catch {
    return '\u0000';
  }
}

/** 행 문자열을 TS 문자열 리터럴로 쓴다. 빈 칸·따옴표·역슬래시만 이스케이프한다. */
function literal(row) {
  let out = "'";
  for (const ch of row) {
    if (ch === '\u0000') out += '\\u0000';
    else if (ch === "'") out += "\\'";
    else if (ch === '\\') out += '\\\\';
    else out += ch;
  }
  return out + "'";
}

function buildRows() {
  const rows = [];
  for (let lead = LEAD_MIN; lead <= LEAD_MAX; lead++) {
    let row = '';
    for (let trail = TRAIL_MIN; trail <= TRAIL_MAX; trail++) row += decodePair(lead, trail);
    rows.push(row);
  }
  return rows;
}

function render(rows) {
  const lines = [
    '// 이 파일은 생성 파일이다. 손으로 고치지 않는다.',
    '// 생성기: packages/port/ksx1001Table.js (Node euc-kr TextDecoder, fatal: true)',
    '// 재생성: node packages/port/ksx1001Table.js packages/shared/src/naming/ksx1001Table.ts',
    '// C9·FE 행은 Node 디코더가 PUA(U+E000~U+E0BB)로 디코드하므로 포함한다.',
    '// 행 i는 lead 0xA1+i, 칸 j(코드포인트 단위)는 trail 0xA1+j. 디코드 실패 칸은 \\u0000.',
    '',
    'export const KSX1001_ROWS: readonly string[] = [',
    ...rows.map((row) => `  ${literal(row)},`),
    ']',
    '',
  ];
  return lines.join('\n');
}

function main(argv) {
  const out = argv[2];
  if (!out) {
    process.stderr.write('사용법: node packages/port/ksx1001Table.js <출력 경로>\n');
    process.exit(1);
  }
  fs.writeFileSync(out, render(buildRows()));
}

if (require.main === module) main(process.argv);

module.exports = { buildRows, render };
