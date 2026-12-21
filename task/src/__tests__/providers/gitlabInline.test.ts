import * as http from 'http';
import { AddressInfo } from 'net';
import { GitLabProvider } from '../../providers/gitlab';
import { extractLineNumber, splitDiffByFile } from '../../ai/reviewer';

describe('GitLabProvider over HTTP', () => {
  let server: http.Server;
  let posts: any[];
  let provider: GitLabProvider;
  const file = (n: number) => ({ old_path: `f${n}.ts`, new_path: `f${n}.ts`, diff: '@@ -1 +1 @@\n-a\n+b' });

  beforeEach(async () => {
    posts = [];
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const url = new URL(req.url!, 'http://x');
        let json: unknown = { diff_refs: { base_sha: 'B', start_sha: 'S', head_sha: 'H' } };
        if (url.pathname.endsWith('/diffs')) {
          json = url.searchParams.get('page') === '1' ? Array.from({ length: 100 }, (_, i) => file(i)) : [file(100)];
        }
        if (req.method === 'POST') posts.push(JSON.parse(body));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(json));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    provider = new GitLabProvider({ accessToken: 't', serverUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
  });
  afterEach(() => new Promise((r) => server.close(r)));

  it('returns every page as a diff that per-file mode can split', async () => {
    const diff = await provider.getDiff({ repository: 'g/p', prNumber: 1 });
    const files = splitDiffByFile(diff);
    expect(files).toHaveLength(101);
    expect(files[100].file).toBe('f100.ts');
    expect(extractLineNumber(diff, 'f100.ts', '+b')).toBe(1);
  });

  it('anchors inline comments with the merge request SHAs', async () => {
    await provider.postReviewComments({ repository: 'g/p', prNumber: 1, comments: [{ path: 'f1.ts', line: 1, body: 'x' }] });
    expect(posts[0].position).toMatchObject({ base_sha: 'B', start_sha: 'S', head_sha: 'H', old_path: 'f1.ts', new_path: 'f1.ts', new_line: 1 });
  });
});
