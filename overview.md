# AI PR Reviewer

**AI pull request review that runs in your own pipeline, with the AI provider you already use.**

It comments on the lines that need attention. A person still decides what to merge.

![Your pull request goes from your Azure DevOps to the AI provider you choose, with no review vendor in between](images/diagrams/data-path.png)

- **No review vendor in the middle.** The task runs on your build agent and calls your AI provider directly.
- **Use the cloud you have.** Anthropic, AWS Bedrock, Google Vertex AI, Azure AI Foundry, or your own LiteLLM proxy.
- **No seats to buy.** The extension is free and MIT-licensed. You pay your AI provider for usage.
- **Works where your code is.** Azure Repos, GitHub, GitLab and Bitbucket.

**[Build your pipeline file](https://subzone.github.io/ad-ai-pr-reviewer/#setup)** | **[Estimate the cost](https://subzone.github.io/ad-ai-pr-reviewer/#cost)** | **[One-page brief for your team](https://subzone.github.io/ad-ai-pr-reviewer/marketing/ai-pr-reviewer-brief.pdf)**

---

## Quick Start — 3 steps

### Step 1 &nbsp;·&nbsp; Store your secrets

In Azure DevOps → **Pipelines → Library → Variable groups**, create a group (e.g. `ai-reviewer-secrets`) with these secret variables:

| Variable | Where to get it |
|---|---|
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com) → API Keys |
| `GITHUB_PAT` / `GITLAB_PAT` / `BITBUCKET_PAT` | Not needed for Azure Repos. Your provider's token settings (see [setup guides](https://github.com/subzone/ad-ai-pr-reviewer/tree/main/docs)) |

---

### Step 2 &nbsp;·&nbsp; Pick your provider and copy the pipeline

Click the section for your git host:

<details open>
<summary><strong>🔷 Azure Repos</strong></summary>

No access token, repository name or PR number needed: the task uses the pipeline's own identity.

```yaml
trigger: none

variables:
- group: ai-reviewer-secrets   # contains ANTHROPIC_API_KEY

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: azure-repos
    enableAiReview: true
    aiReviewMode: per-file     # enables inline comments
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

Two one-time settings ([full guide](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/SETUP_AZURE_REPOS.md)):

1. **Run on every PR:** Project settings → Repositories → your repo → Policies → your target branch → Build validation → add this pipeline. Azure Repos ignores `pr:` triggers in YAML.
2. **Allow comments:** Project settings → Repositories → your repo → Security → *&lt;project&gt; Build Service* → set **Contribute to pull requests** to *Allow*.

</details>

<details>
<summary><strong>🐙 GitHub</strong></summary>

```yaml
trigger: none

pr:
  branches:
    include: [main]

variables:
- group: ai-reviewer-secrets   # contains GITHUB_PAT + ANTHROPIC_API_KEY

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: github
    accessToken: $(GITHUB_PAT)
    repository: myorg/myrepo          # ← change this
    prNumber: $(System.PullRequest.PullRequestNumber)
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

</details>

<details>
<summary><strong>🦊 GitLab (cloud)</strong></summary>

