# Roadmap

These are plans, not promises. [Open an issue](https://github.com/subzone/ad-ai-pr-reviewer/issues) to say what you need.

## Next: a verdict you can rely on

Today `ReviewVerdict` is read from the AI's summary text. It should be computed from the findings, so one high-severity finding can never end in `lgtm`.

## Being explored: fixes as pull requests

A confirmed finding becomes a small pull request that your team reviews like any other.

![Finding, fix branch, your build and tests, new pull request](../images/diagrams/fix-pull-request.png)

The rules we would hold to:

1. **Off by default.** Someone turns it on for each pipeline.
2. **Never merges.** A person approves every fix.
3. **Never touches the author's branch.** The fix goes to its own branch, and its pull request targets the branch under review.
4. **Your checks decide.** The fix pull request goes through the same build validation as any other.
5. **Small steps first.** Version one would use only the exact single-line replacements that already power commit suggestions.
6. **No loops.** Pull requests opened by the tool are not reviewed or fixed by it again.
7. **Extra permission is explicit.** Creating branches needs more access than commenting. Outside contributors' pull requests would be excluded.

## Under consideration

- Update earlier comments when a pull request changes, instead of adding new ones
- Custom specialists for your own coding rules
- Custom patterns for files to skip or prioritize
