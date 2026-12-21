# Azure Repos Setup

Review pull requests in Azure Repos without creating an access token.

## 1. Add the pipeline

Create a variable group `ai-reviewer-secrets` with a secret `ANTHROPIC_API_KEY`, then commit [`examples/azure-repos-pipeline.yml`](../examples/azure-repos-pipeline.yml) and create a pipeline from it.

## 2. Run it on every pull request

Azure Repos ignores `pr:` triggers in YAML. Use a branch policy instead:

**Project settings → Repositories → your repo → Policies → your target branch → Build validation → +**, then select the pipeline. Choose *Optional* if a failed review should not block merging.

## 3. Let the pipeline comment

**Project settings → Repositories → your repo → Security**, find **`<project> Build Service (<organization>)`**, and set **Contribute to pull requests** to *Allow*. If job authorization is not limited to the current project, the identity is **Project Collection Build Service** instead.

## What the task fills in for you

| Input | Default for `provider: azure-repos` |
|---|---|
| `accessToken` | The pipeline's own token |
| `repository` | The repository that started the pipeline. Set `project/repo` for another one |
| `serverUrl` | The current organization |
| `prNumber` | The pull request that started the pipeline |

A PAT also works in `accessToken`. It needs *Code (Read & write)*.

## Good to know

- Review comments are posted as active threads. If your branch policy requires comment resolution, someone must resolve them before merging.
- Every push to the PR runs the review again and adds new comments.
- Binary files, files over 1 MB and very large rewrites are listed but not reviewed.
- With `aiEnableTools: true` the AI can read any file in the checkout except `.git`, and sends what it reads to your AI provider.

## Troubleshooting

| Message | Fix |
|---|---|
| `the access token was rejected` | The PAT expired or belongs to another organization. Remove `accessToken` to use the pipeline token |
| `(403) ... Contribute to pull requests` | Step 3 |
| `Pull Request Number is required` | The run was not started by a pull request. Pass `prNumber` |
| `could not read the pull request (HTTP 404)` | Check `repository`, and that the identity has Read permission |
