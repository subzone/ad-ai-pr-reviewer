import { AzureReposProvider } from '../../providers/azureRepos';
import { Provider } from '../../providers/base';
import { BitbucketProvider } from '../../providers/bitbucket';
import { GitLabProvider } from '../../providers/gitlab';

// GitHub is not here because its client is ESM-only and Jest cannot load it.
const config = { accessToken: 't', serverUrl: 'https://git.example.com/org' };

it.each<[string, Provider, string]>([
  ['gitlab', new GitLabProvider(config), '/projects/team%2Frepo/merge_requests/7'],
  ['bitbucket', new BitbucketProvider(config), '/repositories/team/repo/pullrequests/7'],
  ['bitbucket-server', new BitbucketProvider(config, true), '/projects/team/repos/repo/pull-requests/7'],
  ['azure-repos', new AzureReposProvider(config), '/team/_apis/git/repositories/repo/pullRequests/7'],
])('%s reads the pull request title', async (_name, provider, url) => {
  const get = jest.spyOn((provider as any).client, 'get').mockResolvedValue({ status: 200, data: { title: 'Real title' } });
  expect(await provider.getTitle({ repository: 'team/repo', prNumber: 7 })).toBe('Real title');
  expect(get.mock.calls[0][0]).toBe(url);
});
