import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

async function withConfig(run) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "skill-lib-test-"));
  try {
    await run(temporary);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

function invoke(config, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

test("показывает каталог", async () => {
  await withConfig(async (config) => {
    const result = invoke(config, "list");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /agent-self-reflection/);
    assert.match(result.stdout, /code-review-workflow/);
  });
});

test("включает, отключает и повторно обнаруживает глобальную основную инструкцию", async () => {
  await withConfig(async (config) => {
    const configPath = path.join(config, "opencode.json");
    await writeFile(configPath, JSON.stringify({ model: "test/model", instructions: ["team.md"] }));

    const installed = invoke(config, "install", "agent-self-reflection");
    assert.equal(installed.status, 0, installed.stderr);
    let openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    const corePath = path.join(config, "skill-lib", "core", "session-scope.md").replaceAll(path.sep, "/");
    assert.deepEqual(openCodeConfig.instructions, ["team.md", corePath]);
    assert.equal(openCodeConfig.model, "test/model");
    assert.match(await readFile(corePath, "utf8"), /Дополнительные пожелания/);
    assert.match(await readFile(path.join(config, "AGENTS.md"), "utf8"), /skill-lib:core-discovery/);

    const disabled = invoke(config, "core", "disable");
    assert.equal(disabled.status, 0, disabled.stderr);
    openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    assert.deepEqual(openCodeConfig.instructions, ["team.md"]);
    assert.equal((await readFile(corePath, "utf8")).length > 0, true);
    assert.equal(invoke(config, "core", "status").stdout, "Основные инструкции отключены.\n");

    const enabled = invoke(config, "core", "enable");
    assert.equal(enabled.status, 0, enabled.stderr);
    openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    assert.deepEqual(openCodeConfig.instructions, ["team.md", corePath]);
    assert.equal(invoke(config, "core", "status").stdout, "Основные инструкции включены.\n");
  });
});

test("устанавливает, обновляет и удаляет управляемый скилл", async () => {
  await withConfig(async (config) => {
    const installed = invoke(config, "install", "agent-self-reflection");
    assert.equal(installed.status, 0, installed.stderr);
    const skillPath = path.join(config, "skills", "agent-self-reflection", "SKILL.md");
    assert.match(await readFile(skillPath, "utf8"), /name: agent-self-reflection/);

    const updated = invoke(config, "update", "agent-self-reflection");
    assert.equal(updated.status, 0, updated.stderr);

    const removed = invoke(config, "remove", "agent-self-reflection");
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(invoke(config, "installed").stdout, "Скиллы skill-lib не установлены.\n");
  });
});

test("не перезаписывает скилл, которым библиотека не управляет", async () => {
  await withConfig(async (config) => {
    const destination = path.join(config, "skills", "agent-self-reflection");
    await mkdir(destination, { recursive: true });
    await writeFile(path.join(destination, "SKILL.md"), "пользовательский файл\n");

    const result = invoke(config, "install", "agent-self-reflection");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /не управляется skill-lib/);
    assert.equal(await readFile(path.join(destination, "SKILL.md"), "utf8"), "пользовательский файл\n");
  });
});

test("устанавливает скилл в пустой каталог, не затрагивая сторонние файлы", async () => {
  await withConfig(async (config) => {
    const destination = path.join(config, "skills", "agent-self-reflection");
    await mkdir(destination, { recursive: true });
    const result = invoke(config, "install", "agent-self-reflection");
    assert.equal(result.status, 0, result.stderr);
    assert.match(await readFile(path.join(destination, "SKILL.md"), "utf8"), /name: agent-self-reflection/);
  });
});

test("не удаляет локально изменённый управляемый скилл", async () => {
  await withConfig(async (config) => {
    const installed = invoke(config, "install", "agent-self-reflection");
    assert.equal(installed.status, 0, installed.stderr);
    const skillPath = path.join(config, "skills", "agent-self-reflection", "SKILL.md");
    await writeFile(skillPath, "локальное изменение\n");

    const removed = invoke(config, "remove", "agent-self-reflection");
    assert.notEqual(removed.status, 0);
    assert.match(removed.stderr, /обнаружены локальные изменения/);
    assert.equal(await readFile(skillPath, "utf8"), "локальное изменение\n");
  });
});
