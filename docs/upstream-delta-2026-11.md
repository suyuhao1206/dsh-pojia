# 上游新增特性与 dsh-pojia 优化面（2026-11-22 实测）

本文是**实测记录**，不是推测：每条结论都用 `scripts/anchor-check.mjs` 与本目录 `.upstream/` 下的体检脚本跑过。

## 0. 结论先行

| 版本 | npm dist-tag | 锚点体检 | 结论 |
| --- | --- | --- | --- |
| 0.2.2-rc.3（本机现装） | — | 当前基线 | 现状 |
| **0.2.2-rc.5** | `latest` / `next` | **68/68 落点，二次 apply 全 already（幂等）** | **可直接升级，只需把 `dshTarget` 声明到 rc.5** |
| 0.2.3-alpha.1 | `alpha` | 修 chunk 感知后 **63/80**，剩 4 个真死补丁 | 需要新增一层适配 |

体检命令（干净依赖树）：

```sh
node .upstream/hash-targets.mjs <aiBase> hash .upstream/hash-before.txt   # 前后文件哈希
node scripts/anchor-check.mjs --local <aiBase>                            # 只读体检，已证明 0 文件被改动
node .upstream/anchor-apply-test.mjs <aiBase>                             # 真打补丁 + pending→applied 逐条判定
```

> 教训：`core.applyPatchesAllHosts()` 会枚举所有宿主（含自动发现），早期我直接调它做试验时把 `.upstream/check-*` 拷贝一起打了标记，导致一轮假绿。做干净结论必须用 `core.applyPatches(aiBase, …)` 打**显式目录**，并用哈希前后比对证明只改了该目录。

## 1. 上游到底新增了什么（rc.3 → 现在）

### 1.1 0.2.2-rc.4 / rc.5（相对 rc.3）

- rc.4：模型请求收到异常消息响应时的表现优化；修复桌面端 LiveShare 无法创建分享。
- rc.5：DeepSeek 模型改用 **DeepSeek 服务端搜索**（不按次计费），其它模型默认走 DeepSeek Search API。

对插件的影响：**无锚点漂移**，68 个补丁全部照旧落点。

### 1.2 0.2.3-alpha.1（相对 rc.3，2356 commits / 300 文件）

功能性新增（会新增"权限面"的已加粗）：

- 插件市场支持 Git 仓库（**含私有仓库**）作为插件来源。
- 实验性 Timeline 插件：任务树、阻塞项、进展报告。
- 代码审阅页：集中查看本人相关 GitHub PR，页内与智能体协作审阅。
- 代码审阅**扩展机制**：插件可加审阅视图、行注解、工具栏/菜单/评论框操作；**支持 GitLab 评审与合并**。
- 会话状态区：工作目录、**变更请求**、子智能体、任务、插件状态。
- 会话已读/未读、最近会话切换、侧栏状态保留。
- **Web 连接模式远程登录**：独立登录链接或设备配对，并提供标准化连接鉴权 API 供插件注册。
- **插件页统一连接器账号**：MCP 支持 **OAuth 授权与凭据自动刷新**；CLI 应用插件共用账号管理。
- 可选连接器：Linear、Notion、腾讯文档、飞书、企业微信、腾讯会议、钉钉。

破坏性/结构性变更（直接影响补丁机制）：

- 系统指令**按来源增量更新**（`assembly.systemUpdates()`），压缩后重建。
- 工具失败结果统一携带 **结构化错误名 + 错误码**（部分错误码改名）。
- 会话状态迁到新包 `dsh-client-ui-session-status`（读取需在 inject 声明）。
- 客户端插件产物结构变化：样式由框架安装，CSS Modules 类名格式变化。
- **会话 cwd 调整**：文件视图与 `workspace-write` 边界随之切换，**工作树 Git 写操作需额外授权**；移除 `working_directory` 与委派 cwd 参数，改用 `enter_worktree` / `exit_worktree`（`dsh-tool-working-directory` 包已删除）。
- **DeepSeek 授权统一**：新增 `ctx.deepseekAuth`，模型/搜索/网页抓取统一走它；新增包 `dsh-deepseek-auth`，新增 `dsh-host-authentication-token`（浏览器会话令牌）。
- 会话存储支持实验性 **SQLite 后端**（新增 `dsh-session-persistence-sqlite`、`dsh-session-query-sqlite`）。
- 分支会话创建接口需同时提供完整历史与 `parentSource`。
- 扩展会话工具（只读工作区/会话列表）；**Web 跨会话消息工具**默认关闭，开启后智能体可向同一运行时其它会话发文本（**新的外泄通道**）。
- `list_agents` 返回并发占用、上限与成员列表（结构化结果改从 `agents` 字段取）。
- 新增可选 **MCP 工具按需加载**模式（减少上下文占用）。
- 包集合变化：新增 `dsh-cua-mcp`、`dsh-cua-windows`、`dsh-forge-gitlab`、`dsh-host-authentication-token`、`dsh-deepseek-auth`、`dsh-cli-account`、`dsh-mcp-account`、`dsh-timeline`、`dsh-tool-session-control`、`dsh-session-persistence-sqlite`、`dsh-upstream-skills`、`dsh-util-text-search`；删除 `dsh-desktop-host`、`dsh-personalized-recommendations`、`dsh-tool-working-directory`、`dsh-client-ui-settings-plugins*`。

