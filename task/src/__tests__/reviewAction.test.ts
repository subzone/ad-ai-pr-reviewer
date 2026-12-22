// Runs the task entry point for reviewPR with the pipeline, GitHub and the AI replaced.
const mockInputs: Record<string, string> = {
  action: 'reviewPR', provider: 'github', accessToken: 't', repository: 'o/r', prNumber: '7',
  prTitle: 'merge: automated PR', enableAiReview: 'true', aiApiKey: 'k',
};
const mockGithub = { getDiff: jest.fn(), getTitle: jest.fn(), postComment: jest.fn() };
const mockReview = jest.fn();
const mockVars: Record<string, string> = {};
let mockFinish: (result: [number, string]) => void;

jest.mock('azure-pipelines-task-lib/task', () => ({
  TaskResult: { Succeeded: 0, Failed: 2 },
  getInput: (name: string) => mockInputs[name],
  getBoolInput: (name: string) => mockInputs[name] === 'true',
  getVariable: () => undefined,
  setVariable: (name: string, value: string) => { mockVars[name] = value; },
  setResult: (result: number, message: string) => mockFinish([result, message]),
}));
jest.mock('../providers/github', () => ({ GitHubProvider: jest.fn(() => mockGithub) }));
jest.mock('../ai/reviewer', () => ({ reviewPullRequest: mockReview, convertFindingsToComments: jest.fn() }));

const runTask = () => new Promise<[number, string]>((resolve) => {
  mockFinish = resolve;
  jest.isolateModules(() => { require('../index'); });
});

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation();
  for (const name of Object.keys(mockVars)) delete mockVars[name];
  mockGithub.getDiff.mockResolvedValue('diff');
  mockGithub.getTitle.mockResolvedValue('Add login');
  mockGithub.postComment.mockReset();
  mockReview.mockReset().mockResolvedValue({
    summary: 's', fullComment: 'c', categories: [], verdict: 'lgtm', totalIssues: 0, complete: true,
  });
});

it('gives the AI the title of the pull request', async () => {
  expect(await runTask()).toEqual([0, 'AI review posted on PR #7']);
  expect(mockReview.mock.calls[0][1].prTitle).toBe('Add login');
  expect(mockVars.ReviewVerdict).toBe('lgtm');
});

it('still reviews when the title cannot be read', async () => {
  mockGithub.getTitle.mockRejectedValue(new Error('boom'));
  expect((await runTask())[0]).toBe(0);
  expect(mockReview.mock.calls[0][1].prTitle).toBe('merge: automated PR');
});

it('does not claim a review, or a pass, when there is no diff', async () => {
  mockGithub.getDiff.mockResolvedValue('');
  expect(await runTask()).toEqual([0, 'PR #7 has no diff, so nothing was reviewed']);
  expect(mockReview).not.toHaveBeenCalled();
  expect(mockGithub.postComment).not.toHaveBeenCalled();
  expect(mockVars).toMatchObject({ ReviewVerdict: 'needs-work', ReviewComplete: 'false', ReviewTotalIssues: '0' });
});
