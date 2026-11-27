/**
 * Threads workflow, Host half.
 *
 * The manager thread opens named sub threads through `thread_start` (a local
 * continuable subagent of the calling session), and any member posts between
 * threads with `thread_post`: a sub thread reaches the manager that opened it,
 * while a manager reaches any thread by name. The browser half renders the
 * session-header Threads submenu from the parent-owned `subagentCatalog`
 * projection, so no extra session events are written here.
 *
 * Tools are registered as plain ToolDefinition objects (supported JSON Schema)
 * because a profile-installed bundle resolves only its own package graph; the
 * model-facing services arrive through Cordis injection.
 *
 * @module @jackster22/dsh-threads
 */

export const name = 'threads'
export const inject = ['tools', 'subagents', 'systemPrompt']

/** The in-process provider that owns continuable local children. */
const LOCAL_PROVIDER = 'spawn'

/** Wrap model text in one text content block. */
function textBlock(text) {
  return [{ type: 'text', text }]
}

/** Report a model-facing argument error with one clear sentence. */
function argumentError(toolName, message) {
  return new Error(`${toolName}: ${message}`)
}

/** Read one required string argument, rejecting missing or blank values. */
function requiredText(toolName, args, key) {
  const value = args?.[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw argumentError(toolName, `the "${key}" argument must be a non-empty string`)
  }
  return value
}

/** Read one optional string argument. */
function optionalText(toolName, args, key) {
  const value = args?.[key]
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.trim() === '') {
    throw argumentError(toolName, `the "${key}" argument must be a non-empty string when provided`)
  }
  return value
}

/**
 * Resolve the thread a post targets. A bare name is tried first as the
 * caller's own child, so a nested manager can address the names its Threads
 * menu shows; otherwise the name is resolved from the tree root.
 * @param ctx - Host context carrying the subagent runtime.
 * @param sender - exact live calling Agent.
 * @param requested - the model-supplied thread reference, or undefined for its manager.
 * @param names - the caller's own and creator names.
 * @param signal - cancellation forwarded to catalog reads.
 * @returns the target Session id.
 */
async function resolveThreadTarget(ctx, sender, requested, names, signal) {
  if (requested !== undefined && !requested.includes('/') && names.self !== 'lead') {
    try {
      return await ctx.subagents.resolveName(sender, `${names.self}/${requested}`, signal)
    } catch (error) {
      if (!error || error.code !== 'AGENT_NAME_NOT_FOUND') throw error
    }
  }
  return ctx.subagents.resolveName(sender, requested ?? names.parent, signal)
}

/** Prefix prepended to every sub thread's task. */
const THREAD_GUIDANCE = [
  'You are a sub thread opened by a manager thread in DeepSeek Harness.',
  'The manager assigns your task and can answer questions while you work.',
  'When you have a finding, question, or status the manager needs before you finish, call',
  '`thread_post({ message: "..." })`; the message reaches the manager thread directly.',
  'If you need a decision before you can continue, post a clear question and then call `wait_agent`',
  'to pause for the answer. A manager message also starts a new turn when you are idle, so you can',
  'finish with a question instead of waiting.',
  'Your closing answer also reaches the manager. If your last action is a `thread_post`, the completion',
  'notice omits that closing answer, so put the result and its evidence in that final message; otherwise',
  'put them in your closing answer.',
  '',
  'Task:',
].join('\n')

const THREAD_START_DESCRIPTION = [
  'Open a sub thread: start a named delegated agent session that appears under this conversation in the Threads menu.',
  'The thread receives the task as its own conversation, works independently, and can post messages back with `thread_post`.',
  'Pass `provider` and `model` together to run the thread on a specific model; omit them to inherit the child defaults.',
  'Returns the thread name immediately; if you are still online when it finishes, its closing answer arrives as a notice.',
  'Start independent threads together in one assistant message and keep working while they run.',
].join(' ')

const THREAD_POST_DESCRIPTION = [
  'Post a message between threads.',
  'From a sub thread, omit `thread` to message the manager thread that opened it.',
  'From a manager thread, name a thread to steer it or answer its question.',
  'The target receives the message at its next step, or starts a new turn when idle; delivery is confirmed as soon as the target accepts it.',
  'Use `list_agents` to discover thread names.',
].join(' ')

/**
 * Register the Threads tools and their workflow guidance.
 * @param {object} ctx - Host context carrying the tool registry, subagent
 *   runtime, and prompt assembly.
 */
