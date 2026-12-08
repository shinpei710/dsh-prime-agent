import { createHash } from 'node:crypto';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
const MAX_BOARD_BYTES = 1024 * 1024;
const MAX_POSTS = 256;
const MAX_CLAIMS = 64;
const MAX_PROPOSALS = 32;
const MAX_VOTERS = 32;
function requireBoard(value) {
    const board = value;
    if (board === null || board.version !== 1 || !Number.isSafeInteger(board.latestSeq)
        || (board.latestSeq ?? -1) < 0 || !Array.isArray(board.posts) || !Array.isArray(board.claims)
        || !Array.isArray(board.proposals))
        throw new Error('Prime board state is invalid.');
}
function countsFor(votes, quorum) {
    const counts = new Map();
    for (const { choice } of votes)
        counts.set(choice, (counts.get(choice) ?? 0) + 1);
    const ranked = [...counts].sort(([, left], [, right]) => right - left);
    const [first, second] = ranked;
    const tied = first !== undefined && first[1] === second?.[1];
    return {
        counts: Object.fromEntries(counts),
        totalVoters: votes.length,
        quorumMet: quorum === undefined ? null : votes.length >= quorum,
        leader: tied ? null : first?.[0] ?? null,
        tied,
    };
}
/** A tree uses one durable document; writers lock the full read-and-rename cycle. */
export class BoardStore {
    directory;
    clock;
    constructor(directory, clock = Date.now) {
        this.directory = directory;
        this.clock = clock;
    }
    path(rootId) {
        return join(this.directory, createHash('sha256').update(rootId).digest('hex') + '.json');
    }
    async load(filename) {
        try {
            if ((await stat(filename)).size > MAX_BOARD_BYTES)
                throw new Error('Prime board exceeds its storage limit.');
            const data = await readFile(filename, 'utf8');
            if (Buffer.byteLength(data) > MAX_BOARD_BYTES)
                throw new Error('Prime board exceeds its storage limit.');
            const board = JSON.parse(data);
            requireBoard(board);
            return board;
        }
        catch (error) {
            if (error?.code === 'ENOENT') {
                return { version: 1, latestSeq: 0, posts: [], claims: [], proposals: [] };
            }
            throw error;
        }
    }
    async update(rootId, signal, apply) {
        signal.throwIfAborted();
        const filename = this.path(rootId);
        await mkdir(dirname(filename), { recursive: true, mode: 0o700 });
        return withFileLock(filename, async () => {
            const board = await this.load(filename);
            const result = apply(board);
            const text = JSON.stringify(board);
            if (Buffer.byteLength(text) > MAX_BOARD_BYTES)
                throw new Error('Prime board exceeds its storage limit.');
            signal.throwIfAborted();
            await writeFileAtomic(filename, text, { mode: 0o600, dirMode: 0o700 });
            return result;
        }, { signal });
    }
    post(rootId, author, input, signal) {
        return this.update(rootId, signal, board => {
            const { topic, message, key } = input;
            const index = key === undefined ? -1 : board.posts.findIndex(post => post.topic === topic && post.key === key);
            if (board.latestSeq >= Number.MAX_SAFE_INTEGER)
                throw new Error('Prime board sequence exhausted.');
            const post = { seq: ++board.latestSeq, topic, message, ...(key === undefined ? {} : { key }), author, createdAt: this.clock() };
            if (index !== -1)
                board.posts.splice(index, 1);
            board.posts.push(post);
            board.posts = board.posts.slice(-MAX_POSTS);
            return { post, updated: index !== -1 };
        });
    }
    async read(rootId, topic, sinceSeq, limit) {
        const board = await this.load(this.path(rootId));
        const posts = board.posts.filter(post => post.seq > sinceSeq && (topic === undefined || post.topic === topic));
        return { posts: posts.slice(0, limit), latestSeq: board.latestSeq, hasMore: posts.length > limit };
    }
    claim(rootId, owner, key, ttlMs, note, signal) {
        return this.update(rootId, signal, board => {
            const now = this.clock();
            board.claims = board.claims.filter(claim => claim.expiresAt > now);
            const index = board.claims.findIndex(claim => claim.key === key);
            const current = board.claims[index];
            if (current !== undefined && current.owner.sessionId !== owner.sessionId)
                return { acquired: false, claim: current };
            const claim = { key, owner, expiresAt: now + ttlMs, note };
            if (current !== undefined)
                board.claims[index] = claim;
            else {
                if (board.claims.length >= MAX_CLAIMS)
                    throw new Error('Prime board is at its active claim limit.');
                board.claims.push(claim);
            }
            return { acquired: true, claim };
        });
    }
    release(rootId, owner, key, signal) {
        return this.update(rootId, signal, board => {
            const now = this.clock();
            const index = board.claims.findIndex(claim => claim.key === key && claim.owner.sessionId === owner.sessionId && claim.expiresAt > now);
            if (index !== -1)
                board.claims.splice(index, 1);
            return { released: index !== -1 };
        });
    }
    vote(rootId, voter, proposalId, choice, rationale, signal) {
        return this.update(rootId, signal, board => {
            const index = board.proposals.findIndex(proposal => proposal.id === proposalId);
            const proposal = index === -1 ? { id: proposalId, votes: [] } : board.proposals.splice(index, 1)[0];
            const existing = proposal.votes.findIndex(vote => vote.voter.sessionId === voter.sessionId);
            const vote = { voter, choice, rationale };
            if (existing === -1) {
                if (proposal.votes.length >= MAX_VOTERS)
                    throw new Error('Prime board proposal is at its voter limit.');
                proposal.votes.push(vote);
            }
            else {
                proposal.votes[existing] = vote;
            }
            board.proposals.push(proposal);
            board.proposals = board.proposals.slice(-MAX_PROPOSALS);
            return { vote, ...countsFor(proposal.votes) };
        });
    }
    async tally(rootId, proposalId, quorum) {
        const board = await this.load(this.path(rootId));
        const votes = board.proposals.find(proposal => proposal.id === proposalId)?.votes ?? [];
        return { votes, ...countsFor(votes, quorum) };
    }
}
//# sourceMappingURL=store.js.map