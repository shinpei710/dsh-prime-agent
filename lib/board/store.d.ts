type Author = {
    sessionId: string;
    name: string;
};
type Post = {
    seq: number;
    topic: string;
    message: string;
    key?: string;
    author: Author;
    createdAt: number;
};
type Claim = {
    key: string;
    owner: Author;
    expiresAt: number;
    note: string;
};
type Vote = {
    voter: Author;
    choice: string;
    rationale: string;
};
/** A tree uses one durable document; writers lock the full read-and-rename cycle. */
export declare class BoardStore {
    private readonly directory;
    private readonly clock;
    constructor(directory: string, clock?: () => number);
    private path;
    private load;
    private update;
    post(rootId: string, author: Author, input: {
        topic: string;
        message: string;
        key?: string;
    }, signal: AbortSignal): Promise<{
        post: {
            seq: number;
            topic: string;
            message: string;
            key?: string;
            author: Author;
            createdAt: number;
        };
        updated: boolean;
    }>;
    read(rootId: string, topic: string | undefined, sinceSeq: number, limit: number): Promise<{
        posts: Post[];
        latestSeq: number;
        hasMore: boolean;
    }>;
    claim(rootId: string, owner: Author, key: string, ttlMs: number, note: string, signal: AbortSignal): Promise<{
        acquired: boolean;
        claim: Claim;
    }>;
    release(rootId: string, owner: Author, key: string, signal: AbortSignal): Promise<{
        released: boolean;
    }>;
    vote(rootId: string, voter: Author, proposalId: string, choice: string, rationale: string, signal: AbortSignal): Promise<{
        counts: {
            [k: string]: number;
        };
        totalVoters: number;
        quorumMet: boolean | null;
        leader: string | null;
        tied: boolean;
        vote: {
            voter: Author;
            choice: string;
            rationale: string;
        };
    }>;
    tally(rootId: string, proposalId: string, quorum?: number): Promise<{
        counts: {
            [k: string]: number;
        };
        totalVoters: number;
        quorumMet: boolean | null;
        leader: string | null;
        tied: boolean;
        votes: Vote[];
    }>;
}
export {};
//# sourceMappingURL=store.d.ts.map