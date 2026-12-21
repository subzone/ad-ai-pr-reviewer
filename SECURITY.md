# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| Latest 1.x release | ✅ |
| Older releases | ❌ |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report them privately via [GitHub Security Advisories](https://github.com/subzone/ad-ai-pr-reviewer/security/advisories/new).

Include as much detail as possible:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

You can expect an acknowledgement within 48 hours and a resolution or mitigation plan within 14 days.

## Secrets Handling

This task handles sensitive credentials (PATs, API keys). A few reminders:

- **Always** store tokens in secret pipeline variables — never hard-code them in pipeline YAML
- Tokens are passed via environment variables and are never logged or persisted by the task
- The task sends credentials only to the configured git host and AI provider

## AI Tools

With `aiEnableTools: true` the model can read and search files in the checkout. Pull request content is untrusted and can influence the model, so the tools run no shell and refuse paths and symlinks outside the repository or inside `.git`. Anything they read is sent to your AI provider and may be quoted in PR comments. Leave the option off for pull requests from people you do not trust.
