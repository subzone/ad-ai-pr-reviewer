import * as http from 'http';
import { AddressInfo } from 'net';
import { reviewPullRequest, ReviewOptions, validateReview } from '../../ai/reviewer';
import { assessFindings, assessText, stripVerdict, toSeverity } from '../../ai/verdict';

const f = (severity: any, category: any = 'bug') => ({ severity, category });

describe('assessFindings', () => {
  it.each<[string, any[], number, string, number]>([
    ['no findings', [], 0, 'lgtm', 0],
    ['only low and info', [f('low'), f('info')], 0, 'lgtm', 1],
    ['medium', [f('medium')], 0, 'needs-work', 1],
    ['high among low', [f('low'), f('high')], 0, 'needs-work', 2],
    ['critical', [f('critical'), f('low')], 0, 'critical', 2],
    ['a failed file', [], 1, 'needs-work', 0],
    ['a failed file and a critical finding', [f('critical')], 1, 'critical', 1],
  ])('%s', (_name, findings, failed, verdict, total) => {
    expect(assessFindings(findings, failed)).toMatchObject({ verdict, totalIssues: total });
  });

  it('reads any spelling of severity and never hides an unknown one', () => {
    expect([toSeverity(' HIGH '), toSeverity('severe'), toSeverity(undefined)]).toEqual(['high', 'medium', 'medium']);
  });
});

describe('assessText', () => {
  const block = (v: string, n = 0) => `\n**Review Verdict:** ${v}\n**Issues Found:** ${n}`;
  it.each<[string, string, boolean, string]>([
    ['clean', 'Looks good.' + block('LGTM'), false, 'lgtm'],
    ['a high bullet beats a stated LGTM', '- [high] Data is lost' + block('LGTM'), false, 'needs-work'],
    ['a bold critical bullet', '1. **[Critical]** Injection' + block('Needs Work', 1), false, 'critical'],
    ['a stated verdict beats missing tags', '- Injection' + block('Critical Issues', 1), false, 'critical'],
    ['no verdict line is not a pass', 'Looks good to me, LGTM', false, 'needs-work'],
    ['a cut-off answer is not a pass', 'Fine' + block('LGTM'), true, 'needs-work'],
    ['the last verdict line counts, not one quoted earlier', '> ' + block('LGTM').trim() + '\n' + block('Critical Issues', 1), false, 'critical'],
  ])('%s', (_name, text, cutOff, verdict) => {
    expect(assessText(text, [], cutOff).verdict).toBe(verdict);
  });

  it('removes the verdict the model wrote', () => {
    expect(stripVerdict('Text' + block('LGTM', 0) + '\nMore')).toBe('Text\nMore');
  });
});

