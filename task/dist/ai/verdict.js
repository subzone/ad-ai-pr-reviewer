"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toSeverity = toSeverity;
exports.assessFindings = assessFindings;
exports.assessText = assessText;
exports.isComplete = isComplete;
exports.stripVerdict = stripVerdict;
exports.formatVerdict = formatVerdict;
const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
const RANK = { lgtm: 0, 'needs-work': 1, critical: 2 };
const LABEL = { lgtm: 'LGTM', 'needs-work': 'Needs Work', critical: 'Critical Issues' };
const HEADING = {
    bug: 'Bugs', security: 'Security', performance: 'Performance', style: 'Style', 'best-practice': 'Style',
};
/** Unknown severities count as medium, so a typo from the model cannot hide a finding. */
function toSeverity(value) {
    const s = String(value ?? '').trim().toLowerCase();
    return SEVERITIES.includes(s) ? s : 'medium';
}
/** Verdict from the findings alone. Nothing the model writes in prose can lower it. */
function assessFindings(findings, failedFiles = 0) {
    const counts = emptyCounts();
    const byCategory = new Map();
    for (const f of findings) {
        counts[f.severity]++;
        if (f.severity === 'info')
            continue; // a request to verify something, not an issue
        const name = HEADING[f.category] ?? f.category;
        byCategory.set(name, (byCategory.get(name) ?? 0) + 1);
    }
    let verdict = verdictFor(counts);
    if (failedFiles > 0)
        verdict = worse(verdict, 'needs-work'); // an unread file is not a clean file
    return {
        verdict,
        totalIssues: counts.critical + counts.high + counts.medium + counts.low,
        categories: [...byCategory].map(([name, count]) => ({ name, count })),
        counts,
    };
}
/**
 * Standard mode has prose instead of structured findings. Take the worse of the
 * severity tags on the bullets and the verdict the model states. With neither,
 * the review cannot be confirmed, so it is not a pass.
 */
function assessText(review, categories, cutOff) {
    const counts = emptyCounts();
    for (const m of review.matchAll(/^\s*(?:[-*+]|\d+[.)])\s+[*_`]*\[(critical|high|medium|low|info)\]/gim)) {
        counts[m[1].toLowerCase()]++;
    }
    const tagged = counts.critical + counts.high + counts.medium + counts.low;
    const statedLine = [...review.matchAll(/\*\*Review Verdict:?\*\*:?\s*(.+)/gi)].pop()?.[1].toLowerCase() ?? '';
    const stated = statedLine.includes('critical') ? 'critical'
        : /needs[ -]work/.test(statedLine) ? 'needs-work'
            : statedLine.includes('lgtm') ? 'lgtm' : null;
    const statedCount = Number([...review.matchAll(/\*\*Issues Found:?\*\*:?\s*(\d+)/gi)].pop()?.[1] ?? 0);
    const confirmed = !cutOff && stated !== null;
    let verdict = worse(verdictFor(counts), stated ?? 'lgtm');
    if (!confirmed)
        verdict = worse(verdict, 'needs-work');
    const listed = categories.reduce((sum, c) => sum + c.count, 0);
    return { verdict, totalIssues: Math.max(tagged, statedCount) || (stated ? 0 : listed), categories, counts, confirmed };
}
function isComplete(coverage) {
    return coverage.failed.length + coverage.notReviewed.length + coverage.partial.length === 0;
}
/** Remove a verdict the model wrote itself, so the comment never shows two. */
function stripVerdict(text) {
    return text.replace(/^[ \t>*-]*\*\*(?:Review Verdict|Issues Found):?\*\*.*$\n?/gim, '').trim();
}
/** Header for the pull request comment: verdict, counts and anything left unread. */
function formatVerdict(a, coverage) {
    const detail = SEVERITIES.filter((s) => s !== 'info' && a.counts[s] > 0).map((s) => `${a.counts[s]} ${s}`).join(', ');
    const out = [
        `**Review Verdict:** ${LABEL[a.verdict]}`,
        `**Issues Found:** ${a.totalIssues}${detail ? ` (${detail})` : ''}`,
    ];
    const note = (files, text) => {
        if (files.length)
            out.push('', `> ⚠️ ${text}: ${listFiles(files)}`);
    };
    note(coverage.failed, 'The review failed or was cut off, so check by hand');
    note(coverage.notReviewed, 'Not reviewed, because of the size limits');
    note(coverage.partial, 'Only the first part was reviewed');
    return out.join('\n');
}
function listFiles(files) {
    const shown = files.slice(0, 10).map((f) => `\`${f.replace(/`/g, '')}\``).join(', ');
    return files.length > 10 ? `${shown} and ${files.length - 10} more` : shown;
}
function verdictFor(counts) {
    if (counts.critical > 0)
        return 'critical';
    return counts.high + counts.medium > 0 ? 'needs-work' : 'lgtm';
}
function worse(a, b) {
    return RANK[a] >= RANK[b] ? a : b;
}
function emptyCounts() {
    return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}
