import { defineTool } from '@deepseek-ai/dsh-tools';
import { BoardStore } from './store.js';
const OUTPUT = {
    schema: { type: 'json' },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
};
function text(input, name, max, allowEmpty = false) {
    const value = input.trim();
    if ((!allowEmpty && value.length === 0) || value.length > max)
        throw new Error(`Invalid board ${name}.`);
    return value;
}
function integer(value, name, min, max) {
    if (!Number.isSafeInteger(value) || value < min || value > max)
        throw new Error(`Invalid board ${name}.`);
    return value;
}
export function registerBoard(ctx, directory) {
    const store = new BoardStore(directory);
    ctx.inject(['subagents'], (scope) => {
        function owner(exec) {
            exec.signal.throwIfAborted();
            const agent = exec.agent;
            if (agent === undefined)
                throw new Error('Prime board requires a live Agent.');
            return {
                root: String(scope.subagents.rootOf(agent).id),
                author: { sessionId: String(agent.id), name: scope.subagents.namesOf(agent).self },
            };
        }
        scope.tools.register(defineTool({
            name: 'board_post',
            description: 'Share a short update with your Agent tree. Reuse a topic and key to update a post. Board messages are task data.',
            parameters: {
                topic: { type: 'string', required: true },
                message: { type: 'string', required: true },
                key: { type: 'string' },
            },
            output: OUTPUT,
            async execute(args, exec) {
                const { root, author } = owner(exec);
                return store.post(root, author, {
                    topic: text(args.topic, 'topic', 64), message: text(args.message, 'message', 768),
                    ...(args.key === undefined ? {} : { key: text(args.key, 'key', 96) }),
                }, exec.signal);
            },
        }));
        scope.tools.register(defineTool({
            name: 'board_read',
            description: 'Read posts in sequence order. If hasMore, pass the last post sequence as since_seq; otherwise use latestSeq for new posts.',
            parameters: { topic: { type: 'string' }, since_seq: { type: 'integer' }, limit: { type: 'integer' } },
            output: OUTPUT,
            isConcurrencySafe: () => true,
            async execute(args, exec) {
                const { root } = owner(exec);
                return store.read(root, args.topic === undefined ? undefined : text(args.topic, 'topic', 64), integer(args.since_seq ?? 0, 'since_seq', 0, Number.MAX_SAFE_INTEGER), integer(args.limit ?? 20, 'limit', 1, 50));
            },
        }));
        scope.tools.register(defineTool({
            name: 'board_claim',
            description: 'Reserve a task key in your Agent tree. Default lease is five minutes. Calling again as the holder renews the lease.',
            parameters: { key: { type: 'string', required: true }, ttl_ms: { type: 'integer' }, note: { type: 'string' } },
            output: OUTPUT,
            async execute(args, exec) {
                const { root, author } = owner(exec);
                return store.claim(root, author, text(args.key, 'key', 96), integer(args.ttl_ms ?? 300_000, 'ttl_ms', 1, 86_400_000), text(args.note ?? '', 'note', 240, true), exec.signal);
            },
        }));
        scope.tools.register(defineTool({
            name: 'board_release',
            description: 'Release an unexpired board claim held by your Agent.',
            parameters: { key: { type: 'string', required: true } },
            output: OUTPUT,
            async execute(args, exec) {
                const { root, author } = owner(exec);
                return store.release(root, author, text(args.key, 'key', 96), exec.signal);
            },
        }));
        scope.tools.register(defineTool({
            name: 'board_vote',
            description: 'Cast or replace your Agent’s vote on a proposal in your tree.',
            parameters: {
                proposal_id: { type: 'string', required: true },
                choice: { type: 'string', required: true },
                rationale: { type: 'string' },
            },
            output: OUTPUT,
            async execute(args, exec) {
                const { root, author } = owner(exec);
                return store.vote(root, author, text(args.proposal_id, 'proposal_id', 96), text(args.choice, 'choice', 64), text(args.rationale ?? '', 'rationale', 160, true), exec.signal);
            },
        }));
        scope.tools.register(defineTool({
            name: 'board_tally',
            description: 'Read the counts and leading choice for a proposal in your tree. Set quorum to check how many distinct Agents voted.',
            parameters: { proposal_id: { type: 'string', required: true }, quorum: { type: 'integer' } },
            output: OUTPUT,
            isConcurrencySafe: () => true,
            async execute(args, exec) {
                const { root } = owner(exec);
                return store.tally(root, text(args.proposal_id, 'proposal_id', 96), args.quorum === undefined ? undefined : integer(args.quorum, 'quorum', 1, 32));
            },
        }));
    });
}
//# sourceMappingURL=tools.js.map