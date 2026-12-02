// dsh-toolbox hub：由 scripts/build-client.mjs 原样嵌入生成的 client/client.js，
// 作为 window.__ModuleLoader__.load({ id: '<包名>', factory }) 的函数体运行；id 由构建脚本按 package.json 的 name 替换。
//
// 它做三件事：
//   1. 用一层 ctx 门面调用三个内置前端的 apply，截获它们各自的 main / sidebar.panellist
//      注册（保留其组件与注入面），其余注册原样透传，因此市场设置页、插件页签、
//      安装提示与技能管理设置页都还在。
//   2. 用一个三页签面板取代三个入口，页签顺序：市场 → 技能管理 → MCP。
//   3. 注册唯一的 sidebar.panellist 行与 main 页；另外为旧 key 注册别名页，避免深链失效。

var React = require('react')
var h = React.createElement

reportEntry()

function reportEntry() {
  try {
    report('hub:enter', { loader: typeof window.__ModuleLoader__, boot: typeof window.__DSH_BOOT__, slots: typeof window.__DSH_MODULES__ })
  } catch (error) {
    void error
  }
}

// 诊断：把客户端启动阶段投到同源 /dsh-toolbox/report，Host 侧落盘成日志。
// 界面出问题时这一条链路比 DevTools 便宜得多。
function report(phase, detail) {
  try {
    if (typeof fetch !== 'function') return
    var payload = JSON.stringify({
      phase: phase,
      at: Date.now(),
      href: typeof location === 'undefined' ? null : location.href,
      detail: detail === undefined ? null : detail,
    })
    fetch('/dsh-toolbox/report?data=' + encodeURIComponent(payload), { cache: 'no-store' }).catch(function () {})
  } catch (error) {
    void error
  }
}

function describe(error) {
  if (error === undefined || error === null) return null
  return {
    name: String(error.name || 'Error'),
    message: String(error.message || error),
    stack: String(error.stack || '').slice(0, 1500),
  }
}

var NS = 'dsh-toolbox'
var STORAGE_KEY = 'dsh-toolbox:tab'
var TABS = ['market', 'skills', 'mcp']
// 旧入口的 main key → 直达页签，保证既有深链与命令仍然打开对应页。
var ALIAS_KEYS = { 'dsh-market': 'market', 'skills-manager': 'skills', 'skill-mcp': 'mcp' }

var DICTS = {
  zh: {
    nav: '扩展',
    'tab.market': '插件市场',
    'tab.skills': '技能管理',
    'tab.mcp': 'MCP',
    back: '返回会话',
    loading: '正在加载…',
    'error.title': '此页签加载失败',
    'error.market': '市场界面没有成功载入。',
    'error.skills': '技能管理界面没有成功载入。',
    'error.mcp': 'MCP 界面没有成功载入。',
    skew: '内置前端为 {built}，已安装 {installed}。点击自动重建并刷新。',
    sync: '同步中…',
    'sync.failed': '重建失败，查看 dsh-toolbox-report.log',
  },
  en: {
    nav: 'Extensions',
    'tab.market': 'Market',
    'tab.skills': 'Skills',
    'tab.mcp': 'MCP',
    back: 'Back to chat',
    loading: 'Loading…',
    'error.title': 'This tab failed to load',
    'error.market': 'The market UI did not load.',
    'error.skills': 'The skills manager UI did not load.',
    'error.mcp': 'The MCP UI did not load.',
    skew: 'Bundled UI is {built}, installed is {installed}. Click to rebuild and reload.',
    sync: 'Syncing…',
    'sync.failed': 'Rebuild failed — see dsh-toolbox-report.log',
  },
}

