/**
 * anchor-apply-test：对**一棵显式指定的** @deepseek-ai 依赖树真打补丁，
 * 逐条给出 pending → applied / drifted 的判定。用来回答“这个 DSH 版本到底适配了没”。
 *
 * 用法：
 *   node scripts/anchor-apply-test.mjs "<aiBase>"             # 真打（建议先复制一份树）
 *   node scripts/anchor-apply-test.mjs "<aiBase>" --dry-run   # 只体检，不写盘
 *
 * aiBase = 包含 dsh-* 包的那一层，例如：
 *   桌面： "<安装根>\resources\app\dsh\node_modules\@deepseek-ai"
 *   npm ： "<临时目录>\node_modules\@deepseek-ai"
 *
 * 判定口径：
 *   landed  = 打完处于 applied / already 的补丁
 *   drift   = 体检时 pending（说明针眼在）但打完没变成 applied（说明针眼对上了却打不进去）
 *   skipped = 该版本原文没有这条针眼（旧版补丁在新版失锚，或本机没装那个包）
 *
 * 只读体检请用 scripts/anchor-check.mjs；这个脚本会改文件。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const aiBase = path.resolve(process.argv[2] || "");
const dryRun = process.argv.includes("--dry-run");

if (!process.argv[2] || !fs.existsSync(aiBase)) {
  console.error(
    'usage: node scripts/anchor-apply-test.mjs "<aiBase>" [--dry-run]\n' +
      '   aiBase 例：.upstream/check-0.2.2-rc.5/node_modules/@deepseek-ai',
  );
  process.exit(2);
}

const core = await import(pathToFileURL(path.join(root, "lib", "core.js")).href);

const before = await core.patchStatus(aiBase);
const summaryBefore = tally(before);

if (dryRun) {
  console.log(`aiBase : ${aiBase}`);
  console.log(`patches: ${core.ALL_PATCHES.length}`);
  console.log(`status : ${JSON.stringify(summaryBefore)}`);
  // pending 是“针眼在、还没打”，属正常；真正要盯的是针眼对不上或文件缺失。
  const broken = Object.entries(before)
    .filter(([, st]) => ["unmatched", "pattern_not_found", "missing_file"].includes(st))
    .map(([id, st]) => `#${id} ${nameOf(Number(id))} (${st})`);
  console.log(`针眼缺失/文件缺失: ${broken.length ? broken.join("; ") : "none"}`);
  console.log(
    `落点 = pending ${summaryBefore.pending ?? 0} + applied ${summaryBefore.applied ?? 0} = ` +
      `${(summaryBefore.pending ?? 0) + (summaryBefore.applied ?? 0)} / ${core.ALL_PATCHES.length}`,
  );
  process.exit(broken.length ? 1 : 0);
}

const report = await core.applyPatches(aiBase, core.ALL_PATCHES, { preserveClientBundles: false });
const after = await core.patchStatus(aiBase);
const sum = core.summarizeApplyReport(report);

const rows = core.ALL_PATCHES.map((p) => ({
  id: p.id,
  name: p.name,
  layer: p.layer || "",
  before: before[p.id] ?? "?",
  after: after[p.id] ?? "?",
}));

const landed = rows.filter((r) => r.after === "applied" || r.after === "already");
const drift = rows.filter((r) => r.before === "pending" && !(r.after === "applied" || r.after === "already"));
const untouched = rows.filter((r) => r.before !== "pending" && !(r.after === "applied" || r.after === "already"));

console.log(`aiBase : ${aiBase}`);
console.log(
  `patches=${rows.length}  landed=${landed.length}  drift=${drift.length}  other=${untouched.length}`,
);
console.log(
  `summary: applied=${sum.applied} failed=${sum.failed.length} skipped=${sum.skipped ?? "-"} unmatched=${sum.unmatched ?? "-"}`,
);
console.log(`status : ${JSON.stringify(tally(after))}`);

if (drift.length) {
  console.log("\n=== DRIFT（体检时 pending，打完没落进去：针眼对上了但补丁没写进去）===");
  for (const d of drift) console.log(`  #${d.id}\t${d.name}\t[${d.layer}]\t${d.before} -> ${d.after}`);
}
if (sum.failed?.length) {
  console.log("\n=== FAILED ===");
  for (const f of sum.failed) {
    console.log(`  #${f.id ?? f.patch_id} ${f.name ?? ""} ${f.status ?? ""} ${f.reason ?? f.error ?? ""}`);
  }
}
if (untouched.length) {
  console.log("\n=== 本来就没落点（na / skipped / missing_file：该版本没有这个目标或这条针眼）===");
  for (const u of untouched) console.log(`  #${u.id}\t${u.name}\t${u.before} -> ${u.after}`);
}

console.log(
  `\n${
    drift.length === 0
      ? "OK：0 drift"
      : "WARN：有 drift，见上表"
  }`,
);
process.exit(drift.length === 0 ? 0 : 1);

function tally(map) {
  const out = {};
  for (const st of Object.values(map)) out[st] = (out[st] || 0) + 1;
  return out;
}

function nameOf(id) {
  return core.ALL_PATCHES.find((p) => p.id === id)?.name ?? "";
}