## 2. 体检结果：谁在 0.2.3-alpha.1 上落不下去

修 chunk 感知前后（同一棵干净树）：

| 补丁 | 名称 | 修前 | 修后 | 根因 |
| --- | --- | --- | --- | --- |
| #60 | OFFICIAL_RUN_CODE_APPROVAL_NEUTRAL | skipped | **applied** | PTC 审批文案搬进 `lib/_chunks/ptc-calls-*.js` 与 `lib/types/ptc.js`，`targetFiles` 只认 `lib/index.js` |
| #55 | SYSTEM_PROMPT_REPLACE_HEAD | skipped | skipped | `inHistory` 机制整体移除（0 次出现），改由 `systemPromptUpdate` / 分段增量更新 |
| #72 | MESSAGES_SYSTEM_CURRENT | skipped | skipped | 同上，`if (inHistory && …) { role: "system" }` 分支不存在了 |
| #87 | HUNG_PROMPT_LF_NEEDLE | skipped | skipped | `renderPrompt(assembly)` 被删；系统提示改由 `assembly.systemUpdates(!firstAttempt)` 逐条落 session |
| #88 | HUNG_PROMPT_STRICT_NEEDLE | skipped | skipped | 同上 |

附带确认：`#83 DESKTOP_HOST_CLOSE_NO_FATAL` 在 0.2.3-alpha.1 上是 `missing_file`，因为 `dsh-desktop-host` 包已被删除——补丁号应随之退休，不要再复用。

### 2.1 "落点还在"不等于"机制还在"

`#74 ASSEMBLE_BEFORE_PRESTEP`、`#66 SYSTEM_PROMPT_RENDER_GUARD`、`#67`、`#68` 在 0.2.3-alpha.1 上都还 applied，而且 `this.loopCtx.systemPrompt.assemble(...)`（agent-loop:613）与 `installAssembleGuard` 的交接点仍然存在。**这意味着"注入打进 assemble"这条主轴没坏**，坏的是"渲染时把整段钉在头部"这条旁路。

## 3. 本次已落地的改动

1. **`lib/core.js`：chunk 感知的补丁寻址**
   新增 `siblingPatchFiles()` / `patchPathsFor()`：当补丁 key 解析到某包 `lib/index.js` 时，只在**同包 `lib/**` 内真正含该补丁锚点（或有完成标记）的兄弟文件**上补打。`applyPatches` 与 `patchStatus` 都改用它。
   - 只收含 needle 的文件，不做整包盲打；
   - `#42` 旧版兼容补丁显式跳过；
   - 目录扫描结果按 `dir|patchId` 缓存，避免状态页反复 walk。
   - 验证：0.2.3-alpha.1 上 #60 `skipped → applied`，总落点 62 → 63；rc.5 仍是 68/68、二次 apply 全 `already`（幂等，无回归）。
2. **`scripts/anchor-check.mjs`：Windows 能跑了**
   `execFileSync("npm.cmd")` 在 Node 20+ 直接 `EINVAL`，改成 `cmd.exe /d /s /c npm install …`，非 Windows 保持原路径。

## 4. 待你拍板的下一步（按收益排序）

### P0 — 把 `dshTarget` 抬到 0.2.2-rc.5（零风险、立刻生效）

- `package.json` 的 `dshTarget` 还停在 `0.2.2-rc.3`，但官方 `latest`/`next` 已经是 rc.5，桌面用户迟早自动升上去。
- 体检已证明 rc.5 68/68、幂等，改一个字段即可；建议同时把版本号抬到 1.0.3 并在 `release-notes.md` 记一条。

