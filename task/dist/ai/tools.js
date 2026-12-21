"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.executeTool = executeTool;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const util_1 = require("util");
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
/**
 * Tool inputs are written by the model, and the model reads untrusted pull request
 * content. Treat every value here as attacker-controlled: never pass one to a shell,
 * and never follow a path or symlink out of the repository or into .git (which can
 * hold the checkout token).
 */
async function executeTool(toolName, toolInput, repositoryPath) {
    const input = (toolInput ?? {});
    try {
        switch (toolName) {
            case 'read_full_file': {
                const requested = requireString(input, 'path');
                const lines = (await fs.readFile(await resolveInRepo(repositoryPath, requested), 'utf-8')).split('\n');
                if (lines.length > 1000) {
                    return `File is too large (${lines.length} lines). Use read_file_section to read specific sections.`;
                }
                return `File: ${requested}\n\n${numberLines(lines, 0)}`;
            }
            case 'read_file_section': {
                const requested = requireString(input, 'path');
                const startLine = Number(input.start_line);
                const endLine = Number(input.end_line);
                if (!Number.isInteger(startLine) || !Number.isInteger(endLine)) {
                    return 'Error: start_line and end_line must be whole numbers';
                }
                const lines = (await fs.readFile(await resolveInRepo(repositoryPath, requested), 'utf-8')).split('\n');
                const start = Math.max(0, startLine - 1);
                const end = Math.min(lines.length, endLine);
                if (start >= lines.length) {
                    return `Error: start_line ${startLine} exceeds file length (${lines.length} lines)`;
                }
                return `File: ${requested} (lines ${startLine}-${end})\n\n${numberLines(lines.slice(start, end), start)}`;
            }
            case 'search_codebase':
                return await searchCodebase(repositoryPath, requireString(input, 'pattern'), typeof input.file_pattern === 'string' ? input.file_pattern : undefined);
            case 'list_directory': {
                const requested = typeof input.path === 'string' ? input.path : '.';
                const entries = await fs.readdir(await resolveInRepo(repositoryPath, requested), { withFileTypes: true });
                const names = entries
                    .filter((e) => e.name.toLowerCase() !== '.git')
                    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
                    .sort();
                return `Contents of ${requested}:\n${names.join('\n')}`;
            }
            default:
                return `Error: Unknown tool: ${toolName}`;
        }
    }
    catch (err) {
        return `Error executing ${toolName}: ${err instanceof Error ? err.message : String(err)}`;
    }
}
async function searchCodebase(repo, pattern, filePattern) {
    // -r does not follow symlinks; --exclude-dir keeps .git/config out of the results.
    const args = ['-rnI', '--exclude-dir=.git'];
    // grep matches --include against the file name only, so drop any directory part.
    const include = filePattern?.split('/').pop();
    if (include)
        args.push(`--include=${include}`);
    args.push('-e', pattern, '--', '.');
    let stdout;
    try {
        ({ stdout } = await execFileAsync('grep', args, { cwd: repo, maxBuffer: 1024 * 1024, timeout: 15000 }));
    }
    catch (err) {
        if (err.code === 1)
            return `No matches found for pattern: ${pattern}`;
        throw err;
    }
    const lines = stdout.trim().split('\n');
    const shown = lines.length > 50 ? ' (showing first 50)' : '';
    return `Found ${lines.length} matches${shown}:\n${lines.slice(0, 50).join('\n')}`;
}
/** Resolve a repo-relative path, following symlinks, and reject anything outside the repo or in .git. */
async function resolveInRepo(repositoryPath, requested) {
    const root = await fs.realpath(repositoryPath);
    const lexical = path.resolve(root, requested);
    assertAllowed(root, lexical, requested); // before realpath, so errors do not reveal what exists outside
    const real = await fs.realpath(lexical);
    assertAllowed(root, real, requested);
    return real;
}
function assertAllowed(root, candidate, requested) {
    const relative = path.relative(root, candidate);
    const parts = relative.split(path.sep);
    if (parts[0] === '..' || path.isAbsolute(relative)) {
        throw new Error(`Access denied - path outside repository: ${requested}`);
    }
    if (parts.some((p) => p.toLowerCase() === '.git')) {
        throw new Error(`Access denied - .git is not readable: ${requested}`);
    }
}
function requireString(input, key) {
    const value = input[key];
    if (typeof value !== 'string' || value === '')
        throw new Error(`"${key}" must be a non-empty string`);
    return value;
}
function numberLines(lines, offset) {
    return lines.map((line, i) => `${String(offset + i + 1).padStart(4, ' ')}: ${line}`).join('\n');
}
