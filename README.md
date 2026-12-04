# linuxdo-promo

**在 LINUX DO 发开源推广帖，你是不是也踩过这两个坑：**

| 坑 | 后果 |
|---|---|
| 仓库 `topics` 是空的 | 帖子写得再好，GitHub 的 topic 页和搜索都发现不了你 |
| README 没链社区 | 社区声明的第 3 条填不了，容易被举报下架 |

这两件事靠人记一定会漏——我自己就漏了几个月。所以做成了脚本：**发帖前先体检，体检不过就别发**。

给 AI coding agent 用的技能（skill）：把一个开源项目写成符合 LINUX DO 社区规则的推广帖，并在发帖前把仓库本身的短板查出来。

不是文案模板合集，是「先体检、再写稿」的完整流程。

## 它解决什么

在 LINUX DO 发「开源推广」帖，社区要求五项声明（完整开源、已链社区、非 AI 代笔…）。两条常见的翻车：

1. **项目侧没准备好**：README 没链社区 → 声明第 3 条填不了；GitHub `topics` 是空的 → 搜索里根本发现不了；Release 说明没写「安装包由源码打包」→ 声明第 2 条无佐证。
2. **帖子本身不合格**：第一屏全是功能罗列、标题写做不到的事、截图带真实路径。

这个 skill 把两件事都做成可执行的检查，而不是靠人记。

## 两个部分

### 1. `scripts/audit.mjs` — 仓库体检器

```sh
node scripts/audit.mjs <owner>/<repo> --local <本地仓库路径>
```

查 11 项，每项给 `✅ / ⚠️ / ❌`，并**动态生成修复命令**：

| 检查 | 阻断条件 |
|---|---|
| `description` | 空 |
| `topics` | 0 个 |
| `LICENSE` | GitHub 识别不到 |
| `homepage` | —（仅待办） |
| README 链 `linux.do` | 没有 |
| README 第一屏 | 以功能描述开头（仅待办） |
| README 署名 | 没提 NOTICE（仅待办） |
| README 安装段 | 找不到 |
| Release | —（仅待办） |
| Release 说明 | 没写「源码打包」（仅待办） |
| 凭据扫描 | 命中真凭据 |

退出码：`0` 全绿 / `1` 有待办 / `2` 有阻断。

**它输出的 topics 补全命令是按 `package.json` 的 keywords + README 里的技术词推断出来的**，直接可粘贴。

### 2. `SKILL.md` — 文案骨架

- 七段正文结构（TL;DR → 为什么做 → 能力分层 → 安装 → 命令速查 → 效果怎么量 → 已知边界）
- 四种标题公式（自荐 / 痛点 / 能力 / 对比）
- 短版模板（评论区用）
- 发帖设置（分类、标签、三张配图）
- 质量检查清单 + 六类常见翻车点

## 两个抗误报设计（都是踩出来的）

**凭据扫描排除占位符**：仓库里写 `API_KEY='<你的 Key>'` 是正确做法。第一版把它报成泄露，误报一次这个检查就没人信了。现在排除 `<...>`、`YOUR_`、`xxx`、`REDACTED`、`占位` 等模式。

**gh API 失败自动重试一次**：网络抖动（`TLS handshake timeout`）会把「查询失败」误报成「仓库不存在」。现在重试一次，仍失败就明确写「未能确认」，不假装是仓库的问题。

## 安装

把整个目录放进 agent 的 skills 目录：

```sh
git clone https://github.com/<owner>/linuxdo-promo.git
# DeepSeek Harness / Claude Code 等通用位置
cp -r linuxdo-promo ~/.agents/skills/
```

目录结构：

```
linuxdo-promo/
  SKILL.md            # 技能本体（带 frontmatter）
  scripts/audit.mjs   # 仓库体检器
```

## 依赖

- Node.js 18+
- [GitHub CLI](https://cli.github.com/)（`gh`），已 `gh auth login`

## 实测记录

这个 skill 是在两个真实项目上迭代出来的：

- 其中一个上线很久 `topics` 一直是空的 —— 等于白丢 GitHub topic 页和搜索的流量。这类元数据靠人记一定会漏，所以做成了脚本。
- 另一个的 Release 说明没写「安装包由源码打包」，正好是社区声明第 2 条要的佐证。

## 许可

MIT。见 [LICENSE](./LICENSE)。
