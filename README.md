# AI PR Reviewer for Azure DevOps

[![CI](https://github.com/subzone/ad-ai-pr-reviewer/actions/workflows/ci.yml/badge.svg)](https://github.com/subzone/ad-ai-pr-reviewer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

AI pull request review that runs in your own Azure DevOps pipeline and uses the AI provider your company already has. It comments on the lines that need attention. A person still decides what to merge.

**[Install from Marketplace](https://marketplace.visualstudio.com/items?itemName=subzone.ad-ai-pr-reviewer)** | **[Build your pipeline file](https://subzone.github.io/ad-ai-pr-reviewer/#setup)** | **[Estimate the cost](https://subzone.github.io/ad-ai-pr-reviewer/#cost)**

![Your pull request goes from your Azure DevOps to the AI provider you choose, with no review vendor in between](images/diagrams/data-path.png)

- **No review vendor in the middle.** The task runs on your build agent and calls your AI provider directly.
- **Use the cloud you have.** Anthropic, AWS Bedrock, Google Vertex AI, Azure AI Foundry, Azure OpenAI, or your own LiteLLM proxy.
- **No seats to buy.** The extension is free and MIT-licensed. You pay your AI provider for usage.
- **Works where your code is.** Azure Repos, GitHub, GitLab and Bitbucket.

## Quick start with Azure Repos

1. [Install the extension](https://marketplace.visualstudio.com/items?itemName=subzone.ad-ai-pr-reviewer).
2. In **Pipelines > Library**, create a variable group `ai-reviewer-secrets` with a secret `ANTHROPIC_API_KEY`.
3. Commit this file and create a pipeline from it:

   ```yaml
   trigger: none

   variables:
   - group: ai-reviewer-secrets

   pool:
     vmImage: ubuntu-latest

   steps:
   - task: AiPrReviewer@1
     inputs:
       action: reviewPR
       provider: azure-repos
       enableAiReview: true
       aiReviewMode: per-file
       aiApiKey: $(ANTHROPIC_API_KEY)
       aiModel: claude-sonnet-4-6
   ```

4. In the repository's **Security** settings, set **Contribute to pull requests** to *Allow* for the project's Build Service.
5. In the target branch's **Policies**, add the pipeline under **Build validation**.
6. Open a pull request.

Details and troubleshooting: [Azure Repos setup](docs/SETUP_AZURE_REPOS.md). For another git host, use the [pipeline builder](https://subzone.github.io/ad-ai-pr-reviewer/#setup) or its guide: [GitHub](docs/SETUP_GITHUB.md), [GitLab](docs/SETUP_GITLAB.md), [Bitbucket](docs/SETUP_BITBUCKET.md).

## How a review runs

![Five steps from opening a pull request to comments landing on it](images/diagrams/review-run.png)

## Choose how deep it looks

![Standard mode makes 1 AI call for five files, per-file mode makes 6, and per-file with two specialists makes 11](images/diagrams/review-depth.png)

| Mode | Settings | Use it for |
|---|---|---|
| Standard | `aiReviewMode: standard` | Small pull requests and the lowest cost. One summary comment |
| Per file | `aiReviewMode: per-file` | Most teams. Comments on the changed lines, plus a summary |
| With specialists | `aiReviewMode: per-file`<br>`aiEnableSkills: true`<br>`aiSkills: security,performance` | Payments, login, personal data |

### What it costs

| Depth | Haiku 4.5 | Sonnet 4.6 | Opus 4.6 |
|---|---:|---:|---:|
| Standard | $0.008 | $0.024 | $0.040 |
| Per file | $0.021 | $0.064 | $0.107 |
| Per file, 2 specialists | $0.039 | $0.118 | $0.196 |

Estimate for one review of 5 files and 300 changed lines, in US dollars. It assumes about 12 tokens per changed line, 400 output tokens per AI call and [Anthropic list prices](https://platform.claude.com/docs/en/about-claude/pricing) in December 2026. Every push to a pull request runs a new review. Try your own numbers in the [cost estimator](https://subzone.github.io/ad-ai-pr-reviewer/#cost), and read `ReviewEstimatedCost` after a run for the figure for that review.

## The three actions

| `action` | What it does |
|---|---|
| `reviewPR` | Reviews an open pull request |
| `createPR` | Opens a pull request from a branch, and reviews it if `enableAiReview` is on |
| `commentPR` | Posts your own text on a pull request, such as build results |

## What to know before you rely on it

- It can miss problems and it can be wrong. Keep a person as the approver.
- `ReviewVerdict` is calculated from the findings, but the AI can still miss a problem or grade it wrong. Don't use it as your only merge gate. See [how the verdict works](docs/USER_GUIDE.md#how-the-verdict-works).
- By default it reviews up to 10 files. It reads 500 diff lines in standard mode, or about 166 per file in per-file mode. Raise `aiMaxFiles` and `aiMaxDiffLines` for larger pull requests.
- With `aiEnableTools` on, the AI can read files in the checkout and sends what it reads to your AI provider. Leave it off for outside contributors. See [SECURITY.md](SECURITY.md).

## All inputs

### Source Repository

| Input | Required | Default | Description |
|---|:---:|---|---|
| `action` | ✅ | `reviewPR` | `createPR` \| `reviewPR` \| `commentPR` |
| `provider` | ✅ | `github` | `azure-repos` \| `github` \| `gitlab` \| `bitbucket` \| `bitbucket-server` |
| `accessToken` | ✅ except Azure Repos | | PAT with repo read/write and PR permissions. Use a secret variable. |
| `repository` | ✅ except Azure Repos | current repo on Azure Repos | `owner/repo`, or `project/repo` for Azure Repos |
| `serverUrl` | | | Required for GitLab self-hosted or Bitbucket Server (e.g. `https://gitlab.mycompany.com`) |

### Pull Request

| Input | Required | Default | Description |
|---|:---:|---|---|
| `sourceBranch` | | `$(Build.SourceBranch)` | Head branch (for `createPR`) |
| `targetBranch` | | `main` | Base branch (for `createPR`) |
| `prTitle` | | | PR title (for `createPR`) |
| `prDescription` | | | PR body text, markdown supported (for `createPR`) |
| `prNumber` | | | PR/MR number (for `reviewPR` and `commentPR`) |
| `commentBody` | | | Comment text, markdown supported (for `commentPR`) |
| `failOnExistingPR` | | `false` | Fail the task if a PR for the same branches already exists |

### AI Review

| Input | Required | Default | Description |
|---|:---:|---|---|
| `enableAiReview` | | `false` | Enable AI review (valid for `createPR` and `reviewPR`) |
| `aiProvider` | | `anthropic` | `anthropic` \| `azure` \| `azure-openai` \| `bedrock` \| `vertex` \| `litellm` \| `googleai` \| `githubmodels` |
| `aiApiKey` | | | API key — required for `anthropic`, `azure`, `litellm` |
| `aiBaseUrl` | | | Endpoint URL — required for `azure` and `litellm` |
| `awsRegion` | | | AWS region — required for `bedrock` (e.g. `us-east-1`) |
| `awsAccessKeyId` | | | AWS access key — optional for `bedrock` (omit to use IAM role) |
| `awsSecretAccessKey` | | | AWS secret key — optional for `bedrock` (omit to use IAM role) |
| `gcpProjectId` | | | GCP project ID — required for `vertex` |
| `gcpRegion` | | | GCP region — required for `vertex` (e.g. `us-east5`) |
| `aiModel` | | `claude-sonnet-4-6` | Model ID (deployment name for Azure/Bedrock — see [User Guide](docs/USER_GUIDE.md)) |
| `aiReviewContext` | | | Extra instructions for the reviewer (e.g. `"Focus on security issues"`) |
| `aiMaxDiffLines` | | `500` | Truncate diff at this many lines |
| `aiReviewMode` | | `standard` | `standard` (whole diff) or `per-file` (file-by-file with synthesis) |
| `aiMaxFiles` | | `10` | Max files reviewed in `per-file` mode |
| `aiEnableInlineComments` | | `true` | Comment on the changed lines (requires `per-file` mode) |
| `aiEnableReasoning` | | `false` | Show AI's reasoning process in logs |
| `aiEnableTools` | | `false` | Let the AI read and search files in the checkout (requires `per-file` mode) |
| `aiEnableSkills` | | `false` | Enable specialized review skills (requires `per-file` mode) — [Learn More](docs/USER_GUIDE_SKILLS.md) |
| `aiSkills` | | | Comma-separated skill IDs: `security,performance,database,api,accessibility` |
| `aiSkillAutoDetect` | | `true` | Auto-add relevant skills based on file patterns and content |

---

## Output variables

`PrUrl`, `PrNumber`, `ReviewVerdict` (`lgtm`, `needs-work`, `critical`), `ReviewComplete`, `ReviewTotalIssues`, `ReviewSummary`, `ReviewEstimatedCost` and token counts. Full list: [user guide](docs/USER_GUIDE.md#output-variables).

## Documentation

- [User guide](docs/USER_GUIDE.md): every action, provider and option
- [Specialist reviewers](docs/USER_GUIDE_SKILLS.md)
- [Choosing a model](docs/MODEL_COMPARISON.md)
- [How it works inside](docs/ARCHITECTURE_DIAGRAMS.md)
- [Pipelines and secrets](docs/SETUP_ADO.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md) and [FAQ](docs/FAQ.md)
- [Roadmap](docs/ROADMAP.md), including fixes as pull requests
- [One-page brief](marketing/ai-pr-reviewer-brief.pdf) for people who need to approve it

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