Azure Pipelines cannot start a YAML pipeline from a GitLab pull request. Keep this YAML in a repository Azure Pipelines supports, then run it with the PR number, by hand or through the [Runs API](https://learn.microsoft.com/rest/api/azure/devops/pipelines/runs/run-pipeline).

```yaml
trigger: none

parameters:
- name: prNumber
  type: number

variables:
- group: ai-reviewer-secrets   # contains GITLAB_PAT + ANTHROPIC_API_KEY

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: gitlab
    accessToken: $(GITLAB_PAT)
    repository: mygroup/myproject     # ← change this
    prNumber: ${{ parameters.prNumber }}
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

</details>

<details>
<summary><strong>🦊 GitLab (self-hosted)</strong></summary>

Azure Pipelines cannot start a YAML pipeline from a GitLab pull request. Keep this YAML in a repository Azure Pipelines supports, then run it with the PR number, by hand or through the [Runs API](https://learn.microsoft.com/rest/api/azure/devops/pipelines/runs/run-pipeline).

```yaml
trigger: none

parameters:
- name: prNumber
  type: number

variables:
- group: ai-reviewer-secrets   # contains GITLAB_PAT + ANTHROPIC_API_KEY

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: gitlab
    accessToken: $(GITLAB_PAT)
    repository: mygroup/myproject             # ← change this
    serverUrl: https://gitlab.mycompany.com   # ← change this
    prNumber: ${{ parameters.prNumber }}
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

</details>

<details>
<summary><strong>🪣 Bitbucket Cloud</strong></summary>

```yaml
trigger: none

pr:
  branches:
    include: [main]

variables:
- group: ai-reviewer-secrets   # contains BITBUCKET_USERNAME + BITBUCKET_APP_PASSWORD + ANTHROPIC_API_KEY

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: bitbucket
    accessToken: $(BITBUCKET_USERNAME):$(BITBUCKET_APP_PASSWORD)   # format: username:app_password
    repository: myworkspace/myrepo           # ← change this
    prNumber: $(System.PullRequest.PullRequestNumber)
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

> **Bitbucket App Password:** Personal settings → App passwords → Create → enable *Repositories: Read* and *Pull requests: Read & Write*

</details>

<details>
<summary><strong>🏢 Bitbucket Server / Data Center</strong></summary>

Azure Pipelines cannot start a YAML pipeline from a Bitbucket Server pull request. Keep this YAML in a repository Azure Pipelines supports, then run it with the PR number, by hand or through the [Runs API](https://learn.microsoft.com/rest/api/azure/devops/pipelines/runs/run-pipeline).

```yaml
trigger: none

parameters:
- name: prNumber
  type: number

variables:
- group: ai-reviewer-secrets   # contains BITBUCKET_PAT + ANTHROPIC_API_KEY

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: bitbucket-server
    accessToken: $(BITBUCKET_PAT)
    repository: MYPROJECT/myrepo              # ← PROJECT_KEY/repo-slug
    serverUrl: https://bitbucket.mycompany.com  # ← change this
    prNumber: ${{ parameters.prNumber }}
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

</details>

---

### Step 3 &nbsp;·&nbsp; Create the ADO pipeline

1. In Azure DevOps → **Pipelines → New pipeline**
2. Connect to your repository
3. Choose **Existing YAML file** and point to your file
4. Azure Repos: add the build validation policy above
5. Open a pull request → the pipeline runs and posts the AI review

---

## How a review runs

![Five steps from opening a pull request to comments landing on it](images/diagrams/review-run.png)

## Choose how deep it looks

![Standard mode makes 1 AI call for five files, per-file mode makes 6, and per-file with two specialists makes 11](images/diagrams/review-depth.png)

| Mode | Settings | Use it for |
|---|---|---|
| Standard | `aiReviewMode: standard` | Small pull requests, lowest cost. One summary comment |
| Per file | `aiReviewMode: per-file` | Most teams. Comments on the changed lines, plus a summary |
| With specialists | `aiReviewMode: per-file`, `aiEnableSkills: true`, `aiSkills: security,performance` | Payments, login, personal data |

---

## What it does

The task has three actions you can mix and match:

| Action | Input | What happens |
|---|---|---|
| `reviewPR` | PR number | Fetches the diff, sends to Claude, posts structured review comment |
| `createPR` | Source + target branch | Opens a PR on your git host; optionally runs AI review immediately |
| `commentPR` | PR number + text | Posts a custom comment (build results, status, notes) |

---

## AI providers

Choose where to run the model. All providers host Claude models; the only difference is authentication and model naming.

| Provider | `aiProvider` value | Auth needed |
|---|---|---|
| **Anthropic (direct)** | `anthropic` | API key from [console.anthropic.com](https://console.anthropic.com) |
| **Azure AI Foundry** | `azure` | Azure deployment API key + endpoint URL |
| **LiteLLM** | `litellm` | Your proxy URL (API key optional) |
| **AWS Bedrock** | `bedrock` | IAM role or AWS access key + secret + region |
| **Google Vertex AI** | `vertex` | GCP project ID + region + Application Default Credentials |

<details>
<summary><strong>Anthropic (direct API) — default</strong></summary>

```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    # ... git provider inputs ...
    enableAiReview: true
    aiProvider: anthropic
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

</details>

<details>
<summary><strong>Azure AI Foundry</strong></summary>

Requires a Claude deployment in Azure AI Foundry. Find the endpoint URL in **Azure AI Foundry → Project → Deployments → your model → API endpoint**.

```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    # ... git provider inputs ...
    enableAiReview: true
    aiProvider: azure
    aiApiKey: $(AZURE_AI_API_KEY)
    aiBaseUrl: $(AZURE_AI_ENDPOINT)      # e.g. https://<resource>.services.ai.azure.com/models
    aiModel: claude-sonnet-4-6           # your deployment name
```

</details>

<details>
<summary><strong>AWS Bedrock</strong></summary>

Enable the Claude model in **AWS Console → Bedrock → Model access** for your target region. Uses IAM role credentials automatically; supply keys only if not running on an EC2/ECS role.

```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    # ... git provider inputs ...
    enableAiReview: true
    aiProvider: bedrock
    awsRegion: us-east-1
    awsAccessKeyId: $(AWS_ACCESS_KEY_ID)         # optional — leave blank to use IAM role
    awsSecretAccessKey: $(AWS_SECRET_ACCESS_KEY) # optional — leave blank to use IAM role
    aiModel: global.anthropic.claude-sonnet-4-6
```

> Use an inference profile ID. The prefix decides where requests can run: `global.`, or a region group such as `eu.` or `us.`.

</details>

<details>
<summary><strong>Google Vertex AI</strong></summary>

Enable the Claude model in **Google Cloud Console → Vertex AI → Model Garden**. Authentication uses [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials) — set `GOOGLE_APPLICATION_CREDENTIALS` to your service account key file path in the pipeline.

```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    # ... git provider inputs ...
    enableAiReview: true
    aiProvider: vertex
    gcpProjectId: my-gcp-project
    gcpRegion: us-east5
    aiModel: claude-sonnet-4-6
```

</details>

<details>
<summary><strong>LiteLLM (self-hosted proxy)</strong></summary>

Point the task at your LiteLLM proxy. The proxy handles the actual model routing. API key is optional depending on your proxy configuration.

```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    # ... git provider inputs ...
    enableAiReview: true
    aiProvider: litellm
    aiBaseUrl: http://litellm.internal:4000   # your proxy URL
    aiApiKey: $(LITELLM_API_KEY)              # optional
    aiModel: claude-sonnet-4-6
```

</details>

---

## Choose a model and see the cost

Start with `claude-sonnet-4-6`. Use `claude-haiku-4-5-20251001` for the lowest cost and `claude-opus-4-6` for code where a missed problem is expensive.

| Depth | Haiku 4.5 | Sonnet 4.6 | Opus 4.6 |
|---|---:|---:|---:|
| Standard | $0.008 | $0.024 | $0.040 |
| Per file | $0.021 | $0.064 | $0.107 |
| Per file, 2 specialists | $0.039 | $0.118 | $0.196 |

Estimate for one review of 5 files and 300 changed lines, in US dollars. It assumes about 12 tokens per changed line, 400 output tokens per AI call and [Anthropic list prices](https://platform.claude.com/docs/en/about-claude/pricing) in December 2026. Every push to a pull request runs a new review. Try your own numbers in the [cost estimator](https://subzone.github.io/ad-ai-pr-reviewer/#cost), and read `ReviewEstimatedCost` after a run for the figure for that review.

---

## Customize the review focus

Use `aiReviewContext` to tell Claude what to prioritize:

```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: github
    accessToken: $(GITHUB_PAT)
    repository: myorg/myrepo
    prNumber: $(System.PullRequest.PullRequestNumber)
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
    aiReviewContext: |
      Focus on security vulnerabilities and breaking API changes.
      Flag any hardcoded credentials or exposed secrets.
    aiMaxDiffLines: 500   # truncate large diffs (default 500)
```

---

## Output variables

After `reviewPR` or `createPR`, downstream steps can read:

| Variable | Value |
|---|---|
| `PrUrl` | Full URL to the PR |
| `PrNumber` | Numeric PR ID |
| `ReviewVerdict` | `lgtm` · `needs-work` · `critical`, calculated from the findings |
| `ReviewComplete` | `false` if part of the pull request was not reviewed |
| `ReviewTotalIssues` | Number of issues found |
| `ReviewSummary` | One-line summary from Claude |

```yaml
- script: |
    echo "PR: $(PrUrl)"
    echo "Verdict: $(ReviewVerdict) — $(ReviewTotalIssues) issues"
```

---

## Supported providers

| Provider | Create PR | AI Review | Comment | Self-hosted |
|---|---|---|---|---|
| Azure Repos | ✅ | ✅ | ✅ | Azure DevOps Server (untested) |
| GitHub | ✅ | ✅ | ✅ | GitHub Enterprise ✅ |
| GitLab | ✅ | ✅ | ✅ | ✅ via `serverUrl` |
| Bitbucket Cloud | ✅ | ✅ | ✅ | — |
| Bitbucket Server / DC | ✅ | ✅ | ✅ | ✅ via `serverUrl` |

---

## Where your code goes

| What | Sent to |
|---|---|
| PR title, description and diff | The AI provider you configure |
| Files the AI opens or searches, only if `aiEnableTools` is on | The same AI provider |
| Review comments | Your git host |

The extension has no backend and collects no telemetry. Retention and training terms are those of your AI provider. Diffs can contain secrets, so run secret scanning as well.

AI review can miss problems and be misled by the content of a pull request. Keep a human reviewer, and do not use the verdict as your only merge gate.

---

## Documentation

- [Azure Repos setup](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/SETUP_AZURE_REPOS.md)
- [GitHub setup](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/SETUP_GITHUB.md)
- [GitLab setup](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/SETUP_GITLAB.md)
- [Bitbucket setup](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/SETUP_BITBUCKET.md)
- [Pipelines and variable groups](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/SETUP_ADO.md)
- [Roadmap](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/ROADMAP.md), including fixes as pull requests
- [User guide](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/USER_GUIDE.md)
- [Troubleshooting](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/TROUBLESHOOTING.md)
- [FAQ](https://github.com/subzone/ad-ai-pr-reviewer/blob/main/docs/FAQ.md)
- [Source code](https://github.com/subzone/ad-ai-pr-reviewer)

---

**License:** MIT &nbsp;·&nbsp; **Publisher:** [subzone](https://github.com/subzone) &nbsp;·&nbsp; Powered by [Anthropic Claude](https://anthropic.com)
