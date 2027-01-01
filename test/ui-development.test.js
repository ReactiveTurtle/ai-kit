import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

async function withConfig(run) {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-ui-test-"));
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

function invokeAt(config, cwd, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

test("правила UI/MVC/MVVM управляются общей установкой компонента", async () => {
  await withConfig(async (config) => {
    const configPath = path.join(config, "opencode.json");
    await writeFile(configPath, JSON.stringify({ model: "test/model", instructions: ["team.md"] }));

    const enabled = invoke(config, "install", "ui-development", "--global");
    assert.equal(enabled.status, 0, enabled.stderr);
    let openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    const uiPath = path.join(config, "skill-lib", "core", "ui-development.md").replaceAll(path.sep, "/");
    assert.deepEqual(openCodeConfig.instructions, ["team.md", uiPath]);
    assert.equal(openCodeConfig.model, "test/model");
    const uiRules = await readFile(uiPath, "utf8");
    assert.match(uiRules, /MVC\/MVVM для UI/);
    assert.match(uiRules, /Controller — UI-компонент/);
    assert.ok(openCodeConfig.instructions.includes(uiPath));

    const disabled = invoke(config, "uninstall", "ui-development", "--global");
    assert.equal(disabled.status, 0, disabled.stderr);
    openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    assert.deepEqual(openCodeConfig.instructions, ["team.md"]);
  });
});

test("инструкция UI устанавливается локально в проект и снимается общей командой", async () => {
  await withConfig(async (config) => {
    const project = await mkdtemp(path.join(os.tmpdir(), "skill-lib-ui-project-"));
    try {
      await writeFile(path.join(project, "opencode.json"), "{}\n");
      const installed = invokeAt(config, project, "install", "ui-development", "--local");
      assert.equal(installed.status, 0, installed.stderr);
      const configPath = path.join(project, ".opencode", "opencode.json");
      const openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
      assert.equal(openCodeConfig.instructions.length, 1);
      assert.match(openCodeConfig.instructions[0], /ui-development\.md$/);

      const removed = invokeAt(config, project, "uninstall", "ui-development", "--local");
      assert.equal(removed.status, 0, removed.stderr);
      const updatedConfig = JSON.parse(await readFile(configPath, "utf8"));
      assert.deepEqual(updatedConfig.instructions, []);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });
});
