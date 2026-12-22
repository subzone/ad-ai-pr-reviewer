"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AzureReposProvider = void 0;
exports.resolveAzureReposInputs = resolveAzureReposInputs;
exports.isUnresolvedMacro = isUnresolvedMacro;
exports.buildAuthHeader = buildAuthHeader;
exports.buildFileDiff = buildFileDiff;
const axios_1 = __importDefault(require("axios"));
const diff_1 = require("diff");
const API_VERSION = '6.0'; // served by Azure DevOps Services and Azure DevOps Server 2020+
const CHANGES_PAGE_SIZE = 2000;
const FETCH_CONCURRENCY = 5;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_EDIT_LENGTH = 5000;
/**
 * Azure Repos has no endpoint that returns a unified diff, so getDiff() reads the
 * changed files at both commits and builds the diff locally. It does not depend on
 * the pipeline checkout, so shallow clones work.
 */
class AzureReposProvider {
    constructor(config) {
        if (!config.serverUrl) {
            throw new Error('Could not determine the Azure DevOps organization URL. Set serverUrl, e.g. https://dev.azure.com/myorg.');
        }
        this.collectionUrl = config.serverUrl.replace(/\/+$/, '');
        this.client = axios_1.default.create({
            baseURL: this.collectionUrl,
            headers: { Authorization: buildAuthHeader(config.accessToken) },
            params: { 'api-version': API_VERSION },
            maxRedirects: 0,
            // A rejected token yields 203 or 302 with a sign-in page rather than 401.
            validateStatus: (status) => status === 200 || status === 201,
        });
    }
    async createPR(options) {
        const data = await this.call('create the pull request', () => this.client.post(`${this.repoApi(options.repository)}/pullrequests`, {
            sourceRefName: toRef(options.sourceBranch),
            targetRefName: toRef(options.targetBranch),
            title: options.title,
            description: options.description,
        }));
        return this.toPullRequest(options.repository, data);
    }
    async findExistingPR(repository, sourceBranch, targetBranch) {
        const data = await this.call('list pull requests', () => this.client.get(`${this.repoApi(repository)}/pullrequests`, {
            params: {
                'searchCriteria.status': 'active',
                'searchCriteria.sourceRefName': toRef(sourceBranch),
                'searchCriteria.targetRefName': toRef(targetBranch),
            },
        }));
        const pr = data.value?.[0];
        return pr ? this.toPullRequest(repository, pr) : null;
    }
    async postComment(options) {
        await this.postThread(options.repository, options.prNumber, {
            comments: [{ parentCommentId: 0, content: options.body, commentType: 1 }],
            status: 1,
        });
    }
    async postReviewComments(options) {
        for (const comment of options.comments) {
            let content = `🤖 **AI Review** · ${comment.body}`;
            if (comment.suggestion) {
                content += `\n\n\`\`\`suggestion\n${comment.suggestion}\n\`\`\``;
            }
            const position = { line: comment.line, offset: 1 };
            try {
                await this.postThread(options.repository, options.prNumber, {
                    comments: [{ parentCommentId: 0, content, commentType: 1 }],
                    status: 1,
                    threadContext: {
                        filePath: `/${comment.path.replace(/^\/+/, '')}`,
                        rightFileStart: position,
                        rightFileEnd: position,
                    },
                });
            }
            catch (err) {
                // The summary comment is already posted; one bad anchor should not fail the build.
                console.log(`##[warning]Could not post inline comment on ${comment.path}:${comment.line}: ${err.message}`);
            }
        }
    }
    async getTitle(options) {
        const pr = await this.call('read the pull request', () => this.client.get(`${this.repoApi(options.repository)}/pullRequests/${options.prNumber}`));
        return pr.title;
    }
    async getDiff(options) {
        const prApi = `${this.repoApi(options.repository)}/pullRequests/${options.prNumber}`;
        const iterations = await this.call('read the pull request', () => this.client.get(`${prApi}/iterations`));
        const latest = (iterations.value ?? []).reduce((a, b) => (!a || b.id > a.id ? b : a), null);
        if (!latest)
            return '';
        const base = latest.commonRefCommit?.commitId ?? latest.targetRefCommit?.commitId;
        const head = latest.sourceRefCommit?.commitId;
        if (!base || !head) {
            throw new Error(`Azure Repos returned no commits for pull request ${options.prNumber}.`);
        }
        const entries = await this.listChanges(prApi, latest.id);
        const sections = [];
        for (let i = 0; i < entries.length; i += FETCH_CONCURRENCY) {
            const batch = entries.slice(i, i + FETCH_CONCURRENCY);
            sections.push(...(await Promise.all(batch.map((e) => this.diffEntry(options.repository, e, base, head)))));
        }
        return sections.filter(Boolean).join('');
    }
    // ── Internals ──────────────────────────────────────────────────────────────
    async listChanges(prApi, iterationId) {
        const entries = [];
        let skip = 0;
        let top = CHANGES_PAGE_SIZE;
        for (;;) {
            const page = await this.call('list changed files', () => this.client.get(`${prApi}/iterations/${iterationId}/changes`, {
                params: { $top: top, $skip: skip },
            }));
            entries.push(...(page.changeEntries ?? []));
            if (!page.nextSkip || page.nextSkip <= skip)
                return entries;
            skip = page.nextSkip;
            top = page.nextTop || CHANGES_PAGE_SIZE;
        }
    }
    async diffEntry(repository, entry, base, head) {
        const types = entry.changeType.toLowerCase().split(/,\s*/);
        // The old half of a rename is reported separately; the new half carries the diff.
        if (types.includes('sourcerename'))
            return '';
        if (entry.item?.isFolder || entry.item?.gitObjectType === 'commit')
            return '';
        const path = entry.item?.path ?? entry.originalPath ?? entry.sourceServerItem;
        if (!path)
            return '';
        const oldPath = entry.originalPath ?? entry.sourceServerItem ?? path;
        const isAdd = types.includes('add');
        const isDelete = types.includes('delete');
        const [before, after] = await Promise.all([
            isAdd ? Buffer.alloc(0) : this.getFile(repository, oldPath, base),
            isDelete ? Buffer.alloc(0) : this.getFile(repository, path, head),
        ]);
        if (before === null || after === null) {
            console.log(`##[warning]Could not read ${path} from Azure Repos; it is not part of this review.`);
            return '';
        }
        return buildFileDiff(oldPath, path, before, after, isAdd, isDelete);
    }
    async getFile(repository, path, commit) {
        try {
            const data = await this.call(`read ${path}`, () => this.client.get(`${this.repoApi(repository)}/items`, {
                params: {
                    path,
                    'versionDescriptor.version': commit,
                    'versionDescriptor.versionType': 'commit',
                },
                headers: { Accept: 'application/octet-stream' },
                responseType: 'arraybuffer',
            }));
            return Buffer.from(data);
        }
        catch (err) {
            if (err.status === 404)
                return null;
            throw err;
        }
    }
    async postThread(repository, prNumber, thread) {
        await this.call('post the review comment', () => this.client.post(`${this.repoApi(repository)}/pullRequests/${prNumber}/threads`, thread));
    }
    async call(what, request) {
        try {
            return (await request()).data;
        }
        catch (err) {
            const status = err?.response?.status;
            let message = `Azure Repos: could not ${what}`;
            if (status === 203 || status === 302 || status === 401) {
                message += ' because the access token was rejected.';
            }
            else if (status === 403) {
                message +=
                    ' (403). Give the pipeline identity "<project> Build Service (<organization>)" the Read and ' +
                        '"Contribute to pull requests" permissions under Project settings > Repositories > Security.';
            }
            else {
                message += status ? ` (HTTP ${status}).` : `: ${err.message}`;
            }
            // Rebuilt on purpose: axios errors carry the Authorization header.
            throw Object.assign(new Error(message), { status });
        }
    }
    repoApi(repository) {
        const { project, repo } = parseRepository(repository);
        return `/${encodeURIComponent(project)}/_apis/git/repositories/${encodeURIComponent(repo)}`;
    }
    toPullRequest(repository, pr) {
        const { project, repo } = parseRepository(repository);
        return {
            number: pr.pullRequestId,
            url: `${this.collectionUrl}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repo)}/pullrequest/${pr.pullRequestId}`,
            title: pr.title,
            sourceBranch: pr.sourceRefName.replace(/^refs\/heads\//, ''),
            targetBranch: pr.targetRefName.replace(/^refs\/heads\//, ''),
        };
    }
}
exports.AzureReposProvider = AzureReposProvider;
/**
 * Fill in whatever the pipeline already knows, so a PR validation build on Azure
 * Repos needs no PAT, repository name or PR number. Explicit inputs win.
 */
function resolveAzureReposInputs(inputs, getVariable, getPipelineToken) {
    const given = (value) => (value && !isUnresolvedMacro(value) ? value : undefined);
    const project = getVariable('System.TeamProject');
    const builtFromAzureRepos = getVariable('Build.Repository.Provider') === 'TfsGit';
    const currentRepo = builtFromAzureRepos ? getVariable('Build.Repository.Name') : undefined;
    let repository = given(inputs.repository) ?? currentRepo;
    if (repository && !repository.includes('/') && project) {
        repository = `${project}/${repository}`;
    }
    return {
        accessToken: given(inputs.accessToken) ?? getPipelineToken(),
        repository,
        serverUrl: given(inputs.serverUrl) ?? getVariable('System.CollectionUri'),
        prNumber: given(inputs.prNumber) ?? getVariable('System.PullRequest.PullRequestId'),
    };
}
/** Azure Pipelines leaves `$(Name)` in place when a variable does not exist. */
function isUnresolvedMacro(value) {
    return /^\$\([^)]+\)$/.test(value.trim());
}
// ── Helpers ───────────────────────────────────────────────────────────────────
/** Pipeline and Entra tokens are JWTs and use Bearer; PATs use Basic with an empty user. */
function buildAuthHeader(token) {
    return /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)
        ? `Bearer ${token}`
        : `Basic ${Buffer.from(`:${token}`).toString('base64')}`;
}
function parseRepository(repository) {
    const [project, repo, ...rest] = repository.split('/');
    if (!project || !repo || rest.length > 0) {
        throw new Error(`Invalid repository format "${repository}". Expected "project/repo" for Azure Repos.`);
    }
    return { project, repo };
}
function toRef(branch) {
    return branch.startsWith('refs/') ? branch : `refs/heads/${branch}`;
}
/** Build one git-style file section, in the format the reviewer's diff parser expects. */
function buildFileDiff(oldPath, newPath, before, after, isAdd, isDelete) {
    const a = oldPath.replace(/^\/+/, '');
    const b = newPath.replace(/^\/+/, '');
    const from = isAdd ? '/dev/null' : `a/${a}`;
    const to = isDelete ? '/dev/null' : `b/${b}`;
    let header = `diff --git a/${a} b/${b}\n`;
    if (isAdd)
        header += 'new file mode 100644\n';
    if (isDelete)
        header += 'deleted file mode 100644\n';
    if (!isAdd && !isDelete && a !== b)
        header += `rename from ${a}\nrename to ${b}\n`;
    const isBinary = (buf) => buf.subarray(0, 8000).includes(0);
    if (isBinary(before) || isBinary(after)) {
        return `${header}Binary files ${from} and ${to} differ\n`;
    }
    const tooLarge = `${header}--- ${from}\n+++ ${to}\n[file diff omitted: too large to compute]\n`;
    if (before.length > MAX_FILE_BYTES || after.length > MAX_FILE_BYTES)
        return tooLarge;
    const patch = (0, diff_1.structuredPatch)(a, b, before.toString('utf8'), after.toString('utf8'), '', '', {
        context: 3,
        // Whole-file adds and deletes are linear, so only real edits need the cap.
        ...(isAdd || isDelete ? {} : { maxEditLength: MAX_EDIT_LENGTH }),
    });
    if (!patch)
        return tooLarge;
    if (patch.hunks.length === 0)
        return header;
    const hunks = patch.hunks.map((h) => {
        const oldStart = h.oldLines === 0 ? h.oldStart - 1 : h.oldStart;
        const newStart = h.newLines === 0 ? h.newStart - 1 : h.newStart;
        return `@@ -${oldStart},${h.oldLines} +${newStart},${h.newLines} @@\n${h.lines.join('\n')}\n`;
    });
    return `${header}--- ${from}\n+++ ${to}\n${hunks.join('')}`;
}
