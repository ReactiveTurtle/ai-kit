import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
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
  return invokeAt(config, process.cwd(), ...args);
}

function invokeAt(config, cwd, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

test("показывает каталог", async () => {
  await withConfig(async (config) => {
    const result = invoke(config, "list");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\+[-+]+\+/);
    assert.match(result.stdout, /\|\s*ID\s*\|.*Тип.*Статус/);
    assert.match(result.stdout, /выключен/);
    assert.match(result.stdout, /agent-self-reflection/);
    assert.match(result.stdout, /\|\s*agent-self-reflection\s*\|\s*скилл\s*\|/);
    assert.match(result.stdout, /\|\s*agent-self-improvement\s*\|\s*плагин, скилл\s*\|/);
    assert.match(result.stdout, /\|\s*session-scope\s*\|\s*правило\s*\|/);
    assert.match(result.stdout, /domain-terms/);
    assert.match(result.stdout, /code-review-workflow/);
  });
});
test("показывает статусы цветом и не добавляет ANSI при NO_COLOR", async () => {
  await withConfig(async (config) => {
    const installed = invoke(config, "install", "agent-self-reflection", "--global");
    assert.equal(installed.status, 0, installed.stderr);

    const colorEnv = { ...process.env };
    delete colorEnv.NO_COLOR;
    const colored = spawnSync(process.execPath, [cli, "list"], {
      encoding: "utf8",
      env: { ...colorEnv, SKILL_LIB_OPENCODE_CONFIG: config, FORCE_COLOR: "1" },
    });
    assert.equal(colored.status, 0, colored.stderr);
    assert.match(colored.stdout, /\u001b\[32mвключён · глобально\u001b\[0m/);
    assert.match(colored.stdout, /\u001b\[31mвыключен\u001b\[0m/);
    assert.match(colored.stdout, /\u001b\[32mскилл\u001b\[0m/);
    assert.match(colored.stdout, /\u001b\[35mплагин\u001b\[0m/);
    assert.match(colored.stdout, /\u001b\[36mправило\u001b\[0m/);

    const plain = spawnSync(process.execPath, [cli, "list"], {
      encoding: "utf8",
      env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config, FORCE_COLOR: "1", NO_COLOR: "1" },
    });
    assert.equal(plain.status, 0, plain.stderr);
    assert.doesNotMatch(plain.stdout, /\u001b\[/);
  });
});
test("распознаёт инструкцию, подключённую напрямую через opencode.json", async () => {
  await withConfig(async (config) => {
    const instructionPath = path.join(config, "skill-lib", "core", "session-scope.md");
    await mkdir(path.dirname(instructionPath), { recursive: true });
    await writeFile(instructionPath, "# session-scope\n");
    await writeFile(path.join(config, "opencode.json"), JSON.stringify({
      instructions: [instructionPath.replaceAll(path.sep, "/")],
    }));

    const result = invoke(config, "list");
    assert.equal(result.status, 0, result.stderr);
    const sessionScopeRow = result.stdout.split("\n").find((line) => line.includes("| session-scope"));
    assert.match(sessionScopeRow, /включён · глобально/);

    const removed = invoke(config, "uninstall", "--all", "--global");
    assert.equal(removed.status, 0, removed.stderr);
    const updatedConfig = JSON.parse(await readFile(path.join(config, "opencode.json"), "utf8"));
    assert.deepEqual(updatedConfig.instructions, []);
  });
});
test("локальная установка требует конфиг OpenCode в текущем проекте", async () => {
  await withConfig(async (config) => {
    const projectWithoutConfig = path.join(config, "project-without-config");
    await mkdir(projectWithoutConfig, { recursive: true });

    const rejected = invokeAt(config, projectWithoutConfig, "install", "agent-self-reflection", "--local");
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /нужен конфиг OpenCode/);
    assert.equal(await exists(path.join(projectWithoutConfig, ".opencode")), false);

    await writeFile(path.join(projectWithoutConfig, "opencode.json"), "{}\n");
    const rootConfigInstall = invokeAt(config, projectWithoutConfig, "install", "agent-self-reflection", "--local");
    assert.equal(rootConfigInstall.status, 0, rootConfigInstall.stderr);

    const hiddenConfigProject = path.join(config, "project-with-hidden-config");
    const hiddenConfigDirectory = path.join(hiddenConfigProject, ".opencode");
    await mkdir(hiddenConfigDirectory, { recursive: true });
    await writeFile(path.join(hiddenConfigDirectory, "opencode.json"), "{}\n");
    const hiddenConfigInstall = invokeAt(config, hiddenConfigProject, "install", "agent-self-reflection", "--local");
    assert.equal(hiddenConfigInstall.status, 0, hiddenConfigInstall.stderr);

    const jsoncProject = path.join(config, "project-with-jsonc-config");
    await mkdir(jsoncProject, { recursive: true });
    await writeFile(path.join(jsoncProject, "opencode.jsonc"), "{\n}\n");
    const jsoncInstall = invokeAt(config, jsoncProject, "install", "agent-self-reflection", "--local");
    assert.equal(jsoncInstall.status, 0, jsoncInstall.stderr);
  });
});
test("устанавливает все компоненты в выбранных scope через --all", async () => {
  await withConfig(async (config) => {
    const project = path.join(config, "project");
    await mkdir(project, { recursive: true });
    await writeFile(path.join(project, "opencode.json"), "{}\n");

    const globalInstall = invoke(config, "install", "--all", "--global");
    assert.equal(globalInstall.status, 0, globalInstall.stderr);
    const localInstall = invokeAt(config, project, "install", "--all", "--local");
    assert.equal(localInstall.status, 0, localInstall.stderr);

    const installed = invoke(config, "installed");
    assert.equal(installed.status, 0, installed.stderr);
    const catalog = JSON.parse(await readFile(path.join(root, "catalog.json"), "utf8"));
    for (const entry of [...catalog.skills, ...(catalog.components ?? [])]) {
      const rows = installed.stdout.split("\n").filter((line) => line.includes(entry.id));
      assert.equal(rows.length, 2, `Ожидались две установки ${entry.id}`);
      assert.ok(rows.some((line) => line.includes("глобально")), entry.id);
      assert.ok(rows.some((line) => line.includes("локально")), entry.id);
    }

    const expectedIDs = [...catalog.skills, ...(catalog.components ?? [])]
      .map((entry) => entry.id)
      .sort();
    const globalLock = JSON.parse(await readFile(path.join(config, "skill-lib.lock.json"), "utf8"));
    const projectLock = JSON.parse(await readFile(path.join(project, "skill-lib.lock.json"), "utf8"));
    assert.deepEqual(Object.keys(globalLock.packages).sort(), expectedIDs);
    assert.deepEqual(Object.keys(projectLock.packages).sort(), expectedIDs);
    assert.equal(globalLock.packages["domain-terms"].version, "1.0.0");
    assert.match(globalLock.packages["domain-terms"].hashes.skillSha256, /^[a-f0-9]{64}$/);
    assert.match(globalLock.packages["domain-terms"].hashes.pluginSha256, /^[a-f0-9]{64}$/);
    assert.match(globalLock.packages["session-scope"].hashes.instructionSha256, /^[a-f0-9]{64}$/);
    assert.match(globalLock.packages["agent-self-improvement"].hashes.pluginSha256, /^[a-f0-9]{64}$/);
    assert.match(globalLock.packages["agent-self-improvement"].hashes.skillSha256, /^[a-f0-9]{64}$/);
  });
});
test("uninstall --all без установок завершается, а с ID отклоняется", async () => {
  await withConfig(async (config) => {
    const empty = invoke(config, "uninstall", "--all", "--global");
    assert.equal(empty.status, 0, empty.stderr);
    assert.match(empty.stdout, /нет управляемых пакетов/);

    for (const command of ["install", "uninstall"]) {
      const mixed = invoke(config, command, "--all", "agent-self-reflection", "--global");
      assert.notEqual(mixed.status, 0);
      assert.match(mixed.stderr, /нельзя использовать вместе с идентификаторами/);
    }
  });
});
test("удаляет все управляемые глобальные компоненты через --all", async () => {
  await withConfig(async (config) => {
    const installed = invoke(
      config,
      "install",
      "agent-self-reflection",
      "agent-self-improvement",
      "session-scope",
      "--global",
    );
    assert.equal(installed.status, 0, installed.stderr);

    const removed = invoke(config, "uninstall", "--all", "--global");
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(invoke(config, "installed").stdout, "Пакеты skill-lib не установлены.\n");
    assert.deepEqual(
      JSON.parse(await readFile(path.join(config, "skill-lib.lock.json"), "utf8")).packages,
      {},
    );
    assert.equal(await exists(path.join(config, "skills", "agent-self-reflection")), false);
    assert.equal(await exists(path.join(config, "skills", "agent-self-improvement")), false);
    assert.equal(await exists(path.join(config, "plugins", "skill-lib-self-improvement.ts")), false);
    const openCodeConfig = JSON.parse(await readFile(path.join(config, "opencode.json"), "utf8"));
    assert.deepEqual(openCodeConfig.instructions, []);
  });
});
test("локальный --all удаляет компоненты только из текущего проекта", async () => {
  await withConfig(async (config) => {
    const firstProject = path.join(config, "first-project");
    const secondProject = path.join(config, "second-project");
    await mkdir(firstProject, { recursive: true });
    await mkdir(secondProject, { recursive: true });
    await writeFile(path.join(firstProject, "opencode.json"), "{}\n");
    await mkdir(path.join(secondProject, ".opencode"), { recursive: true });
    await writeFile(path.join(secondProject, ".opencode", "opencode.json"), "{}\n");

    const firstInstall = invokeAt(config, firstProject, "install", "agent-self-reflection", "session-scope", "--local");
    assert.equal(firstInstall.status, 0, firstInstall.stderr);
    const secondInstall = invokeAt(config, secondProject, "install", "agent-self-reflection", "--local");
    assert.equal(secondInstall.status, 0, secondInstall.stderr);

    const removed = invokeAt(config, firstProject, "uninstall", "--all", "--local");
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(await exists(path.join(firstProject, ".opencode", "skills", "agent-self-reflection")), false);
    assert.equal(await exists(path.join(firstProject, ".opencode", "skill-lib", "core", "session-scope.md")), true);
    const firstConfig = JSON.parse(await readFile(path.join(firstProject, ".opencode", "opencode.json"), "utf8"));
    assert.deepEqual(firstConfig.instructions, []);
    assert.equal(await exists(path.join(secondProject, ".opencode", "skills", "agent-self-reflection")), true);
  });
});
test("устанавливает domain-terms по идентификатору", async () => {
  await withConfig(async (config) => {
    const installed = invoke(config, "install", "domain-terms", "--global");
    assert.equal(installed.status, 0, installed.stderr);
    assert.match(await readFile(path.join(config, "skills", "domain-terms", "SKILL.md"), "utf8"), /name: domain-terms/);
    assert.match(invoke(config, "installed").stdout, /domain-terms/);
  });
});

test("включает, отключает и повторно обнаруживает глобальную основную инструкцию", async () => {
  await withConfig(async (config) => {
    const configPath = path.join(config, "opencode.json");
    await writeFile(configPath, JSON.stringify({ model: "test/model", instructions: ["team.md"] }));

    const installed = invoke(config, "install", "agent-self-reflection", "session-scope", "--global");
    assert.equal(installed.status, 0, installed.stderr);
    let openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    const corePath = path.join(config, "skill-lib", "core", "session-scope.md").replaceAll(path.sep, "/");
    assert.deepEqual(openCodeConfig.instructions, ["team.md", corePath]);
    assert.equal(openCodeConfig.model, "test/model");
    assert.match(await readFile(corePath, "utf8"), /Дополнительные пожелания/);
    assert.match(await readFile(path.join(config, "AGENTS.md"), "utf8"), /skill-lib:core-discovery/);

    const disabled = invoke(config, "uninstall", "session-scope", "--global");
    assert.equal(disabled.status, 0, disabled.stderr);
    openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    assert.deepEqual(openCodeConfig.instructions, ["team.md"]);
    assert.equal((await readFile(corePath, "utf8")).length > 0, true);
    const enabled = invoke(config, "install", "session-scope", "--global");
    assert.equal(enabled.status, 0, enabled.stderr);
    openCodeConfig = JSON.parse(await readFile(configPath, "utf8"));
    assert.deepEqual(openCodeConfig.instructions, ["team.md", corePath]);
  });
});

test("устанавливает, обновляет и удаляет управляемый скилл", async () => {
  await withConfig(async (config) => {
    const installed = invoke(config, "install", "agent-self-reflection", "--global");
    assert.equal(installed.status, 0, installed.stderr);
    const installedList = invoke(config, "installed");
    assert.equal(installedList.status, 0, installedList.stderr);
    assert.match(installedList.stdout, /\|\s*ID\s*\|.*Область.*Версия/);
    assert.match(installedList.stdout, /agent-self-reflection/);
    assert.match(installedList.stdout, /глобально/);
    const skillPath = path.join(config, "skills", "agent-self-reflection", "SKILL.md");
    assert.match(await readFile(skillPath, "utf8"), /name: agent-self-reflection/);

    const updated = invoke(config, "update", "agent-self-reflection");
    assert.equal(updated.status, 0, updated.stderr);

    const removed = invoke(config, "uninstall", "agent-self-reflection", "--global");
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(invoke(config, "installed").stdout, "Пакеты skill-lib не установлены.\n");
  });
});

test("не перезаписывает скилл, которым библиотека не управляет", async () => {
  await withConfig(async (config) => {
    const destination = path.join(config, "skills", "agent-self-reflection");
    await mkdir(destination, { recursive: true });
    await writeFile(path.join(destination, "SKILL.md"), "пользовательский файл\n");

    const result = invoke(config, "install", "agent-self-reflection", "--global");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /не управляется skill-lib/);
    assert.equal(await readFile(path.join(destination, "SKILL.md"), "utf8"), "пользовательский файл\n");
  });
});

test("устанавливает скилл в пустой каталог, не затрагивая сторонние файлы", async () => {
  await withConfig(async (config) => {
    const destination = path.join(config, "skills", "agent-self-reflection");
    await mkdir(destination, { recursive: true });
    const result = invoke(config, "install", "agent-self-reflection", "--global");
    assert.equal(result.status, 0, result.stderr);
    assert.match(await readFile(path.join(destination, "SKILL.md"), "utf8"), /name: agent-self-reflection/);
  });
});

test("не удаляет локально изменённый управляемый скилл", async () => {
  await withConfig(async (config) => {
    const installed = invoke(config, "install", "agent-self-reflection", "--global");
    assert.equal(installed.status, 0, installed.stderr);
    const skillPath = path.join(config, "skills", "agent-self-reflection", "SKILL.md");
    await writeFile(skillPath, "локальное изменение\n");

    const removed = invoke(config, "uninstall", "agent-self-reflection", "--global");
    assert.notEqual(removed.status, 0);
    assert.match(removed.stderr, /обнаружены локальные изменения/);
    assert.equal(await readFile(skillPath, "utf8"), "локальное изменение\n");
  });
});