export function apply(ctx) {
  const threadStart = {
    name: 'thread_start',
    description: THREAD_START_DESCRIPTION,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['description', 'task'],
      properties: {
        description: {
          type: 'string',
          description: 'A short (3-5 word) label for the sub thread, shown in the Threads menu. '
            + "Use the language of the user's current request.",
        },
        task: {
          type: 'string',
          description: 'The complete, self-contained task for the sub thread. It does not share this conversation, '
            + 'so include everything it needs, and state what it must report back.',
        },
        name: {
          type: 'string',
          description: 'Optional short name for the thread, unique among the threads you open: lower-case letters, digits, '
            + 'and hyphens, starting with a letter, at most 32 characters. Omitted names are chosen by the runtime '
            + '(agent-1, agent-2, and so on).',
        },
        provider: {
          type: 'string',
          description: 'Optional LLM provider id for this thread, such as the provider shown in the model menu; '
            + 'requires `model`. Omit to use the child defaults.',
        },
        model: {
          type: 'string',
          description: 'Optional model id within `provider`; requires `provider`. Omit to use the child defaults.',
        },
        reasoning_effort: {
          type: 'string',
          description: 'Optional reasoning effort id for the selected model; requires `provider` and `model`. '
            + 'Omit to use the model default.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['thread', 'threadId'],
        properties: {
          thread: { type: 'string' },
          threadId: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `opened thread ${value.thread}` }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const parent = exec.agent
      if (!parent) {
        throw argumentError('thread_start', 'this tool requires a calling agent')
      }
      const description = requiredText('thread_start', args, 'description')
      const task = requiredText('thread_start', args, 'task')
      const threadName = optionalText('thread_start', args, 'name')
      const providerId = optionalText('thread_start', args, 'provider')
      const modelId = optionalText('thread_start', args, 'model')
      const reasoningEffort = optionalText('thread_start', args, 'reasoning_effort')
      if ((providerId === undefined) !== (modelId === undefined)) {
        throw argumentError('thread_start', '`provider` and `model` must be given together')
      }
      if (reasoningEffort !== undefined && modelId === undefined) {
        throw argumentError('thread_start', '`reasoning_effort` requires `provider` and `model`')
      }
      const subagentProvider = ctx.subagents.getProvider(LOCAL_PROVIDER)
      if (subagentProvider === undefined) {
        throw argumentError(
          'thread_start',
          `the local subagent provider "${LOCAL_PROVIDER}" is not mounted in this Harness profile`,
        )
      }
      if (modelId !== undefined && subagentProvider.capabilities?.agentOptions !== true) {
        throw argumentError(
          'thread_start',
          `the "${LOCAL_PROVIDER}" provider does not support choosing a child model`,
        )
      }
      if (modelId !== undefined) {
        // Fail fast instead of opening a thread that would fail on its first request.
        const llm = ctx.get('llm')
        if (llm === undefined) {
          throw argumentError(
            'thread_start',
            'cannot validate the selected model because the `llm` service is unavailable',
          )
        }
        const providers = llm.listProviders()
        if (!providers.some((candidate) => candidate.id === providerId)) {
          const available = providers.map((candidate) => candidate.id).join(', ')
          throw argumentError(
            'thread_start',
            `unknown LLM provider ${JSON.stringify(providerId)}`
              + (available === '' ? '' : `; available providers: ${available}`),
          )
        }
        try {
          await llm.resolveModelInfo(providerId, modelId, exec.signal)
        } catch (error) {
          throw argumentError(
            'thread_start',
            `model ${JSON.stringify(modelId)} is not available on provider ${JSON.stringify(providerId)}: `
              + `${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }
      const agentOptions = modelId === undefined
        ? undefined
        : {
          provider: providerId,
          model: modelId,
          ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
        }
      const started = await ctx.subagents.startActivation({
        provider: LOCAL_PROVIDER,
        label: description,
        ...(threadName === undefined ? {} : { name: threadName }),
        ...(agentOptions === undefined ? {} : { agentOptions }),
        prompt: textBlock(`${THREAD_GUIDANCE}\n${task}`),
        parent,
        signal: exec.signal,
        delivery: 'parent',
      })
      return { thread: started.name, threadId: started.childId }
    },
  }

  const threadPost = {
    name: 'thread_post',
    description: THREAD_POST_DESCRIPTION,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['message'],
      properties: {
        message: {
          type: 'string',
          description: 'The message to deliver to the other thread.',
        },
        thread: {
          type: 'string',
          description: 'Optional thread to post to: a bare name such as `reviewer` (resolved as one of your own threads '
            + 'first, then from the tree root), a full path such as `reviewer/checker`, or a session id. '
            + 'Omit from a sub thread to post to its manager.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['to', 'messageId'],
        properties: {
          to: { type: 'string' },
          messageId: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `posted to thread ${value.to}` }],
    },
    async execute(args, exec) {
      const sender = exec.agent
      if (!sender) {
        throw argumentError('thread_post', 'this tool requires a calling agent')
      }
      const message = requiredText('thread_post', args, 'message')
      const requested = optionalText('thread_post', args, 'thread')
      const names = ctx.subagents.namesOf(sender)
      const target = requested ?? names.parent
      if (target === undefined) {
        throw argumentError(
          'thread_post',
          'this is a main thread, so no manager thread exists to post to; '
          + 'name the sub thread to post to with the `thread` parameter',
        )
      }
      const targetId = await resolveThreadTarget(ctx, sender, requested, names, exec.signal)
      const messageId = await ctx.subagents.sendMessage(sender, targetId, textBlock(message), { signal: exec.signal })
      return { to: target, messageId }
    },
  }

  ctx.effect(() => {
    const disposers = [ctx.tools.register(threadStart), ctx.tools.register(threadPost)]
    return () => {
      for (const dispose of disposers.reverse()) dispose()
    }
  }, 'threads: tools')

  ctx.systemPrompt.context({
    name: 'threads:workflow',
    order: ctx.systemPrompt.getContextOrder('SUBAGENT_DELEGATION'),
    interpolate: false,
    text: (context) => {
      if (context.agent === undefined) return ''
      if (ctx.tools.get('thread_start', context.scope) !== threadStart) return ''
      return 'Threads workflow: `thread_start` opens a named sub thread — a separate agent session listed under this '
        + 'conversation in the Threads menu of the session header. A sub thread reports back with `thread_post` '
        + '(omit `thread`) and can be steered by naming it. When a sub thread asks for help, answer it with '
        + '`thread_post` naming that thread; the reply reaches its next step or wakes it, so keep the loop going '
        + 'until the work is settled. Start independent threads together in one assistant message and continue useful '
        + 'work while they run. When only their results remain, end your turn instead of polling: the next notice '
        + 'starts a new turn.'
    },
  })
}
