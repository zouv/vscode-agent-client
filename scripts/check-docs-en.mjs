import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`check-docs-en: ${message}`);
  process.exit(1);
}

function read(path) {
  try {
    return readFileSync(join(root, path), 'utf8');
  } catch {
    fail(`缺少英文文档 ${path}（发版前请翻译并更新）`);
  }
}

function parseVersionHeadings(text, label, chinese) {
  const headings = [];
  const re = /^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?\s*$/gm;
  let match;
  while ((match = re.exec(text)) !== null) {
    let raw = match[1].trim();
    if (raw === '未发布') {
      if (!chinese) { fail(`${label} 含未翻译的 [未发布] 标题；英文侧应使用 [Unreleased]`); }
      raw = 'Unreleased';
    } else if (raw === 'Unreleased' && chinese) {
      fail(`${label} 应使用 [未发布] 标题`);
    }
    headings.push({ version: raw, date: match[2] || null });
  }
  return headings;
}

function assertEnglish(label, text) {
  const withoutAllowed = text
    .replace(/\]\([^)]*\)/g, ']()')
    .replace(/`[^`\n]*`/g, '``')
    .replace(/中文|简体中文/g, '');
  const match = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/.exec(withoutAllowed);
  if (match) {
    const line = withoutAllowed.slice(0, match.index).split('\n').length;
    fail(`${label} 仍含中文内容（约第 ${line} 行，字符 ${JSON.stringify(match[0])}）；请先完成英文翻译`);
  }
}

function countHeadings(text) {
  return {
    h2: (text.match(/^## /gm) || []).length,
    h3: (text.match(/^### /gm) || []).length,
  };
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const readmeZh = readFileSync(join(root, 'README.md'), 'utf8');
const changelogZh = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const readmeEn = read('README.en.md');
const changelogEn = read('CHANGELOG.en.md');

if (!readmeEn.trim()) {
  fail('README.en.md 为空');
}
if (!changelogEn.trim()) {
  fail('CHANGELOG.en.md 为空');
}

assertEnglish('README.en.md', readmeEn);
assertEnglish('CHANGELOG.en.md', changelogEn);

const zhHeadings = parseVersionHeadings(changelogZh, 'CHANGELOG.md', true);
const enHeadings = parseVersionHeadings(changelogEn, 'CHANGELOG.en.md', false);
const zhNormalized = zhHeadings.map(h => `${h.version}|${h.date || ''}`);
const enNormalized = enHeadings.map(h => `${h.version}|${h.date || ''}`);

if (zhNormalized.join('\n') !== enNormalized.join('\n')) {
  const zhSet = new Set(zhNormalized);
  const enSet = new Set(enNormalized);
  const missing = zhNormalized.filter(h => !enSet.has(h));
  const extra = enNormalized.filter(h => !zhSet.has(h));
  fail(
    `CHANGELOG.en.md 与 CHANGELOG.md 的版本标题不一致` +
    (missing.length ? `；英文缺少 [${missing.join(', ')}]` : '') +
    (extra.length ? `；英文多出 [${extra.join(', ')}]` : '') +
    '（标题含版本号与日期；[未发布] 对应 [Unreleased]）',
  );
}

if (!enHeadings.some(h => h.version === pkg.version)) {
  fail(`CHANGELOG.en.md 缺少当前版本 ${pkg.version} 的条目（发版前请同步更新英文文档）`);
}

const zhReadmeHeadings = countHeadings(readmeZh);
const enReadmeHeadings = countHeadings(readmeEn);
if (zhReadmeHeadings.h2 !== enReadmeHeadings.h2 || zhReadmeHeadings.h3 !== enReadmeHeadings.h3) {
  fail(
    `README.en.md 的标题结构与 README.md 不一致` +
    `（中文 ##=${zhReadmeHeadings.h2} / ###=${zhReadmeHeadings.h3}；` +
    `英文 ##=${enReadmeHeadings.h2} / ###=${enReadmeHeadings.h3}）`,
  );
}

console.log(`check-docs-en: ok（README.en.md、CHANGELOG.en.md 已同步，版本 ${pkg.version}）`);
