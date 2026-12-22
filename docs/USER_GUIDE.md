# User Guide

New here? Start with [Azure Repos setup](./SETUP_AZURE_REPOS.md) or the [pipeline builder](https://subzone.github.io/ad-ai-pr-reviewer/#setup), which writes the file for you.

![Five steps from opening a pull request to comments landing on it](../images/diagrams/review-run.png)

## Actions

The task has three `action` values:

| Action | Purpose |
|---|---|
| `reviewPR` | Fetch diff of an existing PR, send to Claude, post review comment |
| `createPR` | Open a PR on your git host; optionally trigger AI review immediately |
| `commentPR` | Post a custom comment on an existing PR |

---

## reviewPR — Review an open PR

**Azure Repos** needs no token, repository name or pull request number. Start it with a [Build validation policy](./SETUP_AZURE_REPOS.md):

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

**GitHub** starts from the `pr:` trigger:

```yaml
trigger: none

pr:
  branches:
    include: [main]

variables:
- group: ai-reviewer-secrets

pool:
  vmImage: ubuntu-latest

steps:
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
```

**GitLab and Bitbucket Server** cannot start a YAML pipeline in Azure Pipelines from a pull request. Pass the number yourself, by hand or through the [Runs API](https://learn.microsoft.com/rest/api/azure/devops/pipelines/runs/run-pipeline). This also works for any other host:

```yaml
trigger: none

parameters:
- name: prNumber
  displayName: PR Number
  type: number

variables:
- group: ai-reviewer-secrets

steps:
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: github
    accessToken: $(GITHUB_PAT)
    repository: myorg/myrepo
    prNumber: ${{ parameters.prNumber }}
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
```

Trigger via: **Pipelines → Run pipeline → enter PR number**

**Advanced: with reasoning, inline comments, and cost tracking:**

```yaml
trigger: none

pr:
  branches:
    include: [main]

variables:
- group: ai-reviewer-secrets

pool:
  vmImage: ubuntu-latest

steps:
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
    aiEnableReasoning: true           # Show AI's thought process in logs
    aiReviewMode: per-file            # Needed for comments on changed lines
    aiReviewContext: |
      Focus on security and performance.
      This repo handles sensitive user data.

- script: |
    echo "=== AI Review Results ==="
    echo "Verdict: $(ReviewVerdict)"
    echo "Issues found: $(ReviewTotalIssues)"
    echo ""
    echo "=== Token Usage & Cost ==="
    echo "Model: $(ReviewModel)"
    echo "Input tokens: $(ReviewInputTokens)"
    echo "Output tokens: $(ReviewOutputTokens)"
    echo "Total tokens: $(ReviewTotalTokens)"
    echo "Estimated cost: \$$(ReviewEstimatedCost)"
    echo ""
    
    # Optional: Warn if cost exceeds threshold
    if [ $(echo "$(ReviewEstimatedCost) > 0.05" | bc) -eq 1 ]; then
      echo "##[warning]Review cost exceeded \$0.05"
    fi
  displayName: 'Review Summary & Cost Report'
```

---

## createPR — Open a PR from a branch push

Runs when a feature branch is pushed. Creates the PR, then optionally reviews it.

```yaml
trigger:
  branches:
    include: [feature/*, fix/*]

pr: none

variables:
- group: ai-reviewer-secrets

pool:
  vmImage: ubuntu-latest

steps:
- task: AiPrReviewer@1
  inputs:
    action: createPR
    provider: github
    accessToken: $(GITHUB_PAT)
    repository: myorg/myrepo
    sourceBranch: $(Build.SourceBranch)
    targetBranch: main
    prTitle: "$(Build.SourceBranchName)"
    enableAiReview: true
    aiApiKey: $(ANTHROPIC_API_KEY)
    aiModel: claude-sonnet-4-6
    failOnExistingPR: false   # reuse PR if branch was already pushed
```

`PrUrl` and `PrNumber` are set as output variables after this step.

---

## commentPR — Post a custom comment

Post build results, test output, or any text on an open PR.

```yaml
- task: AiPrReviewer@1
  condition: always()
  inputs:
    action: commentPR
    provider: github
    accessToken: $(GITHUB_PAT)
    repository: myorg/myrepo
    prNumber: $(System.PullRequest.PullRequestNumber)
    commentBody: |
      ## Build Result: $(Agent.JobStatus)

      | | |
      |---|---|
      | **Build** | $(Build.BuildNumber) |
      | **Status** | $(Agent.JobStatus) |
```

Comments are tagged automatically: `💬 AI PR Comment | Posted by AI PR Reviewer via Azure DevOps`

---

## All inputs

| Input | Actions | Default | Description |
|---|---|---|---|
| `action` | all | — | `reviewPR` · `createPR` · `commentPR` |
| `provider` | all | — | `azure-repos` · `github` · `gitlab` · `bitbucket` · `bitbucket-server` |
| `accessToken` | all | pipeline token on Azure Repos | PAT / App Password for your git host |
| `repository` | all | current repo on Azure Repos | `owner/repo` (GitHub/GitLab), `PROJECT/repo` (Bitbucket) or `project/repo` (Azure Repos) |
| `serverUrl` | all | — | Self-hosted URL, e.g. `https://gitlab.mycompany.com` |
| `prNumber` | review, comment | current PR on Azure Repos | PR/MR number |
| `sourceBranch` | createPR | `$(Build.SourceBranch)` | Feature branch to open PR from |
| `targetBranch` | createPR | `main` | Branch to merge into |
| `prTitle` | createPR | `[branch]: automated PR` | PR title |
| `prDescription` | createPR | — | PR body (markdown supported) |
| `failOnExistingPR` | createPR | `false` | Fail if PR already exists |
| `commentBody` | commentPR | — | Comment text (markdown supported) |
| `enableAiReview` | createPR, reviewPR | `false` | Post AI review comment |
| `aiProvider` | createPR, reviewPR | `anthropic` | `anthropic` · `azure` · `azure-openai` · `bedrock` · `vertex` · `googleai` · `githubmodels` · `litellm` |
| `aiApiKey` | createPR, reviewPR | — | API key for your AI provider |
| `aiBaseUrl` | createPR, reviewPR | — | Base URL for `azure`, `azure-openai`, or `litellm` |
| `aiModel` | createPR, reviewPR | `claude-sonnet-4-6` | Model name or deployment name |
| `aiReviewContext` | createPR, reviewPR | — | Extra instructions for the AI reviewer |
| `aiMaxDiffLines` | createPR, reviewPR | `500` | Diff lines the AI reads. In `per-file` mode each file gets a third of this |
| `aiReviewMode` | createPR, reviewPR | `standard` | `standard` (whole diff) or `per-file` (file-by-file) |
| `aiMaxFiles` | createPR, reviewPR | `10` | Max files reviewed in `per-file` mode |
| `aiEnableReasoning` | createPR, reviewPR | `false` | Enable extended thinking (Claude and compatible models only) |
| `aiEnableTools` | createPR, reviewPR | `false` | Enable tool use for the AI reviewer |
| `aiEnableSkills` | createPR, reviewPR | `false` | Enable specialized review skills (requires `per-file` mode) |
| `aiSkills` | createPR, reviewPR | `security,performance` | Comma-separated list of skills: `security`, `performance`, `database`, `api`, `accessibility` |
| `aiSkillAutoDetect` | createPR, reviewPR | `true` | Auto-detect relevant skills based on file patterns |
| `aiEnableInlineComments` | createPR, reviewPR | `true` | Comment on changed lines (requires `per-file` mode) |
| `awsAccessKeyId` | createPR, reviewPR | — | AWS access key ID (Bedrock; omit to use IAM role) |
| `awsSecretAccessKey` | createPR, reviewPR | — | AWS secret access key (Bedrock; omit to use IAM role) |
| `awsRegion` | createPR, reviewPR | `us-east-1` | AWS region for Bedrock (e.g. `us-east-1`) |
| `gcpProjectId` | createPR, reviewPR | — | GCP project ID (Vertex AI) |
| `gcpRegion` | createPR, reviewPR | `us-east5` | GCP region for Vertex AI |

---

## Output variables

Set after `reviewPR` or `createPR`:

| Variable | Description |
|---|---|
| `PrUrl` | Full URL to the PR |
| `PrNumber` | Numeric PR ID |
| `ReviewVerdict` | `lgtm` · `needs-work` · `critical`. See [how the verdict works](#how-the-verdict-works) |
| `ReviewComplete` | `false` if part of the pull request was not reviewed |
| `ReviewTotalIssues` | Findings from low to critical. Informational notes are not counted |
| `ReviewSummary` | One-line summary from Claude |
| `ReviewHasWarnings` | `true` if validation warnings detected, `false` otherwise |
| `ReviewWarningCount` | Number of validation warnings (anti-hallucination checks) |
| `ReviewInputTokens` | Total input tokens used |
| `ReviewOutputTokens` | Total output tokens used |
| `ReviewTotalTokens` | Total tokens used (input + output) |
| `ReviewEstimatedCost` | Estimated cost in US dollars at Anthropic list prices (e.g., `0.0643`) |
| `ReviewModel` | Model used for the review |
| `ReviewCacheReadTokens` | Cache read tokens (if prompt caching was used) |
| `ReviewCacheCreationTokens` | Cache creation tokens (if prompt caching was used) |

```yaml
- script: |
    echo "PR: $(PrUrl)"
    echo "Verdict: $(ReviewVerdict) — $(ReviewTotalIssues) issues"
    echo "Validation warnings: $(ReviewWarningCount)"
    echo "Tokens used: $(ReviewTotalTokens) (input: $(ReviewInputTokens), output: $(ReviewOutputTokens))"
    echo "Estimated cost: \$$(ReviewEstimatedCost)"
    
    # Optional: Fail the pipeline if too many validation warnings
    if [ "$(ReviewWarningCount)" -gt 3 ]; then
      echo "##[error]Too many validation warnings detected"
      exit 1
    fi
    
    # Optional: Track costs across PRs
    echo "Total review cost for this PR: \$$(ReviewEstimatedCost)"
```

---

### How the verdict works

| Findings | `ReviewVerdict` |
|---|---|
| Any critical | `critical` |
| Any high or medium | `needs-work` |
| Only low, informational, or none | `lgtm` |

A file whose review failed, or whose answer was cut off, never counts as clean: the verdict is at least `needs-work`, and the comment names the file. A pull request with no diff also gives `needs-work`, with `ReviewComplete` set to `false`, because nothing was reviewed.

Files over `aiMaxFiles`, files that are too large, and files read only in part are named in the comment and set `ReviewComplete` to `false`. They do not change the verdict, which covers only what was read. Lock files, binaries and generated files are left out on purpose and are not reported.

In standard mode the AI writes prose, so the verdict is the worse of the severity marked on each issue and the verdict the AI states. Per-file mode is more reliable.

To stop a merge on serious findings, add this step and make the build validation policy *Required*:

```yaml
- script: |
    echo "Verdict: $(ReviewVerdict), complete: $(ReviewComplete)"
    if [ "$(ReviewVerdict)" = "critical" ]; then exit 1; fi
  displayName: Stop on critical findings
```

Start with an *Optional* policy, and keep a person as the approver. The AI can miss a problem, grade it wrong, or be influenced by the content of a pull request.

---

## AI providers

Use `aiProvider` to choose where the model runs.

| `aiProvider` | Models | Auth inputs needed |
|---|---|---|
| `anthropic` (default) | Claude | `aiApiKey` |
| `azure` | Claude | `aiApiKey`, `aiBaseUrl` |
| `azure-openai` | GPT / O-series | `aiApiKey`, `aiBaseUrl` |
| `litellm` | Any (proxy-routed) | `aiBaseUrl`, `aiApiKey` (optional) |
| `bedrock` | Claude | `awsRegion` + optionally `awsAccessKeyId` / `awsSecretAccessKey` |
| `vertex` | Claude | `gcpProjectId`, `gcpRegion`, GCP ADC credentials |
| `googleai` | Gemini | `aiApiKey` |
| `githubmodels` | GPT, Llama, Mistral, and others | `aiApiKey` (GitHub PAT) |

### Anthropic (default)

```yaml
enableAiReview: true
aiProvider: anthropic
aiApiKey: $(ANTHROPIC_API_KEY)
aiModel: claude-sonnet-4-6
```

### Azure AI Foundry

For Claude models hosted on Azure. Find your endpoint in **Azure AI Foundry → Project → Deployments → your model → API endpoint**.

```yaml
enableAiReview: true
aiProvider: azure
aiApiKey: $(AZURE_AI_API_KEY)
aiBaseUrl: $(AZURE_AI_ENDPOINT)   # https://<resource>.services.ai.azure.com/models
aiModel: claude-sonnet-4-6       # your deployment name
```

### Azure OpenAI Service

For GPT and O-series models hosted on Azure. Find your endpoint and key in **Azure Portal → your OpenAI resource → Keys and Endpoint**.

```yaml
enableAiReview: true
aiProvider: azure-openai
aiApiKey: $(AZURE_OPENAI_API_KEY)
aiBaseUrl: $(AZURE_OPENAI_ENDPOINT)  # https://<resource>.openai.azure.com
aiModel: <deployment-name>           # must match your deployment name exactly
```

### AWS Bedrock

Enable the model in **AWS Console → Bedrock → Model access** first. On ADO-hosted agents without an IAM role, pass keys explicitly.

```yaml
enableAiReview: true
aiProvider: bedrock
awsRegion: us-east-1
awsAccessKeyId: $(AWS_ACCESS_KEY_ID)          # omit to use IAM role
awsSecretAccessKey: $(AWS_SECRET_ACCESS_KEY)  # omit to use IAM role
aiModel: global.anthropic.claude-sonnet-4-6
```

Use an inference profile ID. The prefix decides where requests can run: `global.`, or a region group such as `eu.` or `us.`.

### Google Vertex AI

Enable Claude in **Google Cloud Console → Vertex AI → Model Garden**. Authentication uses Application Default Credentials — set `GOOGLE_APPLICATION_CREDENTIALS` to a service account key file in your pipeline environment.

```yaml
enableAiReview: true
aiProvider: vertex
gcpProjectId: my-gcp-project
gcpRegion: us-east5
aiModel: claude-sonnet-4-6
```

### LiteLLM

Point at your local or remote LiteLLM proxy. The proxy handles model routing.

```yaml
enableAiReview: true
aiProvider: litellm
aiBaseUrl: http://litellm.internal:4000
aiApiKey: $(LITELLM_API_KEY)   # optional — depends on your proxy config
aiModel: claude-sonnet-4-6
```

### Google AI Studio

Get an API key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey). No endpoint URL needed — it's fixed.

```yaml
enableAiReview: true
aiProvider: googleai
aiApiKey: $(GOOGLE_AI_STUDIO_KEY)
aiModel: <gemini-model-id>   # see the current list in Google AI Studio
```

### GitHub Models

Create a GitHub Personal Access Token with the `models:read` permission. Browse available models at [github.com/marketplace/models](https://github.com/marketplace/models). No endpoint URL needed — it's fixed.

```yaml
enableAiReview: true
aiProvider: githubmodels
aiApiKey: $(GITHUB_PAT)
aiModel: <model-id>
```

---

## Model selection

Start with `claude-sonnet-4-6`. Use `claude-haiku-4-5-20251001` for the lowest cost and `claude-opus-4-6` for code where a missed problem is expensive. See [Choosing a model](./MODEL_COMPARISON.md) for costs and for model names on other providers.

---

## Intelligent File Selection

When using `aiReviewMode: per-file`, the system intelligently selects which files to review based on priority and relevance.

### How It Works

1. **Automatic Filtering** - Skips files that shouldn't be reviewed:
   - 📦 Lock files (package-lock.json, yarn.lock, Gemfile.lock, etc.)
   - 🔒 Binary files
   - 📄 Generated/minified files (.min.js, .bundle.js, .map files)
   - 📊 Very large files (>2000 lines changed)
   - 🏗️ Build artifacts (dist/**, build/**, out/**)

2. **Priority-Based Selection** - Reviews most important files first:
   - 🔴 **High Priority** (70-100): Security files, auth, crypto, passwords
   - 🟠 **Medium Priority** (60-69): Config, infrastructure, migrations
   - 🟢 **Normal Priority** (50-59): Core source code
   - 🔵 **Low Priority** (<50): Tests, documentation

3. **Smart Reporting** - Shows what was selected and why:
```
📋 File Selection Summary:
  Total files in PR: 28
  Selected for review: 10
  Skipped: 18
    - 5 file(s): generated/dependency file
    - 3 file(s): binary file
    - 10 file(s): exceeded max files limit

  Files to review (by priority):
    1. 🔴 src/auth/login.ts (priority: 85, +45/-12)
    2. 🔴 config/database.yml (priority: 75, +8/-3)
    3. 🟠 terraform/main.tf (priority: 65, +120/-5)
    4. 🟢 src/api/users.ts (priority: 60, +33/-8)
    ...
```

### Default Skip Patterns

- **Lock files:** `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `Gemfile.lock`, `Cargo.lock`, `go.sum`, `poetry.lock`
- **Minified and bundled:** `*.min.js`, `*.min.css`, `*.bundle.js`, `*.chunk.js`
- **Build output:** `dist/**`, `build/**`, `out/**`, `target/**`, `.next/**`
- **Generated docs, editor files, images and archives**

### Default Priority Patterns

These are reviewed first: files with `auth`, `password`, `crypto`, `security` or `permission` in the name, Terraform and CloudFormation, `Dockerfile` and `docker-compose.yml`, `*.config.js` and `*.config.ts`, and database migrations.

### Configuration

Control file selection behavior:

```yaml
- task: AiPrReviewer@1
  inputs:
    aiReviewMode: per-file
    aiMaxFiles: 10              # Maximum files to review (default: 10)
```

**Example output:**
```
Files to review (by priority):
  1. 🔴 src/auth/password.ts (priority: 90, +25/-8)
  2. 🔴 config/security.yml (priority: 80, +12/-3)
  3. 🟠 infrastructure/main.tf (priority: 65, +45/-12)
```

> **Note:** File selection happens automatically. You cannot currently customize skip/priority patterns, but this may be added in a future version based on user feedback.

---

## AI Tool Calling

When using `per-file` review mode, you can enable **AI tool calling** to allow agents to gather additional context beyond the visible diff.

### What Are Tools?

Tools are functions the AI can call to:
- 📖 **read_full_file** - Read complete file contents for broader context
- 📄 **read_file_section** - Read specific line ranges from files
- 🔍 **search_codebase** - Search for patterns across the repository
- 📁 **list_directory** - List contents of directories

### When to Enable

**Enable tools when:**
- ✅ Reviewing complex changes that reference many other files
- ✅ You want AI to verify if tests exist for changed code
- ✅ Changes interact with code in other files
- ✅ Security review needs to check external dependencies

**Don't enable tools when:**
- ❌ PRs are simple and self-contained
- ❌ Token costs are a primary concern
- ❌ You need fast turnaround

### Configuration

```yaml
- task: AiPrReviewer@1
  inputs:
    enableAiReview: true
    aiReviewMode: per-file       # Required for tools
    aiEnableTools: true          # Enable tool calling
```

**Example output with tools:**
```
🔧 Tool Call [src/api/users.ts]: read_full_file({"path":"src/models/User.ts"})
📤 Tool Result: File: src/models/User.ts

   1: export interface User {
   2:   id: string;
   3:   email: string;
   ...

🛠️  Tool Usage Summary [src/api/users.ts]:
  - read_full_file: 2 call(s)
  - search_codebase: 1 call(s)
```

### How It Works

1. **Agent analyzes diff** - Starts with visible changes
2. **Identifies gaps** - Determines if additional context needed
3. **Calls tools** - Requests specific files or searches
4. **Receives results** - Gets tool output (truncated if large)
5. **Continues analysis** - Uses tool results to enhance review
6. **Returns findings** - Final structured JSON output

**Limits:**
- Maximum 5 tool iterations per file (prevents runaway costs)
- Tool results truncated at 5KB per call
- Only allows access to repository files (security sandbox)

### Cost Impact

Each round of file access sends the conversation again with what the AI read, up to 5 rounds per file and about 5,000 characters per result. Compare `ReviewEstimatedCost` with and without it on a few of your own pull requests.

### Best Practices

```yaml
# Security-sensitive PRs - enable tools
enableAiReview: true
aiReviewMode: per-file
aiEnableTools: true
aiReviewContext: |
  This changes authentication logic.
  Verify all callers are updated.

# High-volume PRs - disable tools for speed
enableAiReview: true
aiReviewMode: per-file
aiEnableTools: false
```

**When tools help most:**
- API contract changes
- Database migrations
- Security-critical code
- Refactoring across multiple files

---

## AI review context

Use `aiReviewContext` to focus the review:

```yaml
aiReviewContext: "Focus on security vulnerabilities and breaking API changes."

# or multi-line:
aiReviewContext: |
  This is a database migration PR.
  Focus on: index performance, data integrity, rollback safety.
```

### AI Reasoning Output

Enable `aiEnableReasoning` to see the AI's thought process in your pipeline logs:

```yaml
enableAiReview: true
aiEnableReasoning: true
```

**With structured reasoning enabled, you'll see:**

1. **Extended Thinking** - AI's internal reasoning process:
```
🧠 AI Reasoning — File: src/auth/login.ts:
--- Thought 1 ---
Analyzing authentication flow changes...
```

2. **Structured Analysis Steps** - Multi-phase analysis:
```
📊 Structured Analysis — src/auth/login.ts:

[Initial Scan]
  Observation: Added password validation function with regex pattern
  Conclusion: New security-related code requires verification

[Security Analysis]
  Observation: Regex pattern /^.{8,}$/ only checks length, not complexity
  Conclusion: Weak password validation - missing character requirements

[Pattern Detection]
  Observation: No error handling for regex execution
  Conclusion: Could throw on malformed input
```

3. **Structured Findings** - JSON format with mandatory citations:
```json
{
  "severity": "high",
  "category": "security",
  "title": "Weak password validation",
  "description": "Password regex only checks length, not complexity",
  "file": "src/auth/login.ts",
  "diffLines": "+  const isValid = /^.{8,}$/.test(password);",
  "suggestion": "Use stronger regex: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d).{8,}$/"
}
```

**Key Benefits:**
- ✅ **Deterministic analysis**: Structured JSON output instead of free-form text
- ✅ **Mandatory citations**: Every finding must reference actual diff lines
- ✅ **Multi-step reasoning**: See how AI reaches conclusions
- ✅ **Validation**: Automatic verification that cited lines exist in diff
- ✅ **Reduced hallucinations**: Structure enforces grounding in visible code

**Trade-offs:**
- ⚠️ **Costs**: Increases token usage by ~20-30% (minimum 1024 thinking tokens per API call)

**When to use:**
- Debugging why AI flagged/missed something
- Understanding AI's analysis approach
- Production use - provides audit trail of AI decisions
- High-stakes reviews requiring transparency

---

## Specialized Review Skills

Specialists read each file with one concern in mind. They need per-file mode.

```yaml
aiReviewMode: per-file
aiEnableSkills: true
aiSkills: security,performance
aiSkillAutoDetect: true          # adds others when a file matches
```

| Skill | Looks for |
|---|---|
| `security` | Injection, XSS, auth bypass, credentials |
| `performance` | N+1 queries, slow algorithms, blocking calls |
| `database` | Unsafe migrations, missing indexes, data integrity |
| `api` | Breaking changes, REST design, validation |
| `accessibility` | WCAG, ARIA, keyboard use |

![Number of AI calls in each mode for five changed files](../images/diagrams/review-depth.png)

A finding is dropped when it does not quote a line from the diff, or when the AI's own confidence is below the skill's threshold. Full guide: [Specialist reviewers](./USER_GUIDE_SKILLS.md).

---

## Inline Code Comments & Suggestions

In `per-file` mode, findings are posted on the changed lines as well as in the summary. Standard mode posts only the summary.

```yaml
aiReviewMode: per-file
aiEnableInlineComments: true   # default. Set false for the summary only
```

### When you get a commit button

A one-click suggestion appears only when the AI returns exact replacement code for a single added line. Other advice is written in the comment, because committing prose would break the file.

| Git host | Comment on the line | One-click suggestion |
|---|---|---|
| Azure Repos | Yes | Yes |
| GitHub | Yes | Yes |
| GitLab | Yes | Yes |
| Bitbucket | Yes | No. The code is shown for you to copy |

If the quoted line cannot be found in the diff, the finding stays in the summary and the log says so.

---

## Anti-Hallucination Safeguards

The AI reviewer includes multiple validation layers to prevent hallucinations and ensure review quality:

### 1. Grounding Instructions
The AI is explicitly instructed to:
- **Only comment on code visible in the diff** (lines starting with + or -)
- **Never reference files, functions, or code not shown in the diff**
- **Not make assumptions** about code outside the visible changes
- **Use cautious language** ("Verify that..." instead of stating assumptions as facts)

### 2. Automated Validation Checks
After each review, the system automatically validates the AI's output:

- **File Citation Verification**: Detects if the AI mentioned files not present in the diff
- **Line Number Detection**: Flags excessive specific line references (potential hallucination)
- **Vague Comment Detection**: Identifies speculative language ("might", "could", "possibly") that may indicate uncertainty
- **Length Proportionality**: Warns if the review is disproportionately long for the diff size
- **Hallucination Markers**: Catches phrases like "as mentioned earlier" or "based on existing code" when referring to unseen context

### 3. Validation Warnings
When validation detects potential issues, warnings are logged:

```
⚠️  AI Review Validation Warnings:
  - AI mentioned file "src/helper.ts" which is not in the diff
  - AI provided 8 specific line references - verify accuracy
```

These warnings are also included in the `ReviewResult.validationWarnings` field, allowing you to:
- Monitor hallucination patterns
- Implement custom handling (e.g., skip posting if warnings exceed threshold)
- Include warnings in PR comments for transparency

### Best Practices

**To minimize hallucinations:**
1. Use `aiReviewContext` to provide necessary context about the codebase
2. Keep diffs focused and under 500 lines when possible
3. Use `reviewMode: per-file` for large PRs (reduces context confusion)
4. Monitor validation warnings in your pipeline logs

**Example with validation handling:**
```yaml
- task: AiPrReviewer@1
  inputs:
    action: reviewPR
    provider: github
    enableAiReview: true
    reviewMode: per-file  # Reduces hallucination risk for large PRs
    maxDiffLines: 500     # Limits context to prevent overwhelming the AI
    aiReviewContext: |    # Provides grounding context
      This repository uses TypeScript with strict null checks.
      Focus on type safety and null handling.
```

---

## Token Usage & Cost Tracking

Every AI review automatically tracks and reports token usage and costs in your pipeline logs:

```
💰 Token Usage — Standard Review:
  Model: claude-sonnet-4-6
  Input tokens: 3,245
  Output tokens: 876
  Total tokens: 4,121
  Estimated cost: $0.0222
```

### Pipeline Variables

Access token usage via output variables:

```yaml
- script: |
    echo "Tokens: $(ReviewTotalTokens)"
    echo "Cost: \$$(ReviewEstimatedCost)"
    
    # Track cumulative costs
    TOTAL_COST=$(echo "$(ReviewEstimatedCost) + ${ACCUMULATED_COST:-0}" | bc)
    echo "##vso[task.setvariable variable=ACCUMULATED_COST]$TOTAL_COST"
    echo "Total PR review costs today: \$$TOTAL_COST"
```

### Cost Monitoring Examples

**Set cost limits:**
```yaml
- script: |
    if [ $(echo "$(ReviewEstimatedCost) > 0.10" | bc) -eq 1 ]; then
      echo "##[warning]Review cost exceeded $0.10 threshold"
    fi
```

**Track by model:**
```yaml
- script: |
    echo "Model used: $(ReviewModel)"
    echo "Cost: \$$(ReviewEstimatedCost)"
    # Send to your cost tracking system
    curl -X POST https://your-api.com/costs \
      -d "model=$(ReviewModel)" \
      -d "cost=$(ReviewEstimatedCost)" \
      -d "tokens=$(ReviewTotalTokens)"
```

### Per-File Mode Token Aggregation

In per-file mode, token usage is automatically aggregated across all API calls (individual file reviews + synthesis):

```
💰 Token Usage — Per-File Review (Total):
  Model: claude-sonnet-4-6
  Input tokens: 8,432  # Sum of all calls
  Output tokens: 2,105
  Total tokens: 10,537
  Estimated cost: $0.0567
```

---

## Cost estimates

| Depth | Haiku 4.5 | Sonnet 4.6 | Opus 4.6 |
|---|---:|---:|---:|
| Standard | $0.008 | $0.024 | $0.040 |
| Per file | $0.021 | $0.064 | $0.107 |
| Per file, 2 specialists | $0.039 | $0.118 | $0.196 |

Estimate for one review of 5 files and 300 changed lines, in US dollars. It assumes about 12 tokens per changed line, 400 output tokens per AI call and [Anthropic list prices](https://platform.claude.com/docs/en/about-claude/pricing) in December 2026. Every push to a pull request runs a new review. Try your own numbers in the [cost estimator](https://subzone.github.io/ad-ai-pr-reviewer/#cost), and read `ReviewEstimatedCost` after a run for the figure for that review.

---

## See also

- Provider setup: [Azure Repos](./SETUP_AZURE_REPOS.md) · [GitHub](./SETUP_GITHUB.md) · [GitLab](./SETUP_GITLAB.md) · [Bitbucket](./SETUP_BITBUCKET.md) · [ADO](./SETUP_ADO.md)
- [Troubleshooting](./TROUBLESHOOTING.md)
- [FAQ](./FAQ.md)
