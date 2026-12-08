var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { ToolCallId } from '@deepseek-ai/dsh-llm';
import { scopeChainOf, scopeOf } from '@deepseek-ai/dsh-scope';
import { defineTool, validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';
import { ToolExecutionPipeline } from '@deepseek-ai/dsh-tools/pipeline';
const MAX_BATCH = 32;
const MAX_CONCURRENCY = 8;
const MAX_WAIT_MS = 3_600_000;
const render = (_args, value) => [{ type: 'text', text: JSON.stringify(value) }];
function liveOwner(ctx, exec) {
    exec.signal.throwIfAborted();
    const agent = exec.agent;
    if (agent === undefined || ctx.agents.get(agent.id) !== agent)
        throw new Error('Agent orchestration requires the live calling Agent.');
    return agent;
}
function directCatalog(ctx, owner, signal) {
    return ctx.sessionQuery.observeSession(owner.id, { signal });
}
function namesFor(entry) {
    return 'name' in entry ? entry.name ?? entry.id : entry.id;
}
const spawnSpec = {
    type: 'object', additionalProperties: false,
    properties: {
        name: { type: 'string', required: true },
        prompt: { type: 'string', required: true },
        description: { type: 'string' },
        cwd: { type: 'string' },
        agent_preset: { type: 'string' },
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoning_effort: { type: 'string' },
    },
};
function registerSpawnMany(ctx) {
    ctx.tools.register(defineTool({
        name: 'subagent_spawn_many',
        description: 'Start up to 32 named independent children through the active DSH delegation tool. Default max_concurrency is 8 (range 1–8). Check results in input order for started, failed, and skipped entries. After a failure, already admitted children continue.',
        parameters: {
            specs: { type: 'array', required: true, items: spawnSpec },
            max_concurrency: { type: 'integer' },
        },
        output: {
            schema: {
                type: 'array',
                items: {
                    type: 'object', additionalProperties: false,
                    properties: {
                        name: { type: 'string', required: true },
                        status: { type: 'string', required: true, enum: ['started', 'failed', 'skipped'] },
                        activation: {
                            type: 'object', additionalProperties: false,
                            properties: { kind: { type: 'string', const: 'activation', required: true }, name: { type: 'string', required: true } },
                        },
                        error: { type: 'string' },
                    },
                },
            },
            render,
        },
        async execute({ specs, max_concurrency: maxConcurrency = MAX_CONCURRENCY }, exec) {
            const env_1 = { stack: [], error: void 0, hasError: false };
            try {
                if (maxConcurrency < 1 || maxConcurrency > MAX_CONCURRENCY)
                    throw new Error('max_concurrency must be an integer from 1 through 8.');
                if (specs.length > MAX_BATCH)
                    throw new Error('spawn_many accepts at most 32 specs.');
                if (specs.length === 0)
                    return [];
                const owner = liveOwner(ctx, exec);
                const names = ['subagent', 'subagent_fork'];
                const tool = names.map(name => ctx.tools.get(name, owner, exec.toolSet)).find(candidate => candidate !== undefined);
                if (tool === undefined)
                    throw new Error('spawn_many requires the subagent or subagent_fork capability.');
                const schema = tool.parameters;
                const catalog = __addDisposableResource(env_1, await directCatalog(ctx, owner, exec.signal), false);
                const children = catalog.projections?.values.subagentCatalog;
                if (children === undefined)
                    throw new Error('The DSH subagent catalog is unavailable.');
                const namesInUse = new Set(children.map(namesFor));
                const requests = specs.map(spec => {
                    const { name, prompt, description = name } = spec;
                    if (!/^[a-z][a-z0-9-]{0,31}$/u.test(name) || name === 'lead')
                        throw new Error(`Invalid subagent name ${JSON.stringify(name)}.`);
                    if (namesInUse.has(name))
                        throw new Error(`Duplicate subagent name ${JSON.stringify(name)}.`);
                    namesInUse.add(name);
                    if (prompt.trim().length === 0 || description.trim().length === 0)
                        throw new Error(`${name} requires a non-empty prompt and description.`);
                    const request = { ...spec, description };
                    const unknownKeys = Object.keys(request).filter(key => !Object.hasOwn(tool.parameters.properties, key));
                    const violations = validateJsonSchemaValue(schema, request, '');
                    if (unknownKeys.length > 0 || violations.length > 0) {
                        throw new Error(`Invalid delegation options for ${name}: ${[...unknownKeys.map(key => `unavailable option ${key}`), ...violations].join(', ')}.`);
                    }
                    if ((spec.provider === undefined) !== (spec.model === undefined)
                        || (spec.reasoning_effort !== undefined && spec.provider === undefined)) {
                        throw new Error(`${name} requires provider and model together before setting reasoning_effort.`);
                    }
                    return request;
                });
                const pipeline = new ToolExecutionPipeline(ctx);
                const results = requests.map(({ name }) => ({ name, status: 'skipped' }));
                let next = 0;
                let failed = false;
                async function startWorker() {
                    while (!failed && !exec.signal.aborted && next < requests.length) {
                        const index = next++;
                        const request = requests[index];
                        const { name } = request;
                        try {
                            const prepared = await pipeline.prepare({
                                callId: ToolCallId(`${exec.callId}:spawn_many:${index + 1}`),
                                rootCallId: exec.rootCallId,
                                name: tool.name,
                                arguments: request,
                                agent: owner,
                                parent: exec.token,
                                ...(exec.toolSet === undefined ? {} : { toolSet: exec.toolSet }),
                                signal: exec.signal,
                            });
                            const outcome = prepared.kind === 'dispatch' ? await pipeline.dispatch(prepared.exec) : prepared;
                            const result = await pipeline.complete(prepared.exec, outcome);
                            for (const context of result.additionalContexts ?? [])
                                exec.deferContext(context);
                            if (result.isError)
                                throw new Error(result.error.message);
                            if (result.concludesTurn)
                                exec.concludeTurn();
                            const activation = result.value;
                            if (typeof activation !== 'object' || activation === null || Array.isArray(activation)
                                || activation.kind !== 'activation' || typeof activation.name !== 'string') {
                                throw new Error('Delegation returned an invalid activation handle.');
                            }
                            results[index] = { name, status: 'started', activation: { kind: 'activation', name: activation.name } };
                        }
                        catch (error) {
                            failed = true;
                            results[index] = { name, status: 'failed', error: error instanceof Error ? error.message : String(error) };
                        }
                    }
                }
                await Promise.all(Array.from({ length: Math.min(maxConcurrency, requests.length) }, startWorker));
                exec.signal.throwIfAborted();
                return results;
            }
            catch (e_1) {
                env_1.error = e_1;
                env_1.hasError = true;
            }
            finally {
                __disposeResources(env_1);
            }
        },
    }));
}
function outputText(blocks) {
    return blocks.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n');
}
function registerCollect(ctx) {
    const owners = new WeakMap();
    const lifetime = new AbortController();
    const scope = scopeOf(ctx);
    function stateFor(owner) {
        let state = owners.get(owner);
        if (state === undefined) {
            state = { activations: new Map(), waiters: new Set() };
            owners.set(owner, state);
        }
        return state;
    }
    function record(info) {
        const owner = ctx.agents.get(info.parentSessionId);
        if (owner === undefined || (scope !== undefined && !scopeChainOf(owner).includes(scope)))
            return;
        const state = stateFor(owner);
        const current = state.activations.get(info.id);
        if (info.status === 'settled' && current !== undefined && current.runId !== info.runId)
            return;
        state.activations.set(info.id, info);
        for (const notify of state.waiters)
            notify();
    }
    // DSH dispatches lifecycle events at the tree root, including for parents
    // belonging to a different preset than that root.
    ctx.effect(() => {
        const offStart = ctx.root.on('subagent/start', info => { record({ ...info, status: 'running' }); });
        const offEnd = ctx.root.on('subagent/end', info => { record({ ...info, status: 'settled' }); });
        return () => {
            offStart();
            offEnd();
            lifetime.abort(new Error('Prime agent collection was unloaded.'));
        };
    });
    ctx.tools.register(defineTool({
        name: 'subagent_collect',
        description: 'Read direct child results in requested order by name, Session ID or activation handle. Omit targets or pass [] for all direct children. Default timeout_ms 0 takes a snapshot. Set a positive timeout to wait for all selected children, or for at least one selected settlement with wait_any. Timeouts return the current results.',
        parameters: {
            targets: {
                oneOf: [
                    { type: 'string' },
                    { type: 'object', additionalProperties: true, properties: { name: { type: 'string', required: true } } },
                    { type: 'array', items: { oneOf: [{ type: 'string' }, { type: 'object', additionalProperties: true, properties: { name: { type: 'string', required: true } } }] } },
                ],
            },
            timeout_ms: { type: 'integer' },
            wait_any: { type: 'boolean' },
        },
        output: {
            schema: {
                type: 'array',
                items: {
                    type: 'object', additionalProperties: false,
                    properties: {
                        name: { type: 'string', required: true },
                        id: { type: 'string', required: true },
                        status: { type: 'string', required: true, enum: ['running', 'settled', 'unavailable'] },
                        stop_reason: { type: 'string' },
                        output: { type: 'string' },
                        notice: { type: 'string' },
                    },
                },
            },
            render,
        },
        async execute({ targets = [], timeout_ms: timeoutMs = 0, wait_any: waitAny = false }, exec) {
            const env_2 = { stack: [], error: void 0, hasError: false };
            try {
                if (timeoutMs < 0 || timeoutMs > MAX_WAIT_MS)
                    throw new Error('timeout_ms must be between 0 and 3600000.');
                const owner = liveOwner(ctx, exec);
                const parentName = ctx.subagents.namesOf(owner).self;
                const fullName = (child) => {
                    if (!('name' in child) || child.name === undefined || parentName === owner.id)
                        return child.id;
                    return parentName === 'lead' ? child.name : `${parentName}/${child.name}`;
                };
                const state = stateFor(owner);
                const signal = AbortSignal.any([exec.signal, lifetime.signal]);
                const deadline = performance.now() + timeoutMs;
                const catalog = __addDisposableResource(env_2, await directCatalog(ctx, owner, signal), false);
                const children = catalog.projections?.values.subagentCatalog;
                if (children === undefined)
                    throw new Error('The DSH subagent catalog is unavailable.');
                const requested = (Array.isArray(targets) ? targets : [targets]).map(target => typeof target === 'string' ? target : target.name);
                const byTarget = new Map();
                for (const child of children) {
                    byTarget.set(child.id, child);
                    byTarget.set(namesFor(child), child);
                    byTarget.set(fullName(child), child);
                }
                const selected = requested.length === 0 ? children : [...new Set(requested.map(target => {
                        const child = byTarget.get(target);
                        if (child === undefined)
                            throw new Error(`Unknown direct child ${JSON.stringify(target)}.`);
                        return child;
                    }))];
                const selectedIds = new Set(selected.map(child => child.id));
                const notices = new Map();
                function recordNotice(message) {
                    const source = message.source;
                    if (source?.kind === 'subagent-settled' && selectedIds.has(source.senderSessionId) && source.stopReason !== undefined) {
                        notices.set(source.senderSessionId, { stopReason: source.stopReason, text: outputText(message.content) });
                    }
                }
                if (selected.some(child => !state.activations.has(child.id))) {
                    for (let index = catalog.events.length - 1; index >= catalog.inheritedEventCount; index--) {
                        const event = catalog.events[index];
                        if (event?.type === 'user/message' && event.data.source?.kind === 'subagent-settled'
                            && !notices.has(event.data.source.senderSessionId))
                            recordNotice(event.data);
                    }
                }
                function snapshot() {
                    for (const message of [...owner.inbox.nextStep, ...owner.inbox.nextTurn])
                        recordNotice(message);
                    return selected.map(child => {
                        const row = { name: fullName(child), id: child.id };
                        const activation = state.activations.get(child.id);
                        if (activation?.status === 'settled') {
                            return { ...row, status: 'settled', stop_reason: activation.stopReason, output: outputText(activation.lastAssistantMessage ?? []) };
                        }
                        if (activation?.status === 'running' || ctx.sessions.get(child.id) !== undefined)
                            return { ...row, status: 'running' };
                        const notice = notices.get(child.id);
                        if (notice !== undefined)
                            return { ...row, status: 'settled', stop_reason: notice.stopReason, notice: notice.text };
                        return { ...row, status: 'unavailable' };
                    });
                }
                return await new Promise((resolve, reject) => {
                    const cleanup = () => {
                        clearTimeout(timer);
                        state.waiters.delete(check);
                        offDisposed();
                        signal.removeEventListener('abort', onAbort);
                    };
                    const finish = (rows) => { cleanup(); resolve(rows); };
                    const onAbort = () => { cleanup(); reject(signal.reason); };
                    const check = () => {
                        if (signal.aborted) {
                            onAbort();
                            return;
                        }
                        const rows = snapshot();
                        if (!rows.some(row => row.status === 'running') || (waitAny && rows.some(row => row.status === 'settled'))
                            || performance.now() >= deadline)
                            finish(rows);
                    };
                    const offDisposed = ctx.on('agent/disposed', ({ agent }) => {
                        if (agent !== owner)
                            return;
                        cleanup();
                        reject(new Error('The calling Agent was disposed during collection.'));
                    });
                    const timer = setTimeout(() => { finish(snapshot()); }, Math.max(0, deadline - performance.now()));
                    state.waiters.add(check);
                    signal.addEventListener('abort', onAbort, { once: true });
                    check();
                });
            }
            catch (e_2) {
                env_2.error = e_2;
                env_2.hasError = true;
            }
            finally {
                __disposeResources(env_2);
            }
        },
    }));
}
/** Install orchestration on deployments with the host services that own children. */
export function registerAgentOrchestration(ctx) {
    ctx.inject(['subagents', 'sessionQuery', 'agents', 'sessions'], (scope) => {
        registerSpawnMany(scope);
        registerCollect(scope);
    });
}
//# sourceMappingURL=tools.js.map