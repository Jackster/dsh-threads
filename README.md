# Threads — manager and sub threads for DeepSeek Harness

A DeepSeek Harness plugin that turns a conversation into a **thread tree**. The main session acts as the
manager: it opens named sub threads, hands them tasks, answers their questions, and receives their results.
Sub threads report back to the manager and can pause for a decision before continuing.

The UI keeps the **main thread in the centre** and opens the selected **sub thread in the right-hand panel**,
where the file browser normally sits — so you can watch a thread work beside the conversation that started it.

Threads can each run on a **different model**, and threads can open further threads: a strong orchestrator can
delegate to fast "flash" workers, which can delegate their own tooling to cheaper or free models. See
[Model strategy](#model-strategy-strong-orchestrator-fast-workers-cheap-tools).

![Threads control and submenu in the session header](docs/screenshots/threads-menu.png)

*The session-header **Threads** control lists the main thread and its sub threads. Each row shows a live status
(**Active**, **Waiting**, **Closed**, **Idle**) and the list is ordered by most recent activity — the four test
threads here are all Closed, while the main thread is Active.*

![Main thread with a sub thread open in the right-hand panel](docs/screenshots/threads-split.png)

*A sub thread opened beside the main conversation. The conversation area of the main thread is blurred in this
screenshot because it contained a private session; the right-hand pane is unmodified.*

> The screenshots are real captures of the plugin running in the DeepSeek Harness desktop app. The plugin also
> ships a vector illustration, [`docs/preview.svg`](docs/preview.svg), used on its plugin detail page.

## What it adds

### Model tools

| Tool | Who calls it | What it does |
|---|---|---|
| `thread_start` | Manager | Opens a sub thread with a label, an optional name, a self-contained task, and optional `provider` / `model` / `reasoning_effort`. The child starts as its own durable session and is listed in the Threads menu. |
| `thread_post` | Either side | Posts a message between threads. **Omit `thread`** from a sub thread to reach its manager; a manager names a thread (`reviewer`, `reviewer/checker`, or a session id) to steer it, answer a question, or assign follow-up work. |

The plugin also injects a short workflow section into the agent system prompt, and prepends task guidance to
every sub thread, so agents use the loop without extra instruction.

### Choosing a thread's model

Pass `provider` and `model` together to run a thread on a specific model; omit both to inherit the child
defaults. `reasoning_effort` is optional and requires the pair.

```json
{
  "name": "thread_start",
  "arguments": {
    "description": "ERNIE review",
    "name": "ernie",
    "provider": "openroutergta",
    "model": "baidu/ernie-5.5-flash-preview:free",
    "task": "Review the parser change and report risks."
  }
}
```

The route is validated before a thread opens: an unknown provider or model is rejected with a clear tool error
instead of starting a thread that would fail on its first request. Each Threads-menu row shows the thread's
recorded model beneath its name (taken from that session's durable `modelSelection` projection), so a thread
running on ERNIE is distinguishable from one running on the manager's default model. A thread created without
`provider`/`model` shows the inherited child default.

**Every thread can open its own threads, and every `thread_start` chooses its own route.** That makes the model
a per-layer decision rather than a per-session one.

#### Model strategy: strong orchestrator, fast workers, cheap tools

Use the tree as a cost gradient instead of running everything on one model:

| Layer | Typical choice | Why |
|---|---|---|
| **Main thread (orchestrator)** | Your strongest reasoning model | Plans, decomposes work, arbitrates, and integrates results. Its token spend buys the decisions that matter most. |
| **Worker sub threads** | A fast "flash" model, e.g. `deepseek-v4.1-flash` | Good enough for scoped implementation, reading, and review loops, at much lower latency and cost. |
| **Tooling sub threads of threads** | A cheap, fast, or free model, e.g. `baidu/ernie-5.5-flash-preview:free` | Grunt work — inventories, link checks, log triage, repetitive extraction — where throughput matters more than depth. |

Because a sub thread can itself call `thread_start`, the manager can run the expensive model, delegate to flash
workers, and let those workers delegate their own tooling to cheap or free models. Each layer pays only for the
reasoning it actually needs.

![Threads menu with nested threads and their models](docs/screenshots/threads-models.png)

*A three-level mixed-model tree: the main thread at the top, two worker threads running DeepSeek Flash, and
their nested `ERNIE thread` children running `ernie-5.5-flash-preview`. The model is shown beneath each thread's
name and follows the thread into its conversation.*

> The model is fixed when a thread is opened; continuing a thread reuses its recorded route. To run on a
> different model, open a new thread.

### The question/answer loop

- A **running** thread receives a manager message at its next step.
- An **idle** thread is woken by a manager message, so it can finish with a question and still get an answer.
- A thread that needs a decision *before* it can continue posts the question and calls `wait_agent`; the
  manager's `thread_post` reply releases the wait.
- A finished thread's closing answer arrives automatically as a completion notice.

### Status model

Statuses are derived from live session signals (no extra polling and no new session events):

| Status | Meaning | Source |
|---|---|---|
| **Active** | A turn is executing | `running`, or an open turn in `subagentTiming` |
| **Waiting** | The thread needs input/approval | `pendingInteraction` |
| **Closed** | Its latest turn completed normally | `subagentTiming.lastTurnCompleted` |
| **Idle** | Stopped another way (interrupted, failed, no turn yet) | remainder |

Rows are ordered by the latest of the session's `updatedAt`, the open turn's last event time, and the catalog
creation time, so the most recently active thread is always first — at every nesting level.

### The interface

- **Threads control** — session header, next to the preset label and the built-in subagent count.
- **Pinned submenu** — main thread row, "Sub threads" tree, expandable continuable branches, per-row status
  pills, loading/error states with Retry, and a "Manager thread" up-link when you are inside a sub thread.
- **Right-hand panel** — selecting a thread opens its conversation as a side-panel tab titled with the thread
  label. The main thread stays visible, and the side panel's own composer routes follow-ups to that thread.
- Keyboard support: `Escape` closes, arrow keys move between rows, `ArrowLeft`/`ArrowRight` collapse/expand
  branches, focus returns to the trigger.

## Install

From NPM:

```sh
dsh plugin --profile web add @jackster22/dsh-threads
```

Use the desktop profile name instead of `web` when installing into the desktop app:

```sh
dsh plugin --profile desktop add @jackster22/dsh-threads
```

Or install straight from this repository:

```sh
dsh plugin --profile web add github:Jackster/dsh-threads
```

Alternatively, open **Plugins** in DeepSeek Harness, choose **Add plugin**, and select a local checkout of this
folder. There is no build step.

Enable **Threads** if it is not already enabled.

The plugin needs a profile that provides the subagent runtime (`spawn` provider) and the `ui-subagent` client
package for the side-panel chat tab — both are part of the standard desktop and web-app bundles. Without a
side-panel chat type, thread rows fall back to ordinary main-view navigation.

## Usage

Ask the manager to use threads, or call the tools directly:

```text
Open three sub threads: one to review the diff, one to check the tests, one to look for regressions.
```

A sub thread asking for help:

```json
{ "name": "thread_post", "arguments": { "message": "NEED-HELP: two tests fail on Windows; should I fix them or report?" } }
```

The manager answers:

```json
{ "name": "thread_post", "arguments": { "thread": "review-diff", "message": "Fix them if the change is in scope; otherwise report the failures." } }
```

Use `list_agents` to discover thread names and running state from the model side.

## How it fits DSH

- **Host half** (`index.js`) registers the two tools and the workflow prompt section. Tools are plain
  `ToolDefinition` objects so the bundle needs no dependency on Harness internals.
- **Browser half** (`client.js`) registers one entry in `conversation.session.header.actions` and reads the
  standard Session projections (`subagentCatalog`, `subagentTiming`) plus unified UI status. It opens thread
  conversations through `ctx.sidebarRight.openResource` with the built-in `subagentchat` resource type.
- **No new session events** are written: threads are ordinary subagent-tree children, so the durable log stays
  readable by every other Harness feature.
- Threads therefore also appear in the built-in subagent catalog; both controls read the same projection.

## Compatibility & trust

- **Tested target:** DeepSeek Harness 0.2.2-rc.2, desktop profile on Windows; the same package targets the
  `web` profile.
- **Requires:** the standard desktop/web app composition, the subagent runtime with the in-process `spawn`
  provider, and `ui-subagent` for the side-panel thread chats. Without a side-panel chat type, thread rows fall
  back to ordinary main-view navigation.
- **Permissions:** threads are ordinary subagents. A thread inherits the delegation scope fixed when it was
  created and cannot widen it or approve operations from inside the thread; the normal sandbox and approval
  policy still applies to every tool call.
- **External services and data:** the plugin adds no external service, telemetry, or storage. Conversation
  content is sent only to the LLM provider configured for each thread (selected with `provider`/`model`), using
  the credentials already configured in the profile.
- **License:** MIT.

## Limitations

- **One tree, one process.** Correspondence stays inside a single subagent tree; threads cannot message
  unrelated sessions, and the runtime is process-local.
- **Text only.** A sub thread does not share the manager's transcript. Put the context it needs in the task or
  the message.
- **Asynchronous.** Delivery is confirmed when the target accepts the message, not when it acts. A waiting
  thread blocks until the manager replies; the manager replies at its next step.
- **"Waiting" is pending interaction**, such as an approval or a user question. A thread blocked in `wait_agent`
  still shows Active because its turn is genuinely executing; the harness exposes no separate "awaiting manager"
  flag to the browser.
- **Closing-message nuance.** If a thread's last action is a `thread_post`, the completion notice omits its
  closing answer — put the final result in that post, or finish without posting.
- **Local-directory installs are linked.** A copy added with **Add plugin** points at its checkout, so moving or
  deleting that checkout breaks it until it is re-added; installs from NPM are unaffected.

## Development

Edit `client.js` / `index.js`, then toggle the plugin off and on (or restart Harness) to reload.

```powershell
node --check client.js
node --check index.js
python -c "import json; json.load(open('package.json'))"
```

Bundle layout:

```text
dsh-threads/
├─ index.js              # Host: tools + workflow guidance
├─ client.js             # Browser: header control, submenu, side-panel navigation
├─ cordis.patch.yml      # Loader row
├─ locale/{en,zh}.json   # Plugin Manager title/description/detail
├─ docs/
│  ├─ DETAIL.md          # Detail-page image reference
│  ├─ preview.svg        # Vector illustration
│  └─ screenshots/       # Captured UI screenshots used above
├─ icon.svg
└─ package.json
```

## License

MIT — see [LICENSE](LICENSE).
