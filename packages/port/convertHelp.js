'use strict';
/*
 * 원본 도움말 디렉터리(legacy/muhan/help) → data/help/help.json 변환기.
 *
 * 대상: welcome·helpfile·spellfile·policy와 help.<N>·spell.<N>만 (스펙 §3.2).
 * 각 파일을 EUC-KR(fatal)로 디코드하고 \r을 모두 지운 뒤 \n으로 나눠
 * 마지막 빈 조각 하나를 버린다. 탭·줄 끝 공백·빈 줄과 내용은 그대로 둔다.
 * 출력은 키 순서를 고정한 JSON.stringify(value, null, 2) + '\n'이다.
 *
 * 사용: node packages/port/convertHelp.js [helpDir] [outFile]
 *   기본값 legacy/muhan/help → data/help/help.json (저장소 루트 기준)
 */
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.join(__dirname, '../..');
const DEFAULT_HELP_DIR = path.join(REPO_ROOT, 'legacy/muhan/help');
const DEFAULT_OUT_FILE = path.join(REPO_ROOT, 'data/help/help.json');

const HELP_RE = /^help\.([0-9]+)$/;
const SPELL_RE = /^spell\.([0-9]+)$/;

const DECODER = new TextDecoder('euc-kr', { fatal: true });

/** 파일 하나를 줄 배열로 읽는다. 잘못된 EUC-KR 바이트면 throw한다. */
function readLines(file) {
  const text = DECODER.decode(fs.readFileSync(file)).replace(/\r/g, '');
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** 이름이 re에 맞는 파일을 번호 오름차순 { "<번호>": 줄 배열 }로 모은다. */
function collectNumbered(helpDir, names, re) {
  const nos = [];
  for (const name of names) {
    const m = re.exec(name);
    if (m) nos.push({ no: Number(m[1]), name });
  }
  nos.sort((a, b) => a.no - b.no);
  const out = {};
  for (const { no, name } of nos) {
    const key = String(no);
    if (Object.hasOwn(out, key)) throw new Error(`duplicate help number ${key}: ${name}`);
    out[key] = readLines(path.join(helpDir, name));
  }
  return out;
}

/** helpDir을 변환한 JSON 문자열을 돌려준다. */
function convertHelp(helpDir) {
  const names = fs.readdirSync(helpDir);
  const doc = (name) => readLines(path.join(helpDir, name));
  const value = {
    generatedFrom: 'legacy/muhan/help',
    encoding: 'EUC-KR→UTF-8',
    welcome: doc('welcome'),
    index: doc('helpfile'),
    spells: doc('spellfile'),
    policy: doc('policy'),
    commands: collectNumbered(helpDir, names, HELP_RE),
    spellDocs: collectNumbered(helpDir, names, SPELL_RE),
  };
  return JSON.stringify(value, null, 2) + '\n';
}

module.exports = { convertHelp };

if (require.main === module) {
  const helpDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_HELP_DIR;
  const outFile = process.argv[3] ? path.resolve(process.argv[3]) : DEFAULT_OUT_FILE;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, convertHelp(helpDir));
  console.log(`wrote ${path.relative(process.cwd(), outFile)}`);
}