var CSS = [
  '.dsh-toolbox{display:flex;flex-direction:column;height:100%;min-height:0;width:100%}',
  // 页头参照「自动化任务」：大标题一行，下面是 pill 页签，整体与内容列同宽居中。
  '.dsh-toolbox__head{display:flex;flex-direction:column;gap:20px;flex:0 0 auto;width:100%;max-width:1200px;margin:0 auto;box-sizing:border-box;padding:calc(26px + var(--dsh-frame-top-clearance,0px)) clamp(22px,3.4vw,44px) 4px}',

  '.dsh-toolbox__heading{display:flex;align-items:center;gap:16px;min-width:0}',
  '.dsh-toolbox__title{font-size:20px;font-weight:500;line-height:28px;margin:0;white-space:nowrap}',
  '.dsh-toolbox__tabs{display:flex;align-items:center;gap:10px}',
  '.dsh-toolbox__tab{appearance:none;-webkit-appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-size:13px;line-height:1;height:28px;padding:0 12px;border-radius:14px;cursor:pointer;opacity:.62;transition:opacity .12s ease,background-color .12s ease}',
  '.dsh-toolbox__tab:hover{opacity:.92;background:var(--dsh-fill-subtle,rgba(127,127,127,.12))}',
  '.dsh-toolbox__tab[aria-selected="true"]{opacity:1;background:var(--dsh-fill-subtle,rgba(127,127,127,.16))}',
  '.dsh-toolbox__tab:focus-visible{outline:2px solid var(--dsh-focus-ring,#3b82f6);outline-offset:1px}',
  '.dsh-toolbox__spacer{flex:1 1 auto}',
  '.dsh-toolbox__skew{appearance:none;-webkit-appearance:none;border:0;font:inherit;font-size:12px;line-height:1;color:#b45309;background:rgba(180,83,9,.12);border-radius:999px;padding:5px 9px;cursor:pointer;white-space:nowrap}',
  '.dsh-toolbox__skew:hover{background:rgba(180,83,9,.2)}',
  '.dsh-toolbox__skew[data-state="syncing"]{cursor:progress;opacity:.7}',
  '.dsh-toolbox__skew[data-state="failed"]{color:#b91c1c;background:rgba(185,28,28,.12);cursor:help}',
  '.dsh-toolbox__back{appearance:none;-webkit-appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;padding:6px 9px;border-radius:8px;cursor:pointer;opacity:.7;white-space:nowrap}',
  '.dsh-toolbox__back:hover{opacity:1;background:var(--dsh-fill-subtle,rgba(127,127,127,.12))}',
  '.dsh-toolbox__body{position:relative;flex:1 1 auto;min-height:0}',
  '.dsh-toolbox__pane{height:100%;min-height:0}',
  // 上下留白与页内边距参考「自动化任务」页：顶部 ~28px、底部 48px、两侧 clamp(22–44px)。
  '.dsh-toolbox__pane--fill{display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;padding:clamp(18px,2.4vw,28px) clamp(22px,3.4vw,44px) clamp(24px,3.2vw,40px)}',
  '.dsh-toolbox__pane--scroll{overflow:auto;box-sizing:border-box;scrollbar-gutter:stable both-edges;padding:clamp(20px,2.6vw,30px) clamp(22px,3.4vw,44px) 48px}',
  '.dsh-toolbox__pane--market,.dsh-toolbox__pane--skills,.dsh-toolbox__pane--mcp{max-width:1200px;width:100%;margin:0 auto}',
  // MCP 面板内容较少，1200 宽会显得空，单独收窄到 960 并保持居中（页头宽度仍固定 1200，不跟着晃）。
  '.dsh-toolbox__pane--mcp{max-width:960px}',
  '.dsh-toolbox__error{padding:18px 20px;font-size:13px;line-height:1.6}',
  '.dsh-toolbox__error strong{display:block;margin-bottom:6px}',
  '.dsh-toolbox__error pre{margin:0;white-space:pre-wrap;word-break:break-word;opacity:.75;font-size:12px}',
  '.dsh-toolbox__pending{padding:18px 20px;font-size:13px;opacity:.66}',
].join('\n')

function warn(message, error) {
  try {
    console.warn('[dsh-toolbox] ' + message, error)
  } catch (failure) {
    /* 控制台不可用时保持静默 */
  }
}

function format(text, values) {
  return String(text).replace(/\{(\w+)\}/g, function (match, key) {
    var value = values && values[key]
    return value === undefined || value === null ? match : String(value)
  })
}

