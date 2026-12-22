"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GitLabProvider = void 0;
const axios_1 = __importDefault(require("axios"));
class GitLabProvider {
    constructor(config) {
        this.baseUrl = (config.serverUrl ?? 'https://gitlab.com').replace(/\/$/, '');
        this.client = axios_1.default.create({
            baseURL: `${this.baseUrl}/api/v4`,
            headers: {
                'PRIVATE-TOKEN': config.accessToken,
                'Content-Type': 'application/json',
            },
        });
    }
    // GitLab uses URL-encoded "namespace/project" as the project ID
    encodeProject(repository) {
        return encodeURIComponent(repository);
    }
    async createPR(options) {
        const projectId = this.encodeProject(options.repository);
        const { data } = await this.client.post(`/projects/${projectId}/merge_requests`, {
            title: options.title,
            description: options.description,
            source_branch: options.sourceBranch,
            target_branch: options.targetBranch,
        });
        return {
            number: data.iid,
            url: data.web_url,
            title: data.title,
            sourceBranch: data.source_branch,
            targetBranch: data.target_branch,
        };
    }
    async findExistingPR(repository, sourceBranch, targetBranch) {
        const projectId = this.encodeProject(repository);
        const { data } = await this.client.get(`/projects/${projectId}/merge_requests`, {
            params: {
                state: 'opened',
                source_branch: sourceBranch,
                target_branch: targetBranch,
            },
        });
        if (!data || data.length === 0)
            return null;
        const mr = data[0];
        return {
            number: mr.iid,
            url: mr.web_url,
            title: mr.title,
            sourceBranch: mr.source_branch,
            targetBranch: mr.target_branch,
        };
    }
    async postComment(options) {
        const projectId = this.encodeProject(options.repository);
        await this.client.post(`/projects/${projectId}/merge_requests/${options.prNumber}/notes`, { body: options.body });
    }
    async postReviewComments(options) {
        const projectId = this.encodeProject(options.repository);
        const { data: mr } = await this.client.get(`/projects/${projectId}/merge_requests/${options.prNumber}`);
        // GitLab uses discussions API with position for inline comments
        for (const comment of options.comments) {
            const body = comment.suggestion
                ? `🤖 **AI Review**\n\n${comment.body}\n\n**Suggested fix:**\n\`\`\`suggestion\n${comment.suggestion}\n\`\`\``
                : `🤖 **AI Review**\n\n${comment.body}`;
            // Create a discussion on a specific line
            try {
                await this.client.post(`/projects/${projectId}/merge_requests/${options.prNumber}/discussions`, {
                    body,
                    position: {
                        base_sha: mr.diff_refs.base_sha,
                        start_sha: mr.diff_refs.start_sha,
                        head_sha: mr.diff_refs.head_sha,
                        position_type: 'text',
                        old_path: comment.path,
                        new_path: comment.path,
                        new_line: comment.line,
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
        const { data } = await this.client.get(`/projects/${this.encodeProject(options.repository)}/merge_requests/${options.prNumber}`);
        return data.title;
    }
    async getDiff(options) {
        const projectId = this.encodeProject(options.repository);
        const files = [];
        for (let page = 1;; page++) {
            const { data } = await this.client.get(`/projects/${projectId}/merge_requests/${options.prNumber}/diffs`, { params: { per_page: 100, page } });
            files.push(...data);
            if (data.length < 100)
                break;
        }
        // Per-file mode splits on the "diff --git" header, which GitLab leaves out
        return files
            .map((file) => {
            const body = file.diff.endsWith('\n') ? file.diff : `${file.diff}\n`;
            return `diff --git a/${file.old_path} b/${file.new_path}\n--- a/${file.old_path}\n+++ b/${file.new_path}\n${body}`;
        })
            .join('');
    }
}
exports.GitLabProvider = GitLabProvider;
