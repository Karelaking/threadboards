import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_PATH = path.join(ROOT, "lib", "generated-changelog.json");
const PKG_PATH = path.join(ROOT, "package.json");
const CHANGELOG_PATH = path.join(ROOT, "CHANGELOG.md");

const GROUP_PARSERS = [
  { re: /^feat/i, name: "Features" },
  { re: /^fix/i, name: "Bug Fixes" },
  { re: /^perf/i, name: "Performance" },
  { re: /^refactor/i, name: "Refactoring" },
  { re: /^doc/i, name: "Documentation" },
  { re: /^style/i, name: "Styling" },
  { re: /^test/i, name: "Testing" },
  { re: /^build/i, name: "Build" },
  { re: /^ci/i, name: "CI" },
  { re: /^chore\((?:release|changelog)\)/i, skip: true },
  { re: /^chore/i, name: "Maintenance" },
];

const GROUP_ORDER = GROUP_PARSERS.filter((g) => !g.skip).map((g) => g.name);
const CONV_RE = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/i;

function upperFirst(text) {
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function classifyCommit(subject) {
  const trimmed = subject.trim();
  if (!trimmed) return null;
  for (const parser of GROUP_PARSERS) {
    if (parser.re.test(trimmed)) {
      if (parser.skip) return null;
      const m = trimmed.match(CONV_RE);
      return {
        group: parser.name,
        scope: m?.[2]?.trim() || undefined,
        breaking: Boolean(m?.[3]),
        message: upperFirst((m?.[4] ?? trimmed).trim()),
      };
    }
  }
  return null;
}

function groupItems(rawSubjects) {
  const buckets = new Map();
  for (const subject of rawSubjects) {
    const parsed = classifyCommit(subject);
    if (!parsed) continue;
    const list = buckets.get(parsed.group) ?? [];
    list.push({
      ...(parsed.scope ? { scope: parsed.scope } : {}),
      ...(parsed.breaking ? { breaking: true } : {}),
      message: parsed.message,
    });
    buckets.set(parsed.group, list);
  }
  const groups = [];
  for (const name of GROUP_ORDER) {
    const items = buckets.get(name);
    if (items && items.length > 0) {
      groups.push({ name, items });
    }
  }
  return groups;
}

function runGit(args) {
  return execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function buildFromGit(currentVersion) {
  const tagLines = runGit([
    "tag",
    "--list",
    "v[0-9]*",
    "--sort=-version:refname",
    "--format=%(refname:short)\t%(creatordate:short)",
  ])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (tagLines.length === 0) return null;

  const tags = tagLines.map((line) => {
    const [tag, date] = line.split("\t");
    return { tag, date: date || "" };
  });

  const releases = [];
  for (let i = 0; i < tags.length && releases.length < 15; i++) {
    const { tag, date } = tags[i];
    const prevTag = tags[i + 1]?.tag;
    const range = prevTag ? `${prevTag}..${tag}` : tag;
    let subjects = [];
    try {
      subjects = runGit(["log", range, "--no-merges", "--format=%s"])
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    } catch {
      subjects = [];
    }
    const groups = groupItems(subjects);
    releases.push({
      version: tag.replace(/^v/, ""),
      tag,
      date,
      groups,
    });
  }

  // If HEAD has unreleased commits beyond the latest tag, attach them cleanly.
  const latestTag = tags[0]?.tag;
  if (latestTag && !releases.some((r) => r.version === currentVersion)) {
    try {
      const subjects = runGit(["log", `${latestTag}..HEAD`, "--no-merges", "--format=%s"])
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const groups = groupItems(subjects);
      if (groups.length > 0) {
        releases.unshift({
          version: currentVersion,
          tag: `v${currentVersion}`,
          date: new Date().toISOString().slice(0, 10),
          groups,
        });
      }
    } catch {
      // Ignore if HEAD lookup fails.
    }
  }

  return releases;
}

function buildFromChangelogMd() {
  if (!fs.existsSync(CHANGELOG_PATH)) return [];
  const raw = fs.readFileSync(CHANGELOG_PATH, "utf8");
  const releases = [];
  let current = null;
  let currentGroup = null;

  for (const line of raw.split(/\r?\n/)) {
    const verMatch = line.match(/^##\s+\[?v?([^\]\s]+)\]?(?:\s*-\s*(\d{4}-\d{2}-\d{2}))?/);
    if (verMatch) {
      if (current) releases.push(current);
      current = {
        version: verMatch[1],
        tag: `v${verMatch[1]}`,
        date: verMatch[2] || "",
        groups: [],
      };
      currentGroup = null;
      continue;
    }
    const grpMatch = line.match(/^###\s+(.+)$/);
    if (grpMatch && current) {
      currentGroup = { name: grpMatch[1].trim(), items: [] };
      current.groups.push(currentGroup);
      continue;
    }
    const itemMatch = line.match(
      /^[-*]\s+(?:\*\*([^:*]+):\*\*\s*)?(?:\[\*\*breaking\*\*\]\s*)?(.+)$/i,
    );
    if (itemMatch && current && currentGroup) {
      currentGroup.items.push({
        ...(itemMatch[1] ? { scope: itemMatch[1].trim() } : {}),
        ...(line.includes("[**breaking**]") ? { breaking: true } : {}),
        message: upperFirst(itemMatch[2].trim()),
      });
    }
  }
  if (current) releases.push(current);
  return releases;
}

function isShallowRepo() {
  try {
    return runGit(["rev-parse", "--is-shallow-repository"]).trim() === "true";
  } catch {
    return false;
  }
}

function readExistingChangelog() {
  if (!fs.existsSync(OUT_PATH)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(OUT_PATH, "utf8"));
    return Array.isArray(parsed?.releases) ? parsed : null;
  } catch {
    return null;
  }
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"));
  const currentVersion = String(pkg.version || "0.0.0");

  // On shallow CI checkouts, keep the committed generated-changelog.json instead of overwriting
  // it with empty git ranges or stale fallback entries.
  const existing = readExistingChangelog();
  if (
    isShallowRepo() &&
    existing &&
    existing.currentVersion === currentVersion &&
    existing.releases.some((r) => r.version === currentVersion && r.groups?.length > 0)
  ) {
    console.log(
      `Kept existing ${path.relative(ROOT, OUT_PATH)} (shallow repo, current v${currentVersion})`,
    );
    return;
  }

  let releases = null;
  try {
    releases = buildFromGit(currentVersion);
  } catch {
    releases = null;
  }
  if (!releases || releases.length === 0) {
    releases = buildFromChangelogMd();
  }
  if ((!releases || releases.length === 0) && existing?.releases?.length) {
    releases = existing.releases;
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    currentVersion,
    releases,
  };
  fs.writeFileSync(OUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(
    `Generated ${path.relative(ROOT, OUT_PATH)} (${releases.length} releases, current v${currentVersion})`,
  );
}

main();
