import test from "node:test";
import assert from "node:assert/strict";

import {
  formatUpdaterError,
  isNewerSemver,
  normalizeMobileRelease,
  settleSilentCheckStatus,
} from "./auto-updater-core.ts";

test("isNewerSemver compares patch/minor/major", () => {
  assert.equal(isNewerSemver("1.2.2", "1.2.1"), true);
  assert.equal(isNewerSemver("1.3.0", "1.2.9"), true);
  assert.equal(isNewerSemver("2.0.0", "1.9.9"), true);
  assert.equal(isNewerSemver("1.2.1", "1.2.1"), false);
  assert.equal(isNewerSemver("1.2.0", "1.2.1"), false);
});

test("isNewerSemver accepts v-prefixed tags", () => {
  assert.equal(isNewerSemver("v1.2.2", "1.2.1"), true);
  assert.equal(isNewerSemver("1.2.2", "v1.2.1"), true);
});

test("normalizeMobileRelease returns null when release is not newer", () => {
  const result = normalizeMobileRelease({ tag_name: "v1.2.1" }, "1.2.1");
  assert.equal(result, null);
});

test("normalizeMobileRelease extracts apk asset and metadata", () => {
  const result = normalizeMobileRelease(
    {
      tag_name: "v1.3.0",
      body: "Notes",
      published_at: "2026-01-01T00:00:00Z",
      html_url: "https://example.test/release",
      assets: [
        { name: "Threadboard-1.3.0.msi", browser_download_url: "https://example.test/app.msi" },
        {
          name: "Threadboard-1.3.0.apk",
          browser_download_url: "https://example.test/app.apk",
        },
      ],
    },
    "1.2.1",
  );

  assert.deepEqual(result, {
    tag: "v1.3.0",
    version: "1.3.0",
    notes: "Notes",
    publishedAt: "2026-01-01T00:00:00Z",
    htmlUrl: "https://example.test/release",
    apkUrl: "https://example.test/app.apk",
    apkName: "Threadboard-1.3.0.apk",
  });
});

test("normalizeMobileRelease rejects missing tag", () => {
  assert.throws(() => normalizeMobileRelease({}, "1.0.0"), /No published release tag/);
});

test("formatUpdaterError maps misconfiguration to actionable message", () => {
  assert.match(
    formatUpdaterError(new Error("updater pubkey not configured")),
    /Automatic updates aren't configured/,
  );
});

test("formatUpdaterError maps network failures", () => {
  assert.match(
    formatUpdaterError(new Error("network timed out")),
    /Couldn't reach the update server/,
  );
});

test("settleSilentCheckStatus keeps actionable update states", () => {
  const idle = { phase: "idle" };
  assert.deepEqual(settleSilentCheckStatus({ phase: "ready" }, idle), { phase: "ready" });
  assert.deepEqual(settleSilentCheckStatus({ phase: "available" }, idle), { phase: "available" });
  assert.deepEqual(settleSilentCheckStatus({ phase: "downloading" }, idle), {
    phase: "downloading",
  });
});

test("settleSilentCheckStatus clears stuck checking/error states", () => {
  const idle = { phase: "idle" };
  assert.deepEqual(settleSilentCheckStatus({ phase: "checking" }, idle), idle);
  assert.deepEqual(settleSilentCheckStatus({ phase: "error" }, idle), idle);
  assert.deepEqual(settleSilentCheckStatus({ phase: "up-to-date" }, idle), idle);
});
