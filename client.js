/**
 * Threads workflow, browser half.
 *
 * Registers one Session-header action: a "Threads" control that opens a pinned
 * submenu (portaled to the document body, because the header band clips) listing
 * the main thread and, nested beneath it, the sub threads recorded in Session
 * `subagentCatalog` projections. Rows show live running state and open the
 * thread's conversation through the Workspace navigation service; a continuable
 * thread expands to its own sub threads on demand. A sub thread's menu labels
 * the current conversation as "This thread" and links back to its manager.
 *
 * @module @jackster22/dsh-threads/client
 */

window.__ModuleLoader__.load({
  id: '@jackster22/dsh-threads',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useMemo, useRef, useState } = React

    // The header band clips and masks its content, so the submenu must leave it.
    // react-dom is a platform module; fall back to inline rendering if a
    // deployment omits it rather than failing the slot entry.
    let createPortal
    try {
      const reactDom = require('react-dom')
      createPortal = typeof reactDom?.createPortal === 'function' ? reactDom.createPortal : undefined
    } catch (error) {
      createPortal = undefined
    }

    const NS = 'threads'
    const MENU_WIDTH = 360
    const MENU_MIN_WIDTH = 260

    const DICT_EN = {
      button: 'Threads',
      buttonWithOne: 'Threads, 1 sub thread',
      buttonWithCount: 'Threads, {count} sub threads',
      title: 'Threads',
      mainThread: 'Main thread',
      thisThread: 'This thread',
      managerThread: 'Manager thread',
      managerMeta: 'Open the thread that started this one',
      subThreads: 'Sub threads',
      empty: 'No sub threads yet',
      emptyHint: 'Ask the assistant to start a sub thread in this conversation.',
      hint: 'Sub threads open beside this conversation and report back here.',
      loading: 'Reading sub threads…',
      loadError: 'Sub threads could not be read',
      retry: 'Retry',
      nestedEmpty: 'No further sub threads',
      statusActive: 'Active',
      statusWaiting: 'Waiting',
      statusClosed: 'Closed',
      statusIdle: 'Idle',
      oneShot: 'read-only',
      external: 'external task',
      openThread: 'Open thread {name} in the side panel',
      expand: 'Show sub threads of {name}',
      collapse: 'Hide sub threads of {name}',
      countOne: '1 sub thread',
      count: '{count} sub threads',
    }

    const DICT_ZH = {
      button: '线程',
      buttonWithOne: '线程，1 个子线程',
      buttonWithCount: '线程，{count} 个子线程',
      title: '线程',
      mainThread: '主线程',
      thisThread: '当前线程',
      managerThread: '管理线程',
      managerMeta: '打开创建此线程的线程',
      subThreads: '子线程',
      empty: '暂无子线程',
      emptyHint: '让助手在本对话中开启一个子线程。',
      hint: '子线程会在本对话右侧打开，并向本对话回报。',
      loading: '正在读取子线程…',
      loadError: '无法读取子线程',
      retry: '重试',
      nestedEmpty: '没有更下层的子线程',
      statusActive: '运行中',
      statusWaiting: '等待中',
      statusClosed: '已结束',
      statusIdle: '空闲',
      oneShot: '只读',
      external: '外部任务',
      openThread: '在右侧面板打开线程 {name}',
      expand: '展开 {name} 的子线程',
      collapse: '收起 {name} 的子线程',
      countOne: '1 个子线程',
      count: '{count} 个子线程',
    }

    const STYLE = `
.dsh-threads { display: inline-flex; align-items: center; position: relative; }
.dsh-threads__button {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px; box-sizing: border-box;
  border: 1px solid transparent; border-radius: var(--dsw-radius-sm, 6px);
  background: transparent; color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 1; cursor: pointer;
}
.dsh-threads__button:hover { color: var(--dsw-alias-label-primary); }
.dsh-threads__button[aria-expanded="true"] {
  background: var(--dsw-alias-button-ghost-active-fill, var(--dsw-alias-interactive-bg-hover));
  border-color: var(--dsw-alias-button-ghost-active-border, transparent);
  color: var(--dsw-alias-label-primary);
}
.dsh-threads__button:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.dsh-threads__menu {
  position: fixed; z-index: 100000; box-sizing: border-box; width: ${MENU_WIDTH}px; max-width: calc(100vw - 16px);
  padding: 6px; overflow: auto; outline: none; pointer-events: auto;
  background: var(--dsw-alias-bg-layer-2, var(--dsw-menu-surface-fill, #2b2c31));
  border: 1px solid var(--dsw-elevation-stroke-color, var(--dsw-alias-border-l2));
  border-radius: var(--dsw-radius-lg, 12px);
  box-shadow: var(--dsw-elevation-prominent, var(--dsw-shadow-lv2));
  color: var(--dsw-alias-label-primary);
}
.dsh-threads__header { display: flex; align-items: center; gap: 6px; padding: 4px 8px 6px; }
.dsh-threads__title { font-size: 13px; font-weight: 600; line-height: 18px; }
.dsh-threads__caption {
  margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums;
}
.dsh-threads__heading {
  display: flex; align-items: center; gap: 6px; padding: 8px 8px 2px;
  font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary);
}
.dsh-threads__rowline { display: flex; align-items: flex-start; gap: 2px; }
.dsh-threads__row {
  display: flex; align-items: flex-start; gap: 8px; flex: 1 1 auto; min-width: 0; box-sizing: border-box;
  padding: 6px; border: 0; border-radius: var(--dsw-radius-md, 8px);
  background: transparent; color: inherit; text-align: left; font: inherit; cursor: pointer;
}
.dsh-threads__row:hover:not([aria-disabled="true"]):not([data-current="true"]) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dsh-threads__row:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dsh-threads__row[aria-disabled="true"] { cursor: default; opacity: .65; }
.dsh-threads__row[data-current="true"] { cursor: default; }
.dsh-threads__dot {
  flex: 0 0 auto; width: 8px; height: 8px; margin-top: 5px; border-radius: 50%;
  background: var(--dsw-alias-state-idle-primary, #9aa0a6);
}
.dsh-threads__dot[data-status="active"] { background: var(--dsw-alias-state-success-primary, #2f9e44); }
.dsh-threads__dot[data-status="waiting"] { background: var(--dsw-alias-state-warn-primary, #d98b00); }
.dsh-threads__dot[data-status="closed"] { background: var(--dsw-alias-label-tertiary, #9aa0a6); }
.dsh-threads__dot[data-status="idle"] { background: var(--dsw-alias-state-idle-primary, #9aa0a6); }
.dsh-threads__pill {
  flex: 0 0 auto; align-self: center; margin-left: auto; height: 18px; padding: 0 6px; box-sizing: border-box;
  display: inline-flex; align-items: center; white-space: nowrap;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px;
  font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-secondary);
}
.dsh-threads__pill[data-status="active"] { color: var(--dsw-alias-state-success-primary, #2f9e44); border-color: currentColor; }
.dsh-threads__pill[data-status="waiting"] { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary)); border-color: currentColor; }
.dsh-threads__pill[data-status="closed"] { color: var(--dsw-alias-label-secondary); }
.dsh-threads__pill[data-status="idle"] { color: var(--dsw-alias-label-tertiary); }
.dsh-threads__disclosure {
  flex: 0 0 auto; width: 20px; height: 20px; margin-top: 3px; padding: 0; border: 0; border-radius: 6px;
  display: inline-flex; align-items: center; justify-content: center;
  background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
}
.dsh-threads__disclosure:hover { color: var(--dsw-alias-label-primary); }
.dsh-threads__disclosure:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dsh-threads__disclosure svg { transition: transform 120ms ease; }
.dsh-threads__disclosure[aria-expanded="true"] svg { transform: rotate(90deg); }
.dsh-threads__spacer { flex: 0 0 auto; width: 20px; }
.dsh-threads__arrow { flex: 0 0 auto; margin-top: 4px; color: var(--dsw-alias-label-tertiary); }
.dsh-threads__text { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.dsh-threads__label {
  font-size: 13px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-threads__meta {
  font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dsh-threads__tree {
  display: flex; flex-direction: column; margin: 2px 0 0 13px; padding-left: 12px;
  border-left: 1px solid var(--dsw-alias-border-l2);
}
.dsh-threads__children {
  display: flex; flex-direction: column; margin: 0 0 2px 10px; padding-left: 10px;
  border-left: 1px solid var(--dsw-alias-border-l2);
}
.dsh-threads__empty { padding: 4px 8px 6px; font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
.dsh-threads__empty-hint { padding: 0 8px 2px; font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.dsh-threads__status {
  display: flex; align-items: center; gap: 6px; padding: 4px 8px 6px;
  font-size: 12px; line-height: 17px; color: var(--dsw-alias-label-secondary);
}
.dsh-threads__retry {
  margin-left: auto; padding: 2px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px;
  background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 11px;
  line-height: 15px; cursor: pointer;
}
.dsh-threads__retry:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-threads__retry:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 1px;
}
.dsh-threads__hint {
  padding: 6px 8px 2px; margin-top: 6px; border-top: 1px solid var(--dsw-alias-border-l2);
  font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary);
}
@container (max-width: 460px) {
  .dsh-threads__button-label { display: none; }
}
`

    function ThreadsIcon(props) {
      const size = props.size ?? 15
      return h('svg', {
        viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block', color: 'inherit' },
      },
      h('path', {
        d: 'M8 4.7v3.1M4.6 8h6.8M4.6 8v1.5M11.4 8v1.5',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
      }),
      h('circle', { cx: 8, cy: 2.9, r: 1.7, fill: 'currentColor' }),
      h('circle', { cx: 4.6, cy: 11.6, r: 1.5, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 }),
      h('circle', { cx: 11.4, cy: 11.6, r: 1.5, fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 }))
    }

    function UpArrow() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': 'true', focusable: 'false',
        className: 'dsh-threads__arrow',
      },
      h('path', {
        d: 'M8 12.5V3.8M4.6 7.2 8 3.8l3.4 3.4',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    function Chevron() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': 'true', focusable: 'false',
      },
      h('path', {
        d: 'M6 3.6 10.4 8 6 12.4',
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /** Status keys in the order they are reported to the user. */
    const STATUS_KEYS = {
      active: 'statusActive',
      waiting: 'statusWaiting',
      closed: 'statusClosed',
      idle: 'statusIdle',
    }

    /**
     * Derive a thread's state from the live signals the client actually has:
     * a pending interaction (waiting), an executing turn (active), the latest
     * closed turn's completion (closed), and anything else (idle). An open turn
     * in `subagentTiming` also proves activity when no status baseline exists.
     */
    function useThreadStatus(useSessionStatus, useSessions, entry, id = entry?.id) {
      const waiting = useSessionStatus((state) => {
        if (state === undefined || state === null || typeof state.get !== 'function') return false
        return state.get(id)?.pendingInteraction !== undefined
      })
      const fromStatus = useSessionStatus((state) => {
        if (state === undefined || state === null || typeof state.get !== 'function') return undefined
        return state.get(id)?.running
      })
      const fromSummary = useSessions((state) => state.byId[id]?.running)
      const projectionTiming = useSessions((state) => state.projectionsBySession[id]?.values?.subagentTiming)
      const summaryTiming = useSessions((state) => state.byId[id]?.projectionValues?.subagentTiming)
      const timing = projectionTiming ?? summaryTiming
      const openTurn = timing?.active !== undefined
      const running = fromStatus ?? fromSummary ?? (openTurn ? true : undefined)
      const status = waiting === true
        ? 'waiting'
        : running === true
          ? 'active'
          : timing?.lastTurnCompleted === true
            ? 'closed'
            : 'idle'
      return { status, running: running === true }
    }

    /** Latest durable activity for one thread, used for newest-first ordering. */
    function lastActiveOf(byId, projections, entry) {
      const summary = byId?.[entry.id]
      const timing = projections?.[entry.id]?.values?.subagentTiming
        ?? summary?.projectionValues?.subagentTiming
      return Math.max(
        typeof summary?.updatedAt === 'number' ? summary.updatedAt : 0,
        typeof timing?.active?.through === 'number' ? timing.active.through : 0,
        typeof timing?.active?.since === 'number' ? timing.active.since : 0,
        typeof entry?.createdAt === 'number' ? entry.createdAt : 0,
      )
    }

    /** Newest-first copy of a catalog list; the catalog itself is creation-ordered. */
    function sortByActivity(entries, byId, projections) {
      return [...entries].sort((left, right) =>
        lastActiveOf(byId, projections, right) - lastActiveOf(byId, projections, left))
    }

    /** Compact model label from a Session's durable modelSelection projection. */
    function modelLabelOf(selection) {
      const model = selection?.lastUsed?.model
      if (typeof model !== 'string' || model === '') return undefined
      const slash = model.indexOf('/')
      const bare = slash < 0 ? model : model.slice(slash + 1)
      return bare.endsWith(':free') ? bare.slice(0, -5) : bare
    }

    /** One thread row body; a current row renders as non-interactive text. */
    function ThreadRow(props) {
      const { entry, status, model, title, t, onOpen, current } = props
      const label = entry.label || entry.name || title || entry.id
      const detail = []
      if (entry.name !== undefined) detail.push(entry.name)
      if (current === true && typeof title === 'string' && title !== '') detail.push(title)
      if (model !== undefined) detail.push(model)
      if (entry.mode === 'one-shot') detail.push(t('oneShot'))
      else if (entry.mode === 'external') detail.push(t('external'))
      const statusLabel = t(STATUS_KEYS[status] ?? 'statusIdle')
      const openable = entry.mode !== 'external' && current !== true
      const accessible = openable ? t('openThread', { name: label }) : label
      const children = [
        h('span', {
          key: 'dot',
          className: 'dsh-threads__dot',
          'aria-hidden': 'true',
          'data-status': status,
        }),
        h('span', { key: 'text', className: 'dsh-threads__text' },
          h('span', { className: 'dsh-threads__label' }, label),
          h('span', { className: 'dsh-threads__meta' }, detail.filter(Boolean).join(' \u00b7 '))),
        h('span', {
          key: 'status',
          className: 'dsh-threads__pill',
          'data-status': status,
        }, statusLabel),
      ]
      if (current === true) {
        return h('div', {
          className: 'dsh-threads__row',
          'data-current': 'true',
          'aria-current': 'true',
        }, ...children)
      }
      return h('button', {
        type: 'button',
        className: 'dsh-threads__row',
        'data-dsh-threads-row': openable ? '' : undefined,
        'data-thread-id': entry.id,
        'data-status': status,
        'aria-disabled': openable ? undefined : 'true',
        'aria-label': `${accessible}. ${statusLabel}. ${detail.filter(Boolean).join(', ')}`,
        tabIndex: openable ? 0 : -1,
        title: label,
        onClick: () => { if (openable) onOpen(entry) },
      }, ...children)
    }

    /**
     * One nested thread plus, on demand, its own sub threads.
     * @param props - the child catalog entry, its owning session id, tree level, and menu actions.
     */
    function ThreadBranch(props) {
      const {
        entry, parentSessionId, depth, t,
        useSessions, useSessionStatus, prepareCatalog, onOpen,
      } = props
      const [expanded, setExpanded] = useState(false)
      const thread = useThreadStatus(useSessionStatus, useSessions, entry)
      const title = useSessions((state) => state.byId[entry.id]?.displayTitle)
      const modelSelection = useSessions((state) => state.projectionsBySession[entry.id]?.values?.modelSelection)
      const model = modelLabelOf(modelSelection)
      const projection = useSessions((state) => state.projectionsBySession[entry.id])
      const byId = useSessions((state) => state.byId)
      const projections = useSessions((state) => state.projectionsBySession)
      const childCatalog = projection?.values?.subagentCatalog
      const children = Array.isArray(childCatalog) ? childCatalog : null
      const orderedChildren = useMemo(
        () => (children === null ? null : sortByActivity(children, byId, projections)),
        [children, byId, projections],
      )
      const projectionState = projection?.state ?? 'idle'
      const expandable = entry.mode === 'continuable'
      const label = entry.label || entry.name || title || entry.id

      const toggle = () => {
        if (!expanded) void prepareCatalog(entry.id)
        setExpanded((value) => !value)
      }
      const retry = () => { void prepareCatalog(entry.id) }

      return h('div', {
        'data-dsh-threads-branch': entry.id,
        role: 'treeitem',
        'aria-level': depth,
        'aria-expanded': expandable ? (expanded ? 'true' : 'false') : undefined,
      },
      h('div', { className: 'dsh-threads__rowline' },
        expandable
          ? h('button', {
            type: 'button',
            className: 'dsh-threads__disclosure',
            'aria-expanded': expanded ? 'true' : 'false',
            'aria-label': expanded ? t('collapse', { name: label }) : t('expand', { name: label }),
            onClick: toggle,
          }, h(Chevron))
          : h('span', { className: 'dsh-threads__spacer', 'aria-hidden': 'true' }),
        h(ThreadRow, {
          entry,
          status: thread.status,
          model,
          title,
          t,
          onOpen: (child) => onOpen(child, parentSessionId),
        })),
      expanded
        ? h('div', { className: 'dsh-threads__children', role: 'group' },
          projectionState === 'error'
            ? h('div', { className: 'dsh-threads__status', role: 'alert' },
              h('span', null, t('loadError')),
              h('button', { type: 'button', className: 'dsh-threads__retry', onClick: retry }, t('retry')))
            : orderedChildren === null
              ? h('div', { className: 'dsh-threads__status' }, t('loading'))
              : orderedChildren.length === 0
                ? h('div', { className: 'dsh-threads__status' }, t('nestedEmpty'))
                : orderedChildren.map((child) => h(ThreadBranch, {
                  key: child.id,
                  entry: child,
                  parentSessionId: entry.id,
                  depth: depth + 1,
                  t,
                  useSessions,
                  useSessionStatus,
                  prepareCatalog,
                  onOpen,
                })))
        : null)
    }

    /**
     * Session-header action: trigger plus its pinned Threads submenu.
     * @param props - Session scope props and the registration's inject face.
     */
    function ThreadsAction(props) {
      const {
        sessionId, useSessions, useSessionStatus, useSession, t,
        openThread, openAside, openManager, prepareCatalog,
      } = props
      const [open, setOpen] = useState(false)
      const [position, setPosition] = useState(null)
      const buttonRef = useRef(null)
      const menuRef = useRef(null)
      const menuId = useId()

      const projection = useSessions((state) => state.projectionsBySession[sessionId])
      const catalog = projection?.values?.subagentCatalog
      const entries = useMemo(() => (Array.isArray(catalog) ? catalog : []), [catalog])
      const projectionState = projection?.state ?? 'idle'
      const subagent = useSession((snapshot) => snapshot.subagent)
      const managerId = subagent?.address?.parentSessionId
      const thread = useThreadStatus(useSessionStatus, useSessions, { id: sessionId })
      const mainModelSelection = useSessions((state) => state.projectionsBySession[sessionId]?.values?.modelSelection)
      const mainModel = modelLabelOf(mainModelSelection)
      const byId = useSessions((state) => state.byId)
      const projections = useSessions((state) => state.projectionsBySession)
      const orderedEntries = useMemo(
        () => sortByActivity(entries, byId, projections),
        [entries, byId, projections],
      )
      const title = useSessions((state) => state.byId[sessionId]?.displayTitle)
      const count = entries.length

      const close = useCallback(() => {
        setOpen(false)
        setPosition(null)
      }, [])

      const toggle = useCallback(() => {
        if (open) {
          close()
          return
        }
        const rect = buttonRef.current?.getBoundingClientRect()
        const viewportWidth = typeof window === 'undefined' ? 1024 : window.innerWidth
        const viewportHeight = typeof window === 'undefined' ? 768 : window.innerHeight
        const margin = 8
        const width = Math.max(MENU_MIN_WIDTH, Math.min(MENU_WIDTH, viewportWidth - margin * 2))
        const left = rect === undefined
          ? margin
          : Math.max(margin, Math.min(rect.right - width, viewportWidth - width - margin))
        if (rect === undefined) {
          setPosition({ left, top: margin, width, maxHeight: viewportHeight - margin * 2 })
        } else {
          const spaceBelow = viewportHeight - rect.bottom - margin - 6
          const spaceAbove = rect.top - margin - 6
          const below = spaceBelow >= 220 || spaceBelow >= spaceAbove
          setPosition(below
            ? { left, top: rect.bottom + 6, width, maxHeight: Math.max(96, Math.min(spaceBelow, viewportHeight - margin * 2)) }
            : { left, bottom: viewportHeight - rect.top + 6, width, maxHeight: Math.max(96, Math.min(spaceAbove, viewportHeight - margin * 2)) })
        }
        setOpen(true)
      }, [open, close])

      useEffect(() => {
        if (!open) return undefined
        void prepareCatalog(sessionId)
        const onPointerDown = (event) => {
          const target = event.target
          if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
          close()
        }
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          const insideMenu = menuRef.current?.contains(document.activeElement) === true
          close()
          if (insideMenu) {
            event.preventDefault()
            buttonRef.current?.focus()
          }
        }
        const onResize = () => close()
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('resize', onResize)
        const frame = typeof window.requestAnimationFrame === 'function'
          ? window.requestAnimationFrame(() => menuRef.current?.focus())
          : undefined
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('resize', onResize)
          if (frame !== undefined && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(frame)
          }
        }
      }, [open, sessionId, close])

      const onMenuKeyDown = (event) => {
        const active = document.activeElement
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          const branch = active instanceof Element ? active.closest('[data-dsh-threads-branch]') : null
          const disclosure = branch?.querySelector('.dsh-threads__disclosure')
          if (!disclosure) return
          const isExpanded = disclosure.getAttribute('aria-expanded') === 'true'
          if (event.key === 'ArrowRight' && !isExpanded) {
            event.preventDefault()
            disclosure.click()
          } else if (event.key === 'ArrowLeft' && isExpanded) {
            event.preventDefault()
            disclosure.click()
          }
          return
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
        const rows = Array.from(menuRef.current?.querySelectorAll('[data-dsh-threads-row]:not([aria-disabled="true"])') ?? [])
        if (rows.length === 0) return
        event.preventDefault()
        const current = rows.indexOf(active)
        const nextIndex = event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? rows.length - 1
            : event.key === 'ArrowDown'
              ? Math.min(rows.length - 1, current + 1)
              : Math.max(0, current - 1)
        rows[nextIndex]?.focus()
      }

      const openChild = (entry, parentSessionId) => {
        const address = { parentSessionId, childSessionId: entry.id, mode: entry.mode }
        // Keep the main thread in the centre pane: open the sub thread where the
        // file browser normally lives, and fall back to ordinary navigation
        // only when this composition has no side-panel chat type.
        if (!openAside(address)) openThread(address)
        close()
      }

      const openParent = () => {
        if (managerId === undefined) return
        openManager(managerId)
        close()
      }

      const retry = () => { void prepareCatalog(sessionId) }

      const menuBody = open && position !== null
        ? h('div', {
          className: 'dsh-threads__menu',
          id: menuId,
          ref: menuRef,
          role: 'dialog',
          'aria-label': t('title'),
          tabIndex: -1,
          'data-dsh-threads-menu': '',
          style: position,
          onKeyDown: onMenuKeyDown,
        },
        h('div', { className: 'dsh-threads__header' },
          h('span', { className: 'dsh-threads__title' }, t('title')),
          h('span', { className: 'dsh-threads__caption' },
            count === 0 ? '' : count === 1 ? t('countOne') : t('count', { count }))),
        managerId === undefined
          ? null
          : h('div', { className: 'dsh-threads__rowline', role: 'none' },
            h('span', { className: 'dsh-threads__spacer', 'aria-hidden': 'true' }),
            h('button', {
              type: 'button',
              className: 'dsh-threads__row',
              'data-dsh-threads-row': '',
              'data-dsh-threads-manager': '',
              'aria-label': `${t('managerThread')}. ${t('managerMeta')}`,
              onClick: openParent,
            },
            h(UpArrow),
            h('span', { className: 'dsh-threads__text' },
              h('span', { className: 'dsh-threads__label' }, t('managerThread')),
              h('span', { className: 'dsh-threads__meta' }, t('managerMeta'))))),
        h('div', { className: 'dsh-threads__rowline', role: 'none' },
          h('span', { className: 'dsh-threads__spacer', 'aria-hidden': 'true' }),
          h(ThreadRow, {
            entry: { id: sessionId, mode: 'continuable', label: managerId === undefined ? t('mainThread') : t('thisThread') },
            status: thread.status,
            model: mainModel,
            title,
            t,
            current: true,
            onOpen: () => {},
          })),
        count > 0
          ? h('div', { className: 'dsh-threads__heading' }, h('span', null, t('subThreads')))
          : null,
        count > 0
          ? h('div', { className: 'dsh-threads__tree', role: 'tree', 'aria-label': t('subThreads') },
            orderedEntries.map((entry) => h(ThreadBranch, {
              key: entry.id,
              entry,
              parentSessionId: sessionId,
              depth: 1,
              t,
              useSessions,
              useSessionStatus,
              prepareCatalog,
              onOpen: openChild,
            })))
          : projectionState === 'error'
            ? h('div', { className: 'dsh-threads__status', role: 'alert' },
              h('span', null, t('loadError')),
              h('button', { type: 'button', className: 'dsh-threads__retry', onClick: retry }, t('retry')))
            : h('div', null,
              projectionState === 'loading'
                ? h('div', { className: 'dsh-threads__status' }, t('loading'))
                : h('div', null,
                  h('div', { className: 'dsh-threads__empty' }, t('empty')),
                  h('div', { className: 'dsh-threads__empty-hint' }, t('emptyHint')))),
        h('div', { className: 'dsh-threads__hint' }, t('hint')))
        : null

      const menu = menuBody === null
        ? null
        : createPortal === undefined
          ? menuBody
          : createPortal(menuBody, document.body)

      return h('div', { className: 'dsh-threads', 'data-dsh-threads-root': '' },
        h('style', { 'data-dsh-threads-style': '' }, STYLE),
        h('button', {
          type: 'button',
          ref: buttonRef,
          className: 'dsh-threads__button',
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': open ? menuId : undefined,
          'aria-label': count === 0 ? t('button') : count === 1 ? t('buttonWithOne') : t('buttonWithCount', { count }),
          title: t('button'),
          onClick: toggle,
        },
        h(ThreadsIcon, { size: 15 }),
        h('span', { className: 'dsh-threads__button-label' }, t('button'))),
        menu)
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'uiWorkspace', 'sidebarRight'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: DICT_EN, zh: DICT_ZH }), 'threads: dictionaries')

        const openSession = (target) => {
          try {
            ctx.uiWorkspace.openSession(target)
          } catch (error) {
            ctx.logger?.warn?.('threads: could not open the thread conversation', error)
          }
        }

        const CHAT_ADDRESS_PREFIX = 'dsh-resource://subagentchat/session/'
        const chatAddress = (address) => {
          const query = new URLSearchParams({
            parent: address.parentSessionId,
            mode: address.mode,
          })
          return `${CHAT_ADDRESS_PREFIX}${encodeURIComponent(address.childSessionId)}?${query}`
        }

        // Dock the thread conversation in the right column (the file browser's
        // home) so the main thread stays visible in the centre pane. Returns
        // false when this composition has no side-panel chat type to claim it.
        const openAside = (address) => {
          try {
            ctx.sidebarRight.openResource(chatAddress(address), {
              kind: 'subagentchat',
              preferNewPane: true,
            })
            return true
          } catch (error) {
            ctx.logger?.warn?.('threads: could not open the thread beside the conversation', error)
            return false
          }
        }

        const openManager = (managerId) => {
          let address
          try {
            address = ctx.sessions.subagentAddress(managerId)
          } catch (error) {
            address = undefined
          }
          if (address !== undefined && openAside(address)) return
          openSession(address ?? managerId)
        }

        const prepareCatalog = async (parentSessionId) => {
          try {
            await ctx.sessions.refreshProjections(parentSessionId)
            const state = ctx.sessions.list.getSnapshot()
            const catalog = state.projectionsBySession[parentSessionId]?.values?.subagentCatalog ?? []
            await Promise.all(catalog
              .filter((entry) => entry.mode !== 'external')
              .map((entry) => ctx.sessions.refreshProjections(entry.id).catch(() => undefined)))
          } catch (error) {
            ctx.logger?.warn?.('threads: could not refresh the thread catalog', error)
          }
        }

        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'threads',
          order: 5,
          locale: NS,
          inject: (sessionId) => ({ openThread: openSession, openAside, openManager, prepareCatalog }),
        }, ThreadsAction))
      },
    }
  },
})
