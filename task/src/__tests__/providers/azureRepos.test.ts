import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import {
  AzureReposProvider, buildAuthHeader, buildFileDiff, isUnresolvedMacro, resolveAzureReposInputs,
} from '../../providers/azureRepos';
import { splitDiffByFile } from '../../ai/reviewer';

type Reply = { status?: number; json?: unknown; raw?: Buffer };
type Seen = { method: string; url: URL; auth?: string; body: any };

describe('AzureReposProvider over HTTP', () => {
  let server: http.Server;
  let handler: (r: Seen) => Reply;
  let seen: Seen[];
  let provider: AzureReposProvider;
  const repository = 'My Project/my repo';

  beforeEach(async () => {
    seen = [];
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const r: Seen = {
          method: req.method!, url: new URL(req.url!, 'http://x'),
          auth: req.headers.authorization, body: body ? JSON.parse(body) : undefined,
        };
        seen.push(r);
        const reply = handler(r);
        res.statusCode = reply.status ?? 200;
        res.setHeader('Content-Type', reply.raw ? 'application/octet-stream' : 'application/json');
        res.end(reply.raw ?? JSON.stringify(reply.json ?? {}));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/myorg/`;
    provider = new AzureReposProvider({ accessToken: 'pat', serverUrl: url });
  });
  afterEach(() => new Promise((r) => server.close(r)));

  const files: Record<string, Buffer> = {
    'base:/src/a.ts': Buffer.from('one\ntwo\n'), 'head:/src/a.ts': Buffer.from('one\nTWO\n'),
    'head:/new.ts': Buffer.from('n\n'), 'base:/old.ts': Buffer.from('o\n'),
    'base:/was.ts': Buffer.from('same\nx\n'), 'head:/now.ts': Buffer.from('same\ny\n'),
  };
  const prHandler = (r: Seen): Reply => {
    const p = r.url.pathname;
    if (p.endsWith('/iterations')) {
      return { json: { value: [
        { id: 2, commonRefCommit: { commitId: 'base' }, sourceRefCommit: { commitId: 'head' } },
        { id: 1, commonRefCommit: { commitId: 'older' }, sourceRefCommit: { commitId: 'older' } },
      ] } };
    }
    if (p.endsWith('/iterations/2/changes')) {
      return r.url.searchParams.get('$skip') === '0'
        ? { json: { changeEntries: [
            { changeType: 'edit', item: { path: '/src/a.ts' } },
            { changeType: 'add', item: { path: '/new.ts' } },
          ], nextSkip: 2, nextTop: 2 } }
        : { json: { changeEntries: [
            { changeType: 'delete', item: { path: '/old.ts' } },
            { changeType: 'edit, rename', item: { path: '/now.ts' }, originalPath: '/was.ts' },
            { changeType: 'delete, sourceRename', item: { path: '/was.ts' } },
          ], nextSkip: 0, nextTop: 0 } };
    }
    const q = r.url.searchParams;
    const file = files[`${q.get('versionDescriptor.version')}:${q.get('path')}`];
    return file ? { raw: file } : { status: 404 };
  };

  it('builds the diff of the latest iteration across pages', async () => {
    handler = prHandler;
    const diff = await provider.getDiff({ repository, prNumber: 7 });
    expect(splitDiffByFile(diff).map((f) => f.file)).toEqual(['src/a.ts', 'new.ts', 'old.ts', 'now.ts']);
    expect(diff).toContain('-two\n+TWO\n');
    expect(diff).toContain('rename from was.ts\nrename to now.ts\n');
    expect(diff).toContain('--- a/old.ts\n+++ /dev/null\n');
    expect(seen[0].url.pathname).toBe('/myorg/My%20Project/_apis/git/repositories/my%20repo/pullRequests/7/iterations');
    expect(seen[0].url.searchParams.get('api-version')).toBeTruthy();
  });

  it('posts summary and inline threads', async () => {
    handler = () => ({ json: {} });
    await provider.postComment({ repository, prNumber: 7, body: 'hello' });
    await provider.postReviewComments({ repository, prNumber: 7, comments: [
      { path: 'src/a.ts', line: 2, body: 'bad', suggestion: 'good' },
    ] });
    expect(seen[0].body.comments[0].content).toBe('hello');
    expect(seen[0].body.threadContext).toBeUndefined();
    expect(seen[1].body.threadContext).toEqual({
      filePath: '/src/a.ts', rightFileStart: { line: 2, offset: 1 }, rightFileEnd: { line: 2, offset: 1 },
    });
    expect(seen[1].body.comments[0].content).toContain('```suggestion\ngood\n```');
  });

  it('keeps going when one inline comment fails', async () => {
    let n = 0;
    handler = () => (n++ === 0 ? { status: 400 } : { json: {} });
    const log = jest.spyOn(console, 'log').mockImplementation();
    await provider.postReviewComments({ repository, prNumber: 7, comments: [
      { path: 'a', line: 1, body: 'x' }, { path: 'b', line: 1, body: 'y' },
    ] });
    expect(seen).toHaveLength(2);
    log.mockRestore();
  });

  it('creates and finds pull requests', async () => {
    const pr = { pullRequestId: 9, title: 'T', sourceRefName: 'refs/heads/feature/x', targetRefName: 'refs/heads/main' };
    handler = (r) => (r.method === 'POST' ? { status: 201, json: pr } : { json: { value: [pr] } });
    const created = await provider.createPR({ repository, sourceBranch: 'feature/x', targetBranch: 'main', title: 'T', description: '' });
    expect(created.url).toMatch(/\/myorg\/My%20Project\/_git\/my%20repo\/pullrequest\/9$/);
    expect(seen[0].body.sourceRefName).toBe('refs/heads/feature/x');
    expect((await provider.findExistingPR(repository, 'feature/x', 'main'))?.sourceBranch).toBe('feature/x');
  });

  it.each([[203, /token was rejected/], [302, /token was rejected/], [401, /token was rejected/], [403, /Contribute to pull requests/]])(
    'explains HTTP %i without leaking the token',
    async (status, message) => {
      handler = () => ({ status });
      const err: any = await provider.getDiff({ repository, prNumber: 7 }).catch((e) => e);
      expect(err.message).toMatch(message);
      expect(JSON.stringify(err, Object.getOwnPropertyNames(err))).not.toContain(Buffer.from(':pat').toString('base64'));
    },
  );
});

describe('buildFileDiff', () => {
  // git is the independent judge: applying our diff must reproduce the new file exactly.
  const roundTrip = (before: string | null, after: string | null) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-'));
    try {
      const file = path.join(dir, 'f.txt');
      if (before !== null) fs.writeFileSync(file, before);
      const diff = buildFileDiff('/f.txt', '/f.txt', Buffer.from(before ?? ''), Buffer.from(after ?? ''), before === null, after === null);
      execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { cwd: dir, input: diff, stdio: 'pipe' });
      expect(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null).toBe(after);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  it.each<[string, string | null, string | null]>([
    ['edit', 'a\nb\nc\n', 'a\nB\nc\n'],
    ['insert at top', 'a\nb\n', 'x\na\nb\n'],
    ['add file', null, 'a\nb\n'],
    ['delete file', 'a\nb\n', null],
    ['lose final newline', 'a\nb\n', 'a\nb'],
    ['CRLF', 'a\r\nb\r\n', 'a\r\nc\r\n'],
    ['unicode', 'čćž\n', 'šđ\n'],
  ])('%s applies cleanly with git', (_n, before, after) => roundTrip(before, after));

  it('random edits apply cleanly with git', () => {
    let seed = 42;
    const rand = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let round = 0; round < 40; round++) {
      const before = Array.from({ length: 60 }, () => `line ${rand(20)}`);
      const after = before.flatMap((l) => (rand(10) === 0 ? [] : rand(10) === 0 ? [l, `new ${rand(99)}`] : [l]));
      after.push(`end ${round}`);
      roundTrip(before.join('\n') + '\n', after.join('\n') + '\n');
    }
  });

  it('does not diff binary or oversized files', () => {
    expect(buildFileDiff('/a', '/a', Buffer.from([1, 0]), Buffer.from([2, 0]), false, false)).toContain('Binary files');
    expect(buildFileDiff('/a', '/a', Buffer.from('a'), Buffer.alloc(1024 * 1024 + 1, 'x'), false, false)).toContain('too large');
  });
});

describe('pipeline defaults', () => {
  const vars: Record<string, string> = {
    'System.TeamProject': 'Proj', 'Build.Repository.Provider': 'TfsGit', 'Build.Repository.Name': 'app',
    'System.CollectionUri': 'https://dev.azure.com/org/', 'System.PullRequest.PullRequestId': '12',
  };
  const resolve = (inputs = {}, v = vars) => resolveAzureReposInputs(inputs, (n) => v[n], () => 'pipeline-token');

  it('needs no inputs in a PR validation build', () => {
    expect(resolve()).toEqual({ accessToken: 'pipeline-token', repository: 'Proj/app', serverUrl: 'https://dev.azure.com/org/', prNumber: '12' });
  });
  it('lets explicit inputs win and ignores unresolved macros', () => {
    expect(resolve({ accessToken: 'pat', repository: 'Other/lib', prNumber: '3' })).toMatchObject({ accessToken: 'pat', repository: 'Other/lib', prNumber: '3' });
    expect(resolve({ accessToken: '$(MISSING)', prNumber: '$(System.PullRequest.PullRequestNumber)' })).toMatchObject({ accessToken: 'pipeline-token', prNumber: '12' });
  });
  it('does not guess a repository when the pipeline builds from elsewhere', () => {
    expect(resolve({}, { ...vars, 'Build.Repository.Provider': 'GitHub', 'Build.Repository.Name': 'o/r' }).repository).toBeUndefined();
  });
  it('picks the auth scheme from the token type', () => {
    expect(buildAuthHeader('aaa.bbb.ccc')).toBe('Bearer aaa.bbb.ccc');
    expect(buildAuthHeader('pat')).toBe(`Basic ${Buffer.from(':pat').toString('base64')}`);
    expect(isUnresolvedMacro('$(X)')).toBe(true);
    expect(isUnresolvedMacro('42')).toBe(false);
  });
});
