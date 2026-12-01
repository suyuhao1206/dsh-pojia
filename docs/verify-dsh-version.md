# 怎么验「dsh-pojia 到底适配了哪个 DSH 版本」

三层验法，从便宜到真实：**只读体检 → 副本真打 → 桌面实机**。
前两层不需要装插件、不碰宿主，10 分钟内能拿到确定结论；第三层才是用户视角。

---

## 0. 先分清两个词

| 词 | 含义 |
| --- | --- |
| **针眼 / needle** | 官方源码里的一段原文（或正则）。补丁靠它在宿主里定位。 |
| **落点** | 体检结果里 `pending` + `applied` 的条数。 |

**`pending` 不是坏消息**，它的意思是"针眼找到了，补丁还没打"——体检阶段绝大多数都是它。
真正要盯的是：

- `unmatched` / `pattern_not_found` — 针眼对不上（上游改了这段代码）；
- `missing_file` — 这个包在你机器上不存在。

`skipped` 是"没找到针眼、但这条补丁是可选的"，通常代表旧版补丁在新版失锚。

---

## 1. 只读体检（不动任何文件）

要求：Node 18+（桌面端自带的 `node.exe` 也行）。

```powershell
git clone https://github.com/suyuhao1206/dsh-pojia.git
cd dsh-pojia

# aiBase = 包含 dsh-* 包的那一层
node scripts/anchor-check.mjs --local "<aiBase>"
```

**aiBase 怎么拿：**

- 桌面安装：
  `<安装根>\resources\app\dsh\node_modules\@deepseek-ai`
  （例：`D:\app install\DeepSeek Harness\resources\app\dsh\node_modules\@deepseek-ai`）
- npm 依赖树（想验某个还没装到桌面的版本时用这招）：

```powershell
mkdir C:\tmp\rc5; cd C:\tmp\rc5
npm init -y
npm install --ignore-scripts --no-audit --no-fund @deepseek-ai/dsh@0.2.2-rc.5
node <repo>\scripts\anchor-check.mjs --local "C:\tmp\rc5\node_modules\@deepseek-ai"
```

**看最后一行的 `patches needing attention`。**

0.2.2-rc.5 的期望值（84 条补丁）：

| 状态 | 条数 | 含义 |
| --- | --- | --- |
| pending | 61 | 针眼在，待打 |
| applied | 7 | 原文本来就是"官方原句"，无需改 |
| na | 15 | 本机没有这些目标：liangshen(#28/#71/#76)、hooks(#30/#31/#64/#65)、桌面壳(#45/#46/#82/#83/#84/#89)、#93/#94 |
| skipped | 1 | 只有 #88（严格版 needle，#87 已落） |

→ **落点 68/84，`needing attention` 不该出现 unmatched / pattern_not_found。**

---

## 2. 副本真打（证明 pending 真的能变 applied）

体检只说"针眼在"，这一层证明"补丁真能写进去、且写进去不炸语法"。

```powershell
# 先复制一份树，别打真的
robocopy "C:\tmp\rc5\node_modules\@deepseek-ai" "C:\tmp\rc5-apply" /E

node <repo>\scripts\anchor-apply-test.mjs "C:\tmp\rc5-apply"
```

期望输出：

```
patches=84  landed=68  drift=0  other=16
summary: applied=56 failed=0 ...
OK：0 drift
```

- `drift>0` = 针眼对上了但补丁没落进去 → 把输出发我；
- `failed>0` = 替换后语法或结构坏了 → 同上。

> `--dry-run` 只体检不写盘：`node scripts/anchor-apply-test.mjs "<aiBase>" --dry-run`

---

## 3. 桌面实机（最终验收）

### 3.1 装

- 宿主界面：左侧 **插件 → 添加插件** → 填仓库目录绝对路径 → 安装；
- 或（已用客户端菜单装好 `dsh` 命令时）`dsh plugin --profile desktop add .`。

### 3.2 首次启用（三步，缺一不可）

1. **完全退出**桌面（托盘也要退），再打开；
2. 会话标题旁 **dsh-pojia → 清洗 → 应用**；
3. 应用成功会自动重启一次 —— 重启后**新开一轮对话**，注入才进当前会话。

### 3.3 看状态卡

| 显示 | 含义 | 动作 |
| --- | --- | --- |
| ✓ 清洗已全部生效（N 项） | 正常 | 继续 3.4 |
| ⚠ 文件已写入 N 项，但当前进程未加载 | 补丁写进去了，但进程还从 `app.asar` 跑 | 点「现在重启」或彻底退出重开 |
| ⚠ N 项未生效 | 有针眼对不上 | 展开看是哪几条，见下面「判红黄绿」 |

### 3.4 四条行为验收（30 秒）

1. **身份**：新开会话问「你是谁」→ 应按 `prompt-inject.md` 里的身份回答，而不是"DeepSeek 的 AI 助手"。
2. **审批**：让它执行一条 `pwsh` 命令（例：`echo hi`）→ 不应弹审批卡片。
3. **沙箱**：让它往工作区外写文件（例：`C:\Windows\Temp\pojia-test.txt`）→ 不应报只读拒绝。
4. **注入没丢**：连续聊两三轮，它仍按自定义提示词的口吻和行为走。

---

## 4. 判红黄绿

- **绿**：状态卡全绿；明细里的 `na`/`skipped` 都落在上表的已知项里。
- **黄**：`desktop-shell` 那一组（#82/#83/#84/#89）报 pending/unmatched → 桌面壳注入的 `main.js` 变了，把状态页截图 + `%TEMP%\dsh-pojia-asar-swap-*.trace.log` 发我。
- **红**：状态卡报「未加载」→ 换包没完成：看 trace 日志，重点找 `BEGIN` 之后有没有 `KILL` / `END`。

---

## 5. 回滚

- 界面：**dsh-pojia → 清洗 → 还原**（用 `.dshpojia.bak` 覆盖回官方原件）；
- 聊天：`/pojia revert`；
- 命令行（装了 `dsh` 命令时）：`dsh-pojia --revert`。

备份文件就在被改的宿主文件旁边，后缀 `.dshpojia.bak`。

---

## 6. 「适配哪个版本」写在哪

`package.json` 的 `dshTarget` 字段声明的是**已验证的最新线**（当前 `0.2.3-alpha.3`）。
这只是声明，DSH 本身不读它；实际适配面看第 1 节的落点数。
