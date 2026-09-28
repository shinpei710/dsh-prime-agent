import z from '@deepseek-ai/schemastery';
export const name = 'prime-agent-tool-restrictions';
export const inject = ['tools'];
export const Config = z.object({
    deny: z.array(z.string().min(1)).min(1),
});
/** Keep each joined Agent's inherited capability mask synchronized with Host tools. */
export function apply(ctx, config) {
    const configured = [...new Set(config.deny)];
    ctx.on('agent/created', ({ agent }) => {
        let activeKey = '';
        let disposeRestriction;
        const reconcile = () => {
            const deny = configured.filter(tool => ctx.tools.get(tool) !== undefined);
            const key = deny.join('\0');
            if (key === activeKey)
                return;
            activeKey = key;
            disposeRestriction?.();
            disposeRestriction = deny.length === 0
                ? undefined
                : agent.ctx.tools.restrict({ deny });
        };
        agent.ctx.effect(() => ctx.effect(() => {
            const offChanged = agent.ctx.on('tools/change', reconcile);
            reconcile();
            return () => {
                offChanged();
                disposeRestriction?.();
            };
        }, 'prime inherited tool restrictions'));
    });
}
//# sourceMappingURL=tool-restrictions.js.map