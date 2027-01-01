import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

async function withConfig(run) {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-scope-test-"));
  try {
    await run(config);
  } finally {
    await rm(config, { recursive: true, force: true });
  }
}

function invoke(config, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

test("install и uninstall требуют явно заданный scope", async () => {
  await withConfig(async (config) => {
    const missingInstallScope = invoke(config, "install", "agent-self-reflection");
    assert.notEqual(missingInstallScope.status, 0);
    assert.match(missingInstallScope.stderr, /обязательно укажи scope: --local или --global/);

    const globalInstall = invoke(config, "install", "agent-self-reflection", "--global");
    assert.equal(globalInstall.status, 0, globalInstall.stderr);

    const missingUninstallScope = invoke(config, "uninstall", "agent-self-reflection");
    assert.notEqual(missingUninstallScope.status, 0);
    assert.match(missingUninstallScope.stderr, /обязательно укажи scope: --local или --global/);
    const installedSkill = await readFile(path.join(config, "skills", "agent-self-reflection", "SKILL.md"), "utf8");
    assert.match(installedSkill, /name: agent-self-reflection/);
  });
});