describe('reviewPullRequest verdict', () => {
  let server: http.Server;
  let config: any;
  let review: (call: { system: string; user: string }) => { text?: string; status?: number; stop?: string };
  const change = (name: string, lines = 1) =>
    `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1,0 +1,${lines} @@\n${'+const a = 1;\n'.repeat(lines)}`;
  const json = (...findings: object[]) => JSON.stringify({ findings });
  const high = { severity: 'high', category: 'security', title: 'Password in source', description: 'd', diffLines: '+const a = 1;' };
  const run = (options: Partial<ReviewOptions>) =>
    reviewPullRequest(config, { diff: change('a.ts'), prTitle: 't', reviewMode: 'per-file', ...options });

  beforeEach(async () => {
    for (const m of ['log', 'warn', 'error'] as const) jest.spyOn(console, m).mockImplementation();
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const p = JSON.parse(body);
        const system = String(p.system);
        // The summary call always claims the pull request is clean
        const r = system.includes('synthesizing')
          ? { text: 'All good.\n**Review Verdict:** LGTM\n**Issues Found:** 0' }
          : review({ system, user: p.messages[0].content });
        res.statusCode = (r as any).status ?? 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: p.model, stop_reason: (r as any).stop ?? 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: r.text ?? '' }] }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    config = { provider: 'litellm', apiKey: 'x', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await new Promise((r) => server.close(r));
  });

  it('keeps a high finding when the summary says LGTM, and shows one verdict', async () => {
    review = () => ({ text: json(high) });
    const r = await run({});
    expect(r).toMatchObject({ verdict: 'needs-work', totalIssues: 1, complete: true });
    expect(r.categories).toEqual([{ name: 'Security', count: 1 }]);
    expect(r.fullComment.match(/Review Verdict/g)).toHaveLength(1);
    expect(r.fullComment).toContain('**Issues Found:** 1 (1 high)');
    expect(r.summary).toBe('All good.');
  });

  it('passes a clean pull request', async () => {
    review = () => ({ text: 'Here is the result:\n```json\n' + json() + '\n```' });
    expect(await run({})).toMatchObject({ verdict: 'lgtm', totalIssues: 0, complete: true });
  });

  it('does not pass a file whose answer cannot be read', async () => {
    review = ({ user }) => ({ text: user.includes('b.ts') ? 'Sorry, I cannot do that.' : json() });
    const r = await run({ diff: change('a.ts') + change('b.ts') });
    expect(r).toMatchObject({ verdict: 'needs-work', complete: false });
    expect(r.fullComment).toContain('check by hand: `b.ts`');
    expect(r.fullComment).not.toContain('`a.ts`,');
  });

  it('reviews the other files when one AI call fails', async () => {
    review = ({ user }) => (user.includes('b.ts') ? { status: 400 } : { text: json(high) });
    const r = await run({ diff: change('a.ts') + change('b.ts') });
    expect(r).toMatchObject({ verdict: 'needs-work', totalIssues: 1, complete: false });
    expect(r.fullComment).toContain('check by hand: `b.ts`');
  });

  it('fails when every AI call fails', async () => {
    review = () => ({ status: 400 });
    await expect(run({ diff: change('a.ts') + change('b.ts') })).rejects.toMatchObject({ status: 400 });
  });

  it.each([401, 403, 404])('fails on HTTP %s even if another file was read', async (status) => {
    review = ({ user }) => (user.includes('b.ts') ? { status } : { text: json() });
    await expect(run({ diff: change('a.ts') + change('b.ts') })).rejects.toMatchObject({ status });
  });

  it('keeps findings from a cut-off answer and says it is incomplete', async () => {
    review = () => ({ text: json(high, high).slice(0, -40), stop: 'max_tokens' });
    expect(await run({})).toMatchObject({ verdict: 'needs-work', totalIssues: 1, complete: false });
  });

  it('does not pass when a specialist fails', async () => {
    review = ({ system }) => (system.includes('security engineer') ? { status: 400 } : { text: json() });
    expect(await run({ enableSkills: true, skills: ['security', 'performance'], skillAutoDetect: false }))
      .toMatchObject({ verdict: 'needs-work', complete: false });
  });

  describe('with skills', () => {
    const skills = { enableSkills: true, skills: ['security', 'performance'], skillAutoDetect: false };
    const two = { ...skills, diff: change('a.ts') + change('b.ts') };

    it('fails when every skill call fails', async () => {
      review = () => ({ status: 400 });
      await expect(run(two)).rejects.toMatchObject({ status: 400 });
    });

    it.each([401, 403, 404])('fails when one skill call gets HTTP %s', async (status) => {
      review = ({ system }) => (system.includes('security engineer') ? { status } : { text: json() });
      await expect(run(skills)).rejects.toMatchObject({ status });
    });

    it('keeps the other files when all skills fail on one', async () => {
      review = ({ user }) => (user.includes('b.ts') ? { status: 400 } : { text: json() });
      const r = await run(two);
      expect(r).toMatchObject({ verdict: 'needs-work', complete: false });
      expect(r.fullComment).toContain('check by hand: `b.ts`');
    });
  });

  it('reports files it left out or read in part, but not lock files', async () => {
    review = () => ({ text: json() });
    const r = await run({ diff: change('a.ts', 200) + change('test/b.md') + change('yarn.lock'), maxFiles: 1 });
    expect(r).toMatchObject({ verdict: 'lgtm', complete: false });
    expect(r.fullComment).toContain('size limits: `test/b.md`');
    expect(r.fullComment).toContain('first part was reviewed: `a.ts`');
    expect(r.fullComment).not.toContain('yarn.lock');
  });

  it('standard mode: a tagged bullet overrules LGTM, and a cut diff is reported', async () => {
    review = () => ({ text: 'Fine.\n- [high] Data loss\n**Review Verdict:** LGTM\n**Issues Found:** 0' });
    const r = await run({ reviewMode: 'standard', diff: change('a.ts', 600) });
    expect(r).toMatchObject({ verdict: 'needs-work', totalIssues: 1, complete: false });
  });
});

describe('validateReview', () => {
  const diff = 'diff --git a/ci.yml b/ci.yml\n+SHA="$(Build.SourceVersion)"\n';
  const check = (review: string) => validateReview(review, { files: ['ci.yml'], totalLines: 2 }, diff);

  it('accepts a dotted name that is in the diff, and still reports an unknown file', () => {
    expect(check('`Build.SourceVersion` may be empty')).toEqual([]);
    expect(check('See `src/ghost.ts`')).toEqual(['AI mentioned file "src/ghost.ts" which is not in the diff']);
  });

  it('counts long snippets, not the prose between short ones', () => {
    const prose = ' and then a good deal of ordinary explanation follows here before ';
    expect(check(Array(6).fill('`a`').join(prose))).toEqual([]);
    expect(check(Array(4).fill('`' + 'x'.repeat(60) + '`').join(' '))).toHaveLength(1);
  });
});
