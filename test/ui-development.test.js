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

test("правила UI/MVC/MVVM по умолчанию выключены и управляются отдельно", async () => {
  await withConfig(async (config) => {
    const configPath = path.join(config, "opencode.json");
    await writeFile(configPath, JSON.stringify({ model: "test/model", instructions: ["team.md"] }));

    assert.equal(invoke(config, "ui", "status").stdout, "Правила разработки UI/MVC/MVVM отключены.\n");
    const enabled = invoke(config, "ui", "enable");
    assert.equal(enabled.status, 0, enabled.stderr);
    let openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    const uiPath = path.join(config, "skill-lib", "core", "ui-development.md").replaceAll(path.sep, "/");
    assert.deepEqual(openCodeConfig.instructions, ["team.md", uiPath]);
    assert.equal(openCodeConfig.model, "test/model");
    const uiRules = await readFile(uiPath, "utf8");
    assert.match(uiRules, /MVC\/MVVM для UI/);
    assert.match(uiRules, /Controller — UI-компонент/);
    assert.equal(invoke(config, "ui", "status").stdout, "Правила разработки UI/MVC/MVVM включены.\n");

    const disabled = invoke(config, "ui", "disable");
    assert.equal(disabled.status, 0, disabled.stderr);
    openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    assert.deepEqual(openCodeConfig.instructions, ["team.md"]);
    assert.equal(invoke(config, "ui", "status").stdout, "Правила разработки UI/MVC/MVVM отключены.\n");
  });
});
