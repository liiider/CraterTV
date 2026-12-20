/** @jest-environment node */

import { readFileSync } from 'fs';
import { resolve } from 'path';

import { changelog } from '@/lib/changelog';
import { CURRENT_VERSION } from '@/lib/version';

import { parseChangelog } from '../../../scripts/convert-changelog';

const read = (file: string) =>
  readFileSync(resolve(__dirname, '../../..', file), 'utf8').replace(
    /\r\n/g,
    '\n'
  );

describe('CraterTV release metadata', () => {
  it('keeps the update check, package and version panel in sync', () => {
    expect(read('VERSION.txt').trim()).toBe(CURRENT_VERSION);
    expect(JSON.parse(read('package.json')).version).toBe(CURRENT_VERSION);
    expect(changelog[0].version).toBe(CURRENT_VERSION);
    expect(parseChangelog(read('CHANGELOG')).versions).toEqual(changelog);
  });

  it('documents the latest release and its date at the top of the README history', () => {
    const readme = read('README.md');
    expect(readme).toContain(`当前版本为 \`${CURRENT_VERSION}\``);
    expect(readme.match(/^## 近期更新\s+### (.+)$/m)?.[1]).toBe(
      `${CURRENT_VERSION} · ${changelog[0].date}`
    );
  });

  it('rejects a malformed or repeated release instead of reusing an older number', () => {
    const older = '## [1.9.0] - 2026-01-01\n### Fixed\n- 修复';
    for (const version of ['1.10', '1.9.0', '1.8.9']) {
      expect(() =>
        parseChangelog(
          `## [${version}] - 2026-01-02\n### Added\n- 新增\n${older}`
        )
      ).toThrow();
    }
    expect(
      parseChangelog(`## [1.10.0] - 2026-01-02\n### Added\n- 新增\n${older}`)
        .versions[0].version
    ).toBe('1.10.0');
  });
});