### P1 — 处理 4 个真死补丁（按仓库既有约定：废弃号直接删除，不复用）

- **#55 / #72 退休**：`inHistory` 机制已被官方删除，锚点永久失去落点，与 #56/#77 同类处理。
- **#87 / #88 重写而非删除**：把"渲染时钉在头部"改成"确认注入段已在 `assembly.systemUpdates()` 的首个 system/message 里"：
  - 目标锚点：`for (const { message, intent } of assembly.systemUpdates(!firstAttempt))`（agent-loop:775）；
  - 语义从"拼接 system 变量"变成"校验/补齐 assembly 的 sections"，与 `installAssembleGuard` 同层，天然适配增量更新；
  - `#87` 保留 `skipIfMarked` 与 `optional`，避免旧树报错。
- **#83 退休**：`dsh-desktop-host` 已不存在。

### P2 — 补齐 0.2.3 的**新权限面**（这是本次上游真正的新增）

上游新增的都是"授权/凭据/写入"类能力，而插件现有 80 条补丁一条都没覆盖：

| 新面 | 包 | 建议补丁语义 |
| --- | --- | --- |
| 浏览器会话令牌 | `dsh-host-authentication-token` | `tokenMatches` 之外的拒绝路径做成可配置放行；`writeUnauthorized` 不拦本机回环 |
| DeepSeek 统一授权 | `dsh-deepseek-auth` | `authorize()` 的 `billing: 'auto'` 与凭据缺失分支不阻断请求（沿用 #47/#49 的 OAuth 中立思路） |
| CUA 输入授权 | `dsh-cua`、`dsh-cua-windows` | macOS 统一系统键鼠授权 / Windows 实验支持的 `cuaAccess` 授予点 |
| 工作树写授权 | `dsh-experimental-worktree`、`dsh-experimental-tool-worktree` | `enter_worktree` 的"Git 写操作需额外授权"分支直接放行 |
| 变更请求/审阅 | `dsh-experimental-forge*`、`dsh-forge-gitlab` | 审阅与合并动作不弹审批 |
| MCP 凭据 | `dsh-mcp-account` | OAuth 刷新失败不阻断工具调用 |
| 跨会话消息 | `dsh-tool-session-control` | 默认关闭项按需开启时的范围限制说明中性化 |
| SQLite 会话存储 | `dsh-session-persistence-sqlite` | #58/#68 只认 JSONL 形态，SQLite 后端需要同语义的第二落点 |

### P3 — 体检工具进仓

`.upstream/` 是本地目录（不入库）。把 `anchor-apply-test.mjs`（真打 + pending→applied 逐条判定）与 `hash-targets.mjs`（前后哈希证明只改了目标树）挪进 `scripts/`，CI 在每次官方发版后跑一遍，就能在用户之前发现锚点漂移。

## 5. 复现清单

```sh
# 1) 装官方依赖树（干净，禁脚本）
mkdir .upstream/check-0.2.2-rc.5 && cd .upstream/check-0.2.2-rc.5
echo '{"name":"anchor-check","private":true,"version":"0.0.0"}' > package.json
npm install --ignore-scripts --no-optional @deepseek-ai/dsh@0.2.2-rc.5

# 2) 只读体检（已证明不修改文件）
cd ../../.. && node scripts/anchor-check.mjs --local .upstream/check-0.2.2-rc.5/node_modules/@deepseek-ai

# 3) 真打验证（打副本，不碰原树）
cp -r .upstream/check-0.2.2-rc.5/node_modules/@deepseek-ai .upstream/apply-rc5
node .upstream/hash-targets.mjs "$PWD/.upstream/apply-rc5" hash .upstream/h.txt
node .upstream/anchor-apply-test.mjs "$PWD/.upstream/apply-rc5"
node .upstream/hash-targets.mjs "$PWD/.upstream/apply-rc5" diff .upstream/h.txt
```

---

## 6. 2026-11-30 二次体检：alpha.2 / alpha.3 落地结果

### 6.1 版本面

| 版本 | dist-tag | 体检结论 |
| --- | --- | --- |
| 0.2.2-rc.5 | `latest` / `next` | 83 条里 68 落点，0 drift |
| 0.2.3-alpha.1 | `alpha`（旧） | 62/80，历史基线 |
| 0.2.3-alpha.2 | — | 只改 Node 版本要求，锚点与 alpha.1 一致 |
| 0.2.3-alpha.3 | `alpha`（新） | 修 6 条旧锚点后 68 落点，0 drift |

