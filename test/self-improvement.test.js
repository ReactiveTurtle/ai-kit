import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

function invoke(config, cwd, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

test("self-improvement устанавливается и удаляется общими командами в обоих scope", async () => {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-self-config-"));
  const project = await mkdtemp(path.join(os.tmpdir(), "skill-lib-self-project-"));
  try {
    const globalInstall = invoke(config, project, "install", "agent-self-improvement", "--global");
    assert.equal(globalInstall.status, 0, globalInstall.stderr);

    const localInstall = invoke(config, project, "install", "agent-self-improvement", "--local");
    assert.equal(localInstall.status, 0, localInstall.stderr);

    const globalPlugin = path.join(config, "plugins", "skill-lib-self-improvement.ts");
    const globalSkill = path.join(config, "skills", "agent-self-improvement", "SKILL.md");
    const localPlugin = path.join(project, ".opencode", "plugins", "skill-lib-self-improvement.ts");
    const localSkill = path.join(project, ".opencode", "skills", "agent-self-improvement", "SKILL.md");
    await Promise.all([writeFile(globalPlugin, "outdated\n"), writeFile(localPlugin, "outdated\n")]);
    const updated = invoke(config, project, "update", "--force");
    assert.equal(updated.status, 0, updated.stderr);
    const sourcePlugin = await readFile(path.join(root, "plugins", "self-improvement.ts"), "utf8");
    assert.equal(await readFile(globalPlugin, "utf8"), sourcePlugin);
    assert.equal(await readFile(localPlugin, "utf8"), sourcePlugin);
    assert.match(await readFile(globalPlugin, "utf8"), /skill-lib\.self-improvement/);
    assert.match(await readFile(globalSkill, "utf8"), /Проверка каждого сообщения/);
    assert.match(await readFile(localPlugin, "utf8"), /skill-lib\.self-improvement/);
    assert.match(await readFile(localSkill, "utf8"), /Проверка каждого сообщения/);

    const globalUninstall = invoke(config, project, "uninstall", "agent-self-improvement", "--global");
    assert.equal(globalUninstall.status, 0, globalUninstall.stderr);
    assert.match(await readFile(localPlugin, "utf8"), /skill-lib\.self-improvement/);
    assert.match(await readFile(localSkill, "utf8"), /Проверка каждого сообщения/);
  } finally {
    await rm(config, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});