function faceOf(options) {
  if (!options || typeof options.inject !== 'function') return undefined
  try {
    return options.inject()
  } catch (error) {
    warn('注入面初始化失败', error)
    return undefined
  }
}

/**
 * 只截获布局槽位（main / sidebar.panellist），其余访问全部转发给真实 ctx。
 */
function facadeFor(ctx, swallow) {
  var realSlots = ctx.slots
  var slots = new Proxy(
    {},
    {
      get: function (target, property) {
        if (property === 'inject') {
          return function (name, callback) {
            if (name === 'main' || name === 'sidebar.panellist') {
              try {
                callback()
              } catch (error) {
                warn('槽位捕获失败：' + String(name), error)
              }
              return function () {}
            }
            return realSlots.inject(name, callback)
          }
        }
        if (property === 'register') {
          return function (options, component) {
            if (swallow(options, component)) return function () {}
            return realSlots.register(options, component)
          }
        }
        var value = realSlots[property]
        return typeof value === 'function' ? value.bind(realSlots) : value
      },
    },
  )

  return new Proxy(ctx, {
    get: function (target, property) {
      if (property === 'slots') return slots
      if (property === 'inject') {
        return function (dependencies, callback) {
          return target.inject(dependencies, function (child) {
            return callback(facadeFor(child, swallow))
          })
        }
      }
      var value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function readStoredTab() {
  try {
    var value = window.localStorage.getItem(STORAGE_KEY)
    if (value && TABS.indexOf(value) !== -1) return value
  } catch (error) {
    /* 隐私模式下 localStorage 可能不可用 */
  }
  return null
}

function writeStoredTab(tab) {
  try {
    window.localStorage.setItem(STORAGE_KEY, tab)
  } catch (error) {
    /* 同上 */
  }
}

function initialTabOf(props) {
  if (props && TABS.indexOf(props.initialTab) !== -1) return props.initialTab
  return readStoredTab() || 'market'
}

function makeBoundary(t) {
  return class ToolboxBoundary extends React.Component {
    constructor(props) {
      super(props)
      this.state = { error: null }
    }

    static getDerivedStateFromError(error) {
      return { error: error }
    }

    componentDidCatch(error) {
      warn('页签渲染失败', error)
    }

    render() {
      if (this.state.error) {
        var detail = this.state.error && this.state.error.message ? this.state.error.message : this.state.error
        return h(
          'div',
          { className: 'dsh-toolbox__error' },
          h('strong', null, t('error.title')),
          h('pre', null, String(detail)),
        )
      }
      return this.props.children
    }
  }
}

function PanelGlyph(props) {
  var size = props && typeof props.size === 'number' ? props.size : 18
  var active = Boolean(props && props.active)
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 36 36',
      fill: 'none',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    h('path', {
      d: 'M13.2 11.4V9.6a2.4 2.4 0 0 1 2.4-2.4h4.8a2.4 2.4 0 0 1 2.4 2.4v1.8',
      stroke: 'currentColor',
      strokeWidth: 2.3,
      strokeLinecap: 'round',
      opacity: active ? 1 : 0.85,
    }),
    h('rect', {
      x: 6.6,
      y: 11.2,
      width: 22.8,
      height: 15.6,
      rx: 3.4,
      stroke: 'currentColor',
      strokeWidth: 2.3,
    }),
    h('path', {
      d: 'M6.8 17.3h22.4',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      opacity: 0.6,
    }),
    h('rect', { x: 15.2, y: 19.2, width: 5.6, height: 3.4, rx: 1.3, fill: 'currentColor', opacity: 0.85 }),
  )
}

function pickRecord(map, key, predicate) {
  if (map[key]) return map[key]
  var keys = Object.keys(map)
  for (var index = 0; index < keys.length; index += 1) {
    var record = map[keys[index]]
    if (record && predicate(record, keys[index])) return record
  }
  return null
}

function makePanel(options) {
  var t = options.t
  var captured = options.captured
  var modules = options.modules
  var errors = options.errors
  var Boundary = options.Boundary
  var getService = options.getService

  return function HubPanel(props) {
    var initial = React.useMemo(function () {
      return initialTabOf(props)
    }, [])
    var tabState = React.useState(initial)
    var tab = tabState[0]
    var setTab = tabState[1]
    var keepState = React.useState(function () {
      var map = {}
      map[initial] = true
      return map
    })
    var keep = keepState[0]
    var setKeep = keepState[1]
    var skewState = React.useState(null)
    var skew = skewState[0]
    var setSkew = skewState[1]
    var syncState = React.useState('idle')
    var syncStatus = syncState[0]
    var setSyncStatus = syncState[1]

    React.useEffect(function () {
      setKeep(function (previous) {
        if (previous[tab]) return previous
        var next = Object.assign({}, previous)
        next[tab] = true
        return next
      })
    }, [tab])

    // 迟到的注册（例如依赖服务后到）需要一次额外渲染才能出现。
    React.useEffect(function () {
      var handle = window.setTimeout(function () {
        setKeep(function (previous) {
          return Object.assign({}, previous)
        })
      }, 0)
      return function () {
        window.clearTimeout(handle)
      }
    }, [])

    React.useEffect(function () {
      var alive = true
      try {
        fetch('/dsh-toolbox/versions', { headers: { accept: 'application/json' } })
          .then(function (response) {
            return response.ok ? response.json() : null
          })
          .then(function (data) {
            if (!alive || !data || !data.installed) return
            var drift = []
            for (var spec in VENDORS) {
              if (!Object.prototype.hasOwnProperty.call(VENDORS, spec)) continue
              var built = VENDORS[spec]
              var installed = data.installed[spec]
              if (built && installed && built !== installed) {
                drift.push({ spec: spec, built: built, installed: installed })
              }
            }
            if (drift.length > 0) setSkew(drift)
          })
          .catch(function () {
            /* 路由不可用时不做提示 */
          })
      } catch (error) {
        /* fetch 不可用时静默 */
      }
      return function () {
        alive = false
      }
    }, [])

    var marketElement = React.useMemo(function () {
      var control = null
      try {
        control = getService('market')
      } catch (error) {
        control = null
      }
      if (!control || typeof control.render !== 'function') return null
      try {
        return control.render({ surface: 'settings' })
      } catch (error) {
        warn('市场渲染失败', error)
        return null
      }
    }, [])

    var skillsRecord = pickRecord(captured.main, 'skills-manager', function (record) {
      return Boolean(record.face && typeof record.face.listSkills === 'function')
    })
    var mcpRecord = pickRecord(captured.main, 'skill-mcp', function (record) {
      return Boolean(record.face && typeof record.face.listMcp === 'function')
    })
    var mcpModule = modules[VENDOR_IDS.mcp]
    var McpSection =
      mcpModule && mcpModule.__toolbox && typeof mcpModule.__toolbox.McpSection === 'function'
        ? mcpModule.__toolbox.McpSection
        : null

    var marketNode = marketElement
      ? marketElement
      : h('div', { className: 'dsh-toolbox__error' }, h('strong', null, t('error.market')))

    var skillsNode = skillsRecord && typeof skillsRecord.component === 'function'
      ? h(skillsRecord.component, { useSessions: props.useSessions })
      : h('div', { className: 'dsh-toolbox__pending' }, t('error.skills'))

    var mcpNode = McpSection
      ? h(
          McpSection,
          Object.assign({}, mcpRecord && mcpRecord.face ? mcpRecord.face : {}, {
            t: mcpRecord && mcpRecord.face ? mcpRecord.face.mt : t,
            useSessions: props.useSessions,
          }),
        )
      : h('div', { className: 'dsh-toolbox__pending' }, t('error.mcp'))

    function back() {
      var layout = null
      try {
        layout = getService('layout')
      } catch (error) {
        layout = null
      }
      if (layout && typeof layout.selectPanel === 'function') {
        try {
          layout.selectPanel(null)
        } catch (error) {
          warn('返回会话失败', error)
        }
      }
    }

    function pane(id, fill, child) {
      if (!keep[id]) return null
      var active = tab === id
      return h(
        'div',
        {
          key: id,
          role: 'tabpanel',
          className:
            'dsh-toolbox__pane dsh-toolbox__pane--' +
            id +
            ' ' +
            (fill ? 'dsh-toolbox__pane--fill' : 'dsh-toolbox__pane--scroll'),
          style: active ? null : { display: 'none' },
          'aria-hidden': active ? 'false' : 'true',
        },
        h(Boundary, { key: id }, child),
      )
    }

    return h(
      'div',
      { className: 'dsh-toolbox' },
      h(
        'div',
        { className: 'dsh-toolbox__head dsh-toolbox__head--' + tab },
        h(
          'div',
          { className: 'dsh-toolbox__heading' },
          h('h1', { className: 'dsh-toolbox__title' }, t('nav')),
          h('span', { className: 'dsh-toolbox__spacer' }),
          skew
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-toolbox__skew',
                  'data-state': syncStatus,
                  title: skew
                    .map(function (entry) {
                      return format(t('skew'), {
                        built: entry.built,
                        installed: entry.installed,
                        spec: entry.spec,
                      })
                    })
                    .join('\n'),
                  onClick: function () {
                    if (syncStatus !== 'idle') return
                    setSyncStatus('syncing')
                    fetch('/dsh-toolbox/sync?build=1', { cache: 'no-store', headers: { accept: 'application/json' } })
                      .then(function (response) {
                        if (!response.ok) throw new Error('sync ' + response.status)
                        return response.json()
                      })
                      .then(function (data) {
                        if (data && data.ok === false) throw new Error(String(data.error || 'build failed'))
                        // 页面重新拉取 boot graph 后即为新 bundle。
                        window.location.reload()
                      })
                      .catch(function (error) {
                        warn('重建客户端失败', error)
                        setSyncStatus('failed')
                      })
                  },
                },
                syncStatus === 'syncing' ? t('sync') : syncStatus === 'failed' ? t('sync.failed') : '⚠ ' + skew.length,
              )
            : null,
          h('button', { type: 'button', className: 'dsh-toolbox__back', onClick: back }, t('back')),
        ),
        h(
          'div',
          { className: 'dsh-toolbox__tabs', role: 'tablist' },
          TABS.map(function (id) {
            return h(
              'button',
              {
                key: id,
                type: 'button',
                role: 'tab',
                className: 'dsh-toolbox__tab',
                'aria-selected': tab === id ? 'true' : 'false',
                onClick: function () {
                  setTab(id)
                  writeStoredTab(id)
                },
              },
              t('tab.' + id),
            )
          }),
        ),
      ),
      h(
        'div',
        { className: 'dsh-toolbox__body' },
        pane('market', true, marketNode),
        pane('skills', false, skillsNode),
        pane('mcp', false, mcpNode),
      ),
    )
  }
}

function apply(ctx) {
  var diag = { booted: false, vendorBootError: null, errors: {} }
  try {
    if (typeof vendorBootError !== 'undefined') diag.vendorBootError = vendorBootError || null
  } catch (error) {
    diag.vendorBootError = error
  }
  try {
    window.__dshToolboxDiag = diag
  } catch (error) {
    void error
  }

  function guard(step, run) {
    try {
      return run()
    } catch (error) {
      diag.errors[step] = error
      warn('步骤 ' + step + ' 失败', error)
      report('guard:' + step, describe(error))
      return undefined
    }
  }

  report('apply:start', { vendorBootError: describe(diag.vendorBootError) })

  guard('locale', function () {
    ctx.effect(function () {
      return ctx.locale.register(NS, DICTS)
    }, 'dsh-toolbox: dictionaries')
  })

  guard('styles', function () {
    ctx.effect(function () {
      if (typeof document === 'undefined') return undefined
      var style = document.createElement('style')
      style.setAttribute('data-plugin', 'dsh-toolbox')
      style.textContent = CSS
      document.head.appendChild(style)
      return function () {
        if (style.parentNode) style.parentNode.removeChild(style)
      }
    }, 'dsh-toolbox: styles')
  })

  var t = guard('locale.bind', function () {
    return ctx.locale.bind(NS)
  })
  if (typeof t !== 'function') {
    t = function (key, params) {
      var template = DICTS.zh[key] === undefined ? key : DICTS.zh[key]
      return params === undefined ? template : format(template, params)
    }
  }
  var captured = { main: {}, sidebar: {} }
  var modules = {}
  var errors = {}

  function swallow(options, component) {
    var name = options && options.name
    if (name !== 'main' && name !== 'sidebar.panellist') return false
    var record = { options: options, component: component, face: faceOf(options) }
    if (name === 'main') captured.main[options.key] = record
    else captured.sidebar[options.id] = record
    return true
  }

  var facade = guard('facade', function () {
    return facadeFor(ctx, swallow)
  })

  if (facade !== undefined && facade !== null) {
    for (var index = 0; index < VENDOR_ORDER.length; index += 1) {
      var spec = VENDOR_ORDER[index]
      try {
        var vendored = vendorExports(spec, require)
        if (!vendored || typeof vendored.apply !== 'function') {
          throw new Error('内置前端没有 apply 导出')
        }
        vendored.apply(facade, {})
        modules[spec] = vendored
        errors[spec] = null
        report('vendor:ok', { spec: spec })
      } catch (error) {
        modules[spec] = null
        errors[spec] = error
        diag.errors[spec] = error
        warn('初始化 ' + spec + ' 失败', error)
        report('vendor:fail', { spec: spec, error: describe(error) })
      }
    }
  }

  diag.errors = Object.assign(diag.errors, errors)

  var Boundary = guard('boundary', function () {
    return makeBoundary(t)
  })
  var Panel =
    guard('panel', function () {
      return makePanel({
        t: t,
        captured: captured,
        modules: modules,
        errors: errors,
        Boundary: Boundary,
        getService: function (name) {
          return ctx.get(name)
        },
      })
    }) ||
    function FallbackPanel() {
      return h(
        'div',
        { className: 'dsh-toolbox__body' },
        h('p', { className: 'dsh-toolbox__error' }, '扩展初始化失败，请查看 dsh-toolbox-report.log。'),
      )
    }

  guard('register.sidebar', function () {
    ctx.slots.inject('sidebar.panellist', function () {
      ctx.slots.register(
        {
          name: 'sidebar.panellist',
          id: 'toolbox',
          order: 1,
          label: function () {
            return t('nav')
          },
          locale: NS,
        },
        PanelGlyph,
      )
    })
  })

  guard('register.main', function () {
    ctx.slots.inject('main', function () {
      ctx.slots.register(
        {
          name: 'main',
          key: 'toolbox',
          locale: NS,
          inject: function () {
            return { t: t }
          },
        },
        Panel,
      )
      Object.keys(ALIAS_KEYS).forEach(function (key) {
        var initialTab = ALIAS_KEYS[key]
        ctx.slots.register(
          {
            name: 'main',
            key: key,
            locale: NS,
            inject: function () {
              return { t: t, initialTab: initialTab }
            },
          },
          Panel,
        )
      })
    })
  })

  diag.booted = true
  diag.captured = {
    main: Object.keys(captured.main),
    sidebar: Object.keys(captured.sidebar),
  }
  report('apply:end', { captured: diag.captured, errors: Object.keys(diag.errors) })
}

// 客户端 Runner 只把 inject 里声明的服务挂到 ctx 上（否则 ctx.locale 直接抛
// "cannot get property … without inject"）。三个内置前端分别用到 slots / locale /
// theme（市场）、slots / locale / remote / sessions / layout（MCP 面板）与 slots /
// locale / layout（技能管理），取并集声明。
var inject = ['slots', 'locale', 'theme', 'remote', 'sessions', 'layout']

return { name: '@local/dsh-toolbox', inject: inject, apply: apply } // 构建时替换为 package.json 的 name
