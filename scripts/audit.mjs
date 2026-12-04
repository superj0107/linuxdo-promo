#!/usr/bin/env node
// LINUX DO 推广前的仓库体检：查 GitHub 元数据 + README + Release，输出可执行的修复命令。
//
// 用法：
//   node audit.mjs <owner>/<repo> [--local <本地仓库路径>]
//   node audit.mjs your-name/your-repo --local ~/projects/your-repo
//
// 为什么要有它：发帖声明要求「项目已链接社区」「完全开源」，而 GitHub 上的
// topics / description 这类元数据最容易漏（实测 dsh-pojia 上线很久 topics 一直是空的，
// 等于白丢搜索流量）。靠人记会忘，所以做成脚本。
//
// 退出码：0 全绿 / 1 有待办 / 2 有阻断（缺 LICENSE、README 没链社区）

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const repo = args.find((a) => !a.startsWith("--") && a.includes("/"));
const localIdx = args.indexOf("--local");
const local = localIdx >= 0 ? args[localIdx + 1] : "";

if (!repo) {
  console.error("用法: node audit.mjs <owner/repo> [--local <path>]");
  process.exit(2);
}

const gh = (argv, fallback = null) => {
  // 网络抖动很常见（实测 TLS handshake timeout 一次），重试一次再放弃，
  // 否则会把「查询失败」误报成「仓库不存在」。
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return execFileSync("gh", argv, { encoding: "utf8", windowsHide: true, timeout: 30000 }).trim();
    } catch {
      if (attempt === 0) {
        try { execFileSync("node", ["-e", "setTimeout(()=>{},1200)"], { timeout: 3000 }); } catch { /* 睡不到就算了 */ }
      }
    }
  }
  return fallback;
};
const ghJson = (argv) => {
  const t = gh(argv);
  if (!t) return null;
  try { return JSON.parse(t); } catch { return null; }
};

const rows = [];   // { level: pass|warn|fail, item, detail, fix }
const add = (level, item, detail, fix = "") => rows.push({ level, item, detail, fix });

// ---------- 1. GitHub 元数据 ----------
const meta = ghJson(["api", `repos/${repo}`, "--jq",
  "{stars:.stargazers_count,forks:.forks_count,desc:.description,topics:.topics,license:.license.spdx_id,homepage:.homepage,archived:.archived}"]);

if (!meta) {
  add("fail", "仓库可访问性", `拿不到 ${repo} 的元数据（gh 未登录或仓库不存在）`, "gh auth login");
} else {
  // description
  const desc = String(meta.desc || "").trim();
  if (!desc) {
    add("fail", "description", "空的 —— 搜索结果里只有仓库名，没人知道这是什么", `gh api -X PATCH repos/${repo} -f "description=<一句话价值主张>"`);
  } else if (desc.length < 20) {
    add("warn", "description", `${desc.length} 字，偏短，建议写清「解决什么问题」`, `gh api -X PATCH repos/${repo} -f "description=<痛点 + 价值主张>"`);
  } else {
    add("pass", "description", `${desc.length} 字：${desc.slice(0, 60)}${desc.length > 60 ? "…" : ""}`);
  }

  // topics
  const topics = Array.isArray(meta.topics) ? meta.topics : [];
  if (topics.length === 0) {
    add("fail", "topics", "0 个 —— GitHub topic 页和搜索都发现不了，这是最容易被忽略的免费流量", "");
  } else if (topics.length < 5) {
    add("warn", "topics", `${topics.length} 个：${topics.join(", ")}，建议补到 8–10 个`, "");
  } else {
    add("pass", "topics", `${topics.length} 个：${topics.join(", ")}`);
  }

  // license
  if (!meta.license) {
    add("fail", "LICENSE", "GitHub 识别不到许可 —— 发帖声明里「完全开源」无从自证", "在仓库根目录加 LICENSE 文件");
  } else {
    add("pass", "LICENSE", meta.license);
  }

  // homepage
  if (!meta.homepage) {
    add("warn", "homepage", "没设 —— 有文档站/演示页的话填上", `gh api -X PATCH repos/${repo} -f "homepage=<url>"`);
  } else {
    add("pass", "homepage", meta.homepage);
  }

  if (meta.archived) add("fail", "归档状态", "仓库已归档，推广没有意义");
}

