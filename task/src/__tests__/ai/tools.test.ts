import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { executeTool } from '../../ai/tools';

describe('executeTool', () => {
  let parent: string;
  let repo: string;

  beforeEach(() => {
    parent = fs.mkdtempSync(path.join(os.tmpdir(), 'tools-'));
    repo = path.join(parent, 'repo');
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.mkdirSync(path.join(repo, '.git'));
    fs.writeFileSync(path.join(repo, 'src', 'a.ts'), 'const needle = 1;\nconst cost = "$(x)";\n');
    fs.writeFileSync(path.join(repo, 'b.md'), 'needle\n');
    fs.writeFileSync(path.join(repo, '.git', 'config'), 'needle TOKEN\n');
    fs.mkdirSync(path.join(parent, 'repo-other'));
    fs.writeFileSync(path.join(parent, 'repo-other', 'secret'), 'OUTSIDE\n');
  });
  afterEach(() => fs.rmSync(parent, { recursive: true, force: true }));

  describe('search_codebase', () => {
    it.each([
      ['command substitution', (m: string) => `$(touch ${m})`],
      ['backticks', (m: string) => `\`touch ${m}\``],
      ['quote break-out', (m: string) => `x"; touch ${m}; "`],
      ['escaped quote', (m: string) => `x\\"; touch ${m}; #`],
    ])('does not execute %s', async (_name, build) => {
      const marker = path.join(parent, 'marker');
      await executeTool('search_codebase', { pattern: build(marker) }, repo);
      await executeTool('search_codebase', { pattern: 'needle', file_pattern: build(marker) }, repo);
      expect(fs.existsSync(marker)).toBe(false);
    });

    it('treats a pattern starting with a dash as text', async () => {
      const out = await executeTool('search_codebase', { pattern: '--file=/etc/passwd' }, repo);
      expect(out).toMatch(/^No matches/);
    });

    it('finds matches, honours file_pattern and skips .git', async () => {
      const all = await executeTool('search_codebase', { pattern: 'needle' }, repo);
      expect(all).toContain('./src/a.ts:1:');
      expect(all).toContain('./b.md:1:');
      expect(all).not.toContain('TOKEN');
      const ts = await executeTool('search_codebase', { pattern: 'needle', file_pattern: 'src/**/*.ts' }, repo);
      expect(ts).toContain('Found 1 matches');
    });
  });

  describe('path access', () => {
    it.each(['../repo-other/secret', '/etc/passwd', '.git/config', 'src/../.git/config'])(
      'rejects %s',
      async (p) => {
        for (const tool of ['read_full_file', 'list_directory']) {
          expect(await executeTool(tool, { path: p }, repo)).toContain('Access denied');
        }
        expect(await executeTool('read_file_section', { path: p, start_line: 1, end_line: 2 }, repo)).toContain('Access denied');
      },
    );

    it('rejects symlinks that leave the repository or enter .git', async () => {
      fs.symlinkSync(path.join(parent, 'repo-other', 'secret'), path.join(repo, 'link'));
      fs.symlinkSync('.git', path.join(repo, 'gitlink'));
      expect(await executeTool('read_full_file', { path: 'link' }, repo)).toContain('Access denied');
      expect(await executeTool('read_full_file', { path: 'gitlink/config' }, repo)).toContain('Access denied');
    });

    it('reads normal files and hides .git from listings', async () => {
      expect(await executeTool('read_full_file', { path: 'src/a.ts' }, repo)).toContain('   1: const needle');
      expect(await executeTool('read_file_section', { path: 'src/a.ts', start_line: 2, end_line: 2 }, repo)).toContain('   2: const cost');
      expect(await executeTool('list_directory', { path: '.' }, repo)).toBe('Contents of .:\nb.md\nsrc/');
    });
  });
});
