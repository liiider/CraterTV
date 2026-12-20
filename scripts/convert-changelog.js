#!/usr/bin/env node

/* eslint-disable no-console, @typescript-eslint/no-var-requires */

const fs = require('fs');
const path = require('path');

function parseChangelog(content) {
  const lines = content.split('\n');
  const versions = [];
  let currentVersion = null;
  let currentSection = null;
  let inVersionContent = false;

  for (const line of lines) {
    const trimmedLine = line.trim();

    // 匹配版本行: ## [X.Y.Z] - YYYY-MM-DD
    const versionMatch = trimmedLine.match(
      /^## \[((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})\] - (\d{4}-\d{2}-\d{2})$/
    );
    if (/^##(?!#)/.test(trimmedLine) && !versionMatch) {
      throw new Error(`无效的发布标题 ${trimmedLine}`);
    }
    if (versionMatch) {
      if (currentVersion) {
        if (
          currentVersion.version.localeCompare(versionMatch[1], 'en', {
            numeric: true,
          }) <= 0
        ) {
          throw new Error('请递增版本号，并按从新到旧的顺序排列 CHANGELOG');
        }
        versions.push(currentVersion);
      }

      currentVersion = {
        version: versionMatch[1],
        date: versionMatch[2],
        added: [],
        changed: [],
        fixed: [],
        content: [], // 用于存储原始内容，当没有分类时使用
      };
      currentSection = null;
      inVersionContent = true;
      continue;
    }

    // 如果遇到下一个版本或到达文件末尾，停止处理当前版本
    if (inVersionContent && currentVersion) {
      // 匹配章节标题
      if (trimmedLine === '### Added') {
        currentSection = 'added';
        continue;
      } else if (trimmedLine === '### Changed') {
        currentSection = 'changed';
        continue;
      } else if (trimmedLine === '### Fixed') {
        currentSection = 'fixed';
        continue;
      }

      // 匹配条目: - 内容
      if (trimmedLine.startsWith('- ') && currentSection) {
        const entry = trimmedLine.substring(2);
        currentVersion[currentSection].push(entry);
      } else if (
        trimmedLine &&
        !trimmedLine.startsWith('#') &&
        !trimmedLine.startsWith('###')
      ) {
        currentVersion.content.push(trimmedLine);
      }
    }
  }

  // 添加最后一个版本
  if (currentVersion) {
    versions.push(currentVersion);
  } else {
    throw new Error('CHANGELOG 中缺少发布记录');
  }

  // 后处理：如果某个版本没有分类内容，但有 content，则将 content 放到 changed 中
  versions.forEach((version) => {
    const hasCategories =
      version.added.length > 0 ||
      version.changed.length > 0 ||
      version.fixed.length > 0;
    if (!hasCategories && version.content.length > 0) {
      version.changed = version.content;
    }
    // 清理 content 字段
    delete version.content;
  });

  return { versions };
}

function generateTypeScript(changelogData) {
  const entries = changelogData.versions
    .map((version) => {
      const entriesFor = (items) =>
        items.map((item) => JSON.stringify(item)).join(',\n');

      return `  {
    version: "${version.version}",
    date: "${version.date}",
    added: [
${entriesFor(version.added) || '      // 无新增内容'}
    ],
    changed: [
${entriesFor(version.changed) || '      // 无变更内容'}
    ],
    fixed: [
${entriesFor(version.fixed) || '      // 无修复内容'}
    ]
  }`;
    })
    .join(',\n');

  return `// 此文件由 scripts/convert-changelog.js 自动生成
// 请勿手动编辑

export interface ChangelogEntry {
  version: string;
  date: string;
  added: string[];
  changed: string[];
  fixed: string[];
}

export const changelog: ChangelogEntry[] = [
${entries}
];

export default changelog;
`;
}

function replaceVersion(text, pattern, replacement, file) {
  if (!pattern.test(text)) throw new Error(`${file} 中找不到当前版本号`);
  return text.replace(pattern, replacement);
}

async function main() {
  const prettier = require('prettier');
  const root = path.resolve(__dirname, '..');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const data = parseChangelog(read('CHANGELOG'));
  const { version, date } = data.versions[0];
  const pkg = JSON.parse(read('package.json'));
  if (typeof pkg.version !== 'string') {
    throw new Error('package.json 中找不到当前版本号');
  }
  const readme = read('README.md');
  const heading = readme.match(/^## 近期更新\s+### (.+)$/m)?.[1];
  if (heading !== `${version} · ${date}`) {
    throw new Error(
      `请先在 README.md 的近期更新顶部添加 ### ${version} · ${date}`
    );
  }

  // 校验全部输入后再写入。本地与 CI 均以 CHANGELOG 首条记录为准。
  const outputs = {
    'README.md': replaceVersion(
      readme,
      /当前版本为 `[\d.]+`/,
      `当前版本为 \`${version}\``,
      'README.md'
    ),
    'package.json': JSON.stringify({ ...pkg, version }, null, 2) + '\n',
    'VERSION.txt': `${version}\n`,
    'src/lib/version.ts': replaceVersion(
      read('src/lib/version.ts'),
      /^const CURRENT_VERSION = ['"][\d.]+['"];/m,
      `const CURRENT_VERSION = '${version}';`,
      'src/lib/version.ts'
    ),
    'src/lib/changelog.ts': await prettier.format(generateTypeScript(data), {
      ...require('../.prettierrc.js'),
      parser: 'typescript',
    }),
  };

  const files = Object.entries(outputs).map(([file, text]) => {
    const previous = read(file);
    const eol = previous.includes('\r\n') ? '\r\n' : '\n';
    const next = text.replace(/\r?\n/g, eol);
    return { file, previous, next };
  });
  for (const { file, previous, next } of files) {
    if (previous !== next) {
      fs.writeFileSync(path.join(root, file), next, 'utf8');
      console.log(`已更新 ${file}`);
    }
  }
  console.log(`CraterTV ${version} 版本信息已同步`);
}

module.exports = { parseChangelog };

if (require.main === module) {
  main().catch((error) => {
    console.error('版本同步失败', error.message);
    process.exitCode = 1;
  });
}