// ---------- 2. README ----------
let readme = "";
if (local) {
  for (const name of ["README.md", "README.zh-CN.md", "readme.md"]) {
    const fp = path.join(local, name);
    if (existsSync(fp)) { readme = readFileSync(fp, "utf8"); break; }
  }
} else {
  readme = gh(["api", `repos/${repo}/readme`, "-H", "Accept: application/vnd.github.raw"]) || "";
}

if (!readme) {
  add("fail", "README", "读不到 —— 没有 README 的项目在社区里不会被认真对待", "写 README.md");
} else {
  // 社区链接（发帖声明第 3 条）
  if (/linux\.do/i.test(readme)) {
    add("pass", "README 链社区", "含 linux.do 链接（满足声明第 3 条）");
  } else {
    add("fail", "README 链社区", "没有 linux.do 链接 —— 声明第 3 条填不了，容易被举报",
      "README 加一行：本项目在 [LINUX DO](https://linux.do) 社区发布与讨论。");
  }

  // 第一屏是否讲痛点
  const head = readme.split(/\r?\n/).slice(0, 40).join("\n");
  const painSignals = [/是不是/, /痛点/, /麻烦/, /受够/, /问题/, /为什么/, /现状/, /instead of/i, /tired of/i, /why/i];
  const hasPain = painSignals.some((re) => re.test(head));
  const firstH2 = (readme.match(/^##\s+(.+)$/m) || [])[1] || "";
  if (hasPain) {
    add("pass", "README 第一屏", "有痛点/问题引导，访客 3 秒能对上号");
  } else {
    add("warn", "README 第一屏", `以功能描述开头（第一个小节是「${firstH2}」），缺痛点引导`,
      "第一屏改成「症状对照表 + 一句话价值 + 数据/截图」");
  }

  // 三方署名
  if (/NOTICE|THIRD.PARTY|LICENSE.txt/i.test(readme)) {
    add("pass", "README 署名", "提到 NOTICE / 三方许可");
  } else {
    add("warn", "README 署名", "没提 NOTICE —— 若用了别人代码，补上署名小节", "README 加「许可与署名」小节");
  }

  // 安装段
  if (/install|安装|一键|npm i|git clone/i.test(readme)) {
    add("pass", "README 安装段", "有安装说明");
  } else {
    add("fail", "README 安装段", "找不到安装说明 —— 社区帖子最常被问的就是怎么装", "补「安装」小节");
  }
}

// ---------- 3. Release ----------
// 用列表接口而不是 /releases/latest：后者在没有 release 时返回 404，
// 和「网络查询失败」长得一样，分不清就误报。列表返回 [] 才是真没有。
const relList = ghJson(["api", `repos/${repo}/releases?per_page=1`]);
if (relList === null) {
  add("warn", "Release", "查询失败（网络或权限），未能确认 —— 手动看一眼 Releases 页");
} else if (!Array.isArray(relList) || relList.length === 0) {
  add("warn", "Release", "没有 release —— 社区用户习惯从 Release 拿安装包",
    `gh release create vX.Y.Z --title vX.Y.Z --notes-file release-notes.md <附件>`);
} else {
  const rel = relList[0];
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  add("pass", "Release", `${rel.tag_name} · ${assets.length} 个附件：${assets.slice(0, 3).map((a) => a.name).join(", ")}`);
  if (!/源码|source|打包|built from/i.test(String(rel.body || ""))) {
    add("warn", "Release 说明", "没写「安装包由仓库源码打包」—— 声明第 2 条需要这个佐证",
      "Release 说明加一句：本安装包由仓库源码直接打包，不含任何闭源组件。");
  } else {
    add("pass", "Release 说明", "已注明由源码打包");
  }
}

// ---------- 4. 凭据扫描 ----------
// 关键：要排除占位符。仓库里写 `API_KEY='<你的 Key>'` 是正确做法，
// 把它报成泄露会让这个检查失去可信度（实测第一次跑就误报了一条）。
const PLACEHOLDER = /<[^>]*>|YOUR[_ ]|your[_-]|xxx|XXXX|REDACTED|PLACEHOLDER|placeholder|example|sample|dummy|你的|占位|请填|替换/i;
if (local) {
  let hits = [];
  try {
    const out = execFileSync("git", ["-C", local, "grep", "-inE",
      "(api[_-]?key|access[_-]?token|secret|password)\\s*[=:]\\s*[\"'][^\"']{12,}"], {
      encoding: "utf8", windowsHide: true, timeout: 30000,
    }).trim();
    hits = out ? out.split(/\r?\n/) : [];
  } catch {
    hits = [];
  }
  const real = hits.filter((line) => !PLACEHOLDER.test(line));
  if (real.length) {
    add("fail", "凭据扫描", `命中 ${real.length} 行疑似硬编码凭据（已排除占位符）`,
      `逐条确认后换成占位符，并轮换已泄露的密钥：\n${real.slice(0, 5).join("\n")}`);
  } else if (hits.length) {
    add("pass", "凭据扫描", `${hits.length} 处匹配全部是占位符，无泄露`);
  } else {
    add("pass", "凭据扫描", "没发现硬编码的 key/token/密码");
  }
}

// ---------- 5. 动态生成 topics 建议 ----------
const suggested = new Set(Array.isArray(meta?.topics) ? meta.topics : []);
if (local) {
  try {
    const pkgPath = path.join(local, "package.json");
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
      for (const k of pkg.keywords || []) {
        const t = String(k).toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
        if (t.length >= 2 && t.length <= 30) suggested.add(t);
      }
      const name = String(pkg.name || "").replace(/^@[^/]+\//, "");
      if (name) suggested.add(name);
    }
  } catch { /* package.json 坏就算了 */ }
}
// README 里出现的技术名词也可以补
const techWords = ["codex", "claude-code", "deepseek", "llm", "prompt-engineering", "mcp",
  "ai-agent", "cli", "plugin", "jailbreak", "red-team", "prompt-eval", "electron", "vscode"];
const lowerReadme = readme.toLowerCase();
for (const w of techWords) {
  if (lowerReadme.includes(w.replace(/-/g, " ")) || lowerReadme.includes(w)) suggested.add(w);
}
const finalTopics = Array.from(suggested)
  .filter(Boolean)
  // 排除项目名本身（搜它已经有结果了，占 topic 位不划算）和过短的词
  .filter((t) => t.length >= 3 && t !== repo.split("/")[1].toLowerCase() && !/^(dsh|pojia)$/.test(t))
  .slice(0, 20);

// ---------- 输出 ----------
const icon = { pass: "✅", warn: "⚠️ ", fail: "❌" };
console.log(`\n=== ${repo} 推广前体检 ===\n`);
for (const r of rows) {
  console.log(`${icon[r.level]} ${r.item.padEnd(14)} ${r.detail}`);
}

const fixes = rows.filter((r) => r.fix);
if (fixes.length) {
  console.log("\n=== 修复命令（可直接跑）===\n");
  for (const r of fixes) console.log(`# ${r.item}\n${r.fix}\n`);
}

if (finalTopics.length) {
  const current = new Set(Array.isArray(meta?.topics) ? meta.topics : []);
  const missing = finalTopics.filter((t) => !current.has(t));
  if (missing.length) {
    console.log(`=== 建议补的 topics（${missing.length} 个）===\n`);
    console.log(`gh api -X PUT repos/${repo}/topics ${missing.map((t) => `-f "names[]=${t}"`).join(" ")}\n`);
  }
}

const fails = rows.filter((r) => r.level === "fail").length;
const warns = rows.filter((r) => r.level === "warn").length;
console.log(`=== 汇总：${rows.filter((r) => r.level === "pass").length} 通过 / ${warns} 待办 / ${fails} 阻断 ===`);
process.exit(fails > 0 ? 2 : warns > 0 ? 1 : 0);