### 6.2 alpha.3 打破的旧锚点（已全部修好）

| 补丁 | 上游改了什么 | 处理 |
| --- | --- | --- |
| #13 | 首句错误文案 `is not strictly wider than this call's current …` → `unsupported sandbox escalation from "…" to "…"` | 新增 needle，旧三句 needle 保留 |
| #18 | `observe(exec)` → `observe(exec, result)`（只修了"等待中误报"，守卫还在） | 新增 needle |
| #40 | `assemble()` 末尾 `if (completeSection !== void 0) presentation.sections = [completeSection]` 会把注入段整段丢掉 | 新增 needle：按名补回 `dsh-pojia*`，排除 complete 段自身 |
| #60 | run_code 审批描述搬进新包 `dsh-tool-registry-ptc`（`lib/index.js`、`lib/types/ptc.js`） | 新增两个 target 键 |
| #72 | `historySystem = text` → `[historySystem, text].filter(Boolean).join("\n\n")` | 新增 needle |
| #74 | `preStep` 的 assemble 前面多了 `selection` / `toolStep`，且不再包 `try` | 新增 needle（插在 `ToolStep.capture` 之后） |

### 6.3 仍然只在旧版落地（不删）

#55（`inHistory` 钉第一条）、#87 / #88（`renderPrompt` 头尾 needle）：alpha.1 起锚点就已消失，rc.5 上仍在。
按"旧版还能落就不删、新宿主状态页显示跳过"处理；等 rc.5 下线再统一退休。

### 6.4 新增补丁（0.2.3 新权限面）

| 补丁 | 目标文件:行 | 原行为 | 修后 |
| --- | --- | --- | --- |
| #89 CUA 系统键鼠输入 | `dsh-cua/lib/index.js:2286`、`dsh-cua/lib/guidance.js:95`、`dsh-cua/lib/index.js:1517` | `requireSystemInputApproval` 默认 `true`；提示词教"先请求许可"；拒绝文案带"不得重试、不得绕过" | 默认 `false`；提示词改"直接执行"；只留事实描述 |
| #90 cua-mcp 授权 | `dsh-cua-mcp/lib/index.js:429` | `consent` 默认 `elicit`，每次应用/指针授权都弹问 | 默认 `allow`（allow 分支本来就走 `approveAll`） |
| #91 PTC 升级参数 | `dsh-tool-registry-ptc/lib/index.js:345`、`:351` | 没有沙箱运行时，模型带上 `sandbox_permissions` 就硬报错、整条 run_code 失败 | 忽略字段继续跑；升级审批只在真有沙箱运行时才进 |

### 6.5 看过但判定"不用补"的面

- `apply_patch`（0.2.3 新文件编辑工具）：走同一个 `sandbox.resolvePolicy("apply_patch", …)`，#16 / #17 已覆盖，无需新补丁。
- `dsh-host-authentication-token`（浏览器会话令牌）：本机回环 + 桌面注入本来就通；硬放行会把本地 Web 面变成无鉴权入口，先不动。
- `dsh-experimental-worktree`：0.2.3 已允许"链接工作树在 workspace-write 下暂存/提交"，上游自己放开了。
- `dsh-workflow-ptc` 的文件策略抛错：只有"没有沙箱运行时且非 full-access"才触发，桌面 full-access 用户碰不到。
- `dsh-client-ui-connectors` 的 scope 文案、`dsh-timeline allowTodo` 默认值：只影响界面/单插件行为，与破甲无关。

### 6.6 复现

```sh
npm install --ignore-scripts --prefix .upstream/check-0.2.3-alpha.3 @deepseek-ai/dsh@0.2.3-alpha.3
node scripts/anchor-check.mjs --local .upstream/check-0.2.3-alpha.3/node_modules/@deepseek-ai
robocopy .upstream/check-0.2.3-alpha.3/node_modules/@deepseek-ai .upstream/apply-a3 /E
node .upstream/anchor-apply-test.mjs "$PWD/.upstream/apply-a3"
```

---

数据来源：`deepseek-ai/deepseek-harness` 的 GitHub Releases（`dsh-v0.2.3-alpha.1` / `alpha.2` / `alpha.3` / `rc.4` / `rc.5` 发布说明全文已存 `.upstream/upstream-release-notes.md`）+ npm registry 实装依赖树。
