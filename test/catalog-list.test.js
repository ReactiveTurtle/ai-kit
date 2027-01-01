import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

async function withContext(run) {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-catalog-config-"));
  const project = await mkdtemp(path.join(os.tmpdir(), "skill-lib-catalog-project-"));
  try {
    await run(config, project);
  } finally {
    await Promise.all([
      rm(config, { recursive: true, force: true }),
      rm(project, { recursive: true, force: true }),
    ]);
  }
}

function invoke(config, project, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: project,
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

test("list автоматически определяет типы и выводит их через запятую с разными цветами", async () => {
  await withContext(async (config, project) => {
    const colorEnv = { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config, FORCE_COLOR: "1" };
    delete colorEnv.NO_COLOR;
    const colored = spawnSync(process.execPath, [cli, "list"], {
      cwd: project,
      encoding: "utf8",
      env: colorEnv,
    });
    assert.equal(colored.status, 0, colored.stderr);
    assert.match(colored.stdout, /\u001b\[32mскилл\u001b\[0m/);
    assert.match(colored.stdout, /\u001b\[35mплагин\u001b\[0m/);
    assert.match(colored.stdout, /\u001b\[36mправило\u001b\[0m/);

    const plain = spawnSync(process.execPath, [cli, "list"], {
      cwd: project,
      encoding: "utf8",
      env: { ...colorEnv, NO_COLOR: "1" },
    });
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /\|\s*ID\s*\|.*Тип.*Версия.*Статус/);
    assert.match(plain.stdout, /\|\s*agent-self-reflection\s*\|\s*скилл\s*\|/);
    assert.match(plain.stdout, /\|\s*session-scope\s*\|\s*правило\s*\|/);
    assert.match(plain.stdout, /\|\s*agent-self-improvement\s*\|\s*плагин, скилл\s*\|/);
    assert.doesNotMatch(plain.stdout, /\u001b\[/);
  });
});

test("list показывает все области установки компонента", async () => {
  await withContext(async (config, project) => {
    const globalInstall = invoke(config, project, "install", "agent-self-reflection", "--global");
    assert.equal(globalInstall.status, 0, globalInstall.stderr);
    await writeFile(path.join(project, "opencode.json"), "{}\n");
    const localInstall = invoke(config, project, "install", "agent-self-reflection", "--local");
    assert.equal(localInstall.status, 0, localInstall.stderr);

    const listed = invoke(config, project, "list");
    assert.equal(listed.status, 0, listed.stderr);
    const skillRow = listed.stdout.split("\n").find((line) => line.includes("| agent-self-reflection"));
    assert.match(skillRow, /включён · глобально, локально/);

    const installed = invoke(config, project, "installed");
    assert.equal(installed.status, 0, installed.stderr);
    assert.match(installed.stdout, /\|\s*ID\s*\|.*Область.*Версия/);
    const installedRows = installed.stdout.split("\n").filter((line) => line.includes("| agent-self-reflection"));
    assert.equal(installedRows.length, 2);
    assert.match(installedRows[0], /глобально/);
    assert.match(installedRows[1], /локально/);
  });
});

test("list не показывает локальные установки из других проектов", async () => {
  await withContext(async (config, project) => {
    const otherProject = path.join(project, "other-project");
    await mkdir(otherProject, { recursive: true });
    await writeFile(path.join(otherProject, "opencode.json"), "{}\n");

    const installed = invoke(config, otherProject, "install", "agent-self-reflection", "--local");
    assert.equal(installed.status, 0, installed.stderr);

    const currentProjectList = invoke(config, project, "list");
    assert.equal(currentProjectList.status, 0, currentProjectList.stderr);
    const currentProjectRow = currentProjectList.stdout.split("\n")
      .find((line) => line.includes("| agent-self-reflection"));
    assert.match(currentProjectRow, /выключен/);

    const otherProjectList = invoke(config, otherProject, "list");
    assert.equal(otherProjectList.status, 0, otherProjectList.stderr);
    const otherProjectRow = otherProjectList.stdout.split("\n")
      .find((line) => line.includes("| agent-self-reflection"));
    assert.match(otherProjectRow, /включён · локально/);
  });
});
