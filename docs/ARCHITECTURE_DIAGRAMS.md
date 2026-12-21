# How It Works Inside

## Where data goes

![Data path from your pull request to your AI provider](../images/diagrams/data-path.png)

The task has no backend. It calls two APIs: your git host and your AI provider.

## One review, step by step

```mermaid
sequenceDiagram
    participant G as Git host
    participant T as AI PR Reviewer task
    participant A as Your AI provider
    T->>G: Read the pull request diff
    G-->>T: Diff
    T->>T: Skip lock files, binaries and generated code. Rank the rest
    loop Two files at a time, up to aiMaxFiles
        T->>A: One file, one call (or one call per specialist)
        A-->>T: Findings as JSON
        T->>T: Drop findings that do not match the diff (specialists)
    end
    T->>A: Findings from all files
    A-->>T: Summary
    T->>T: Calculate the verdict from the findings
    T->>G: Summary comment
    T->>G: Comments on the changed lines
```

This is per-file mode. Standard mode sends the whole diff in one call and posts only the summary comment.

## How depth changes the number of calls

![Number of AI calls in each mode for five changed files](../images/diagrams/review-depth.png)

Files are processed two at a time with a three-second pause between pairs, to stay within provider rate limits. Specialists for the same file run at the same time.

## Which files are reviewed

```mermaid
flowchart LR
    F[Changed file] --> S{Binary, generated,<br/>lock file or over<br/>2,000 changed lines?}
    S -- Yes --> X[Skipped, listed in the log]
    S -- No --> R[Ranked: security, config and<br/>infrastructure first]
    R --> M{Within aiMaxFiles?}
    M -- No --> X
    M -- Yes --> V[Reviewed]
```

## When a finding gets a commit button

```mermaid
flowchart LR
    A[Finding] --> B{Quoted line found<br/>in the diff?}
    B -- No --> C[Listed in the summary only]
    B -- Yes --> D{Exact replacement code<br/>for one added line?}
    D -- No --> E[Comment on the line,<br/>fix explained in words]
    D -- Yes --> H[Comment on the line<br/>with a committable suggestion]
```

## File access, when you turn it on

With `aiEnableTools: true` the AI can ask for four read-only tools, for up to five rounds per file: read a file, read part of a file, search, and list a folder. The task runs them without a shell and refuses paths and symlinks outside the repository or inside `.git`. Specialists do not use tools.

## Source map

| Part | File |
|---|---|
| Inputs, actions, output variables | `task/src/index.ts` |
| Review modes, file ranking, suggestions | `task/src/ai/reviewer.ts` |
| Specialists | `task/src/ai/skills.ts` |
| File access tools | `task/src/ai/tools.ts` |
| Git hosts | `task/src/providers/` |
