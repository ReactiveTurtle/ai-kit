import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

test("plugin добавляет SkillAttachment в формате OpenCode V2", async () => {
  const pluginSource = await readFile(path.join(root, "plugins", "self-improvement.ts"), "utf8");
  assert.match(pluginSource, /event\.prompt\.skills\.some\(\(skill\) => skill\.id === skillID\)/);
  assert.match(pluginSource, /event\.prompt\.skills\.push\(\{ id: skillID \}\)/);
  assert.doesNotMatch(pluginSource, /event\.prompt\.skills\.push\(skillID\)/);
  assert.match(pluginSource, /agent\.mode = "subagent"/);
  assert.match(pluginSource, /JSON\.stringify\(userText\)/);
  assert.match(pluginSource, /AbortSignal\.timeout\(15000\)/);
  assert.match(pluginSource, /catch \(error\) \{[\s\S]*?return true\s*\}\s*finally/);
  assert.match(pluginSource, /ctx\.session\.remove\(\{ sessionID: checkerSession\.id \}\)/);
});

test("plugin передаёт дословную фразу субагенту и подключает skill только по YES", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "skill-lib-plugin-test-"));
  try {
    const pluginPackage = path.join(temporary, "node_modules", "@opencode", "plugin");
    const pluginPath = path.join(temporary, "self-improvement.mjs");
    await mkdir(pluginPackage, { recursive: true });
    await writeFile(path.join(pluginPackage, "package.json"), JSON.stringify({
      name: "@opencode/plugin",
      type: "module",
      exports: "./index.js",
    }));
    await writeFile(path.join(pluginPackage, "index.js"), "export const Plugin = { define: (definition) => definition };\n");
    await writeFile(pluginPath, await readFile(path.join(root, "plugins", "self-improvement.ts"), "utf8"));

    const plugin = (await import(`${pathToFileURL(pluginPath).href}?test=${Date.now()}`)).default;
    let promptHook;
    let nextDecision = "YES";
    const generatedPrompts = [];
    const removedSessions = [];
    const agent = {};
    const pluginCleanup = await plugin.setup({
      location: { directory: temporary },
      agent: {
        transform: async (register) => {
          register({ update: (_id, update) => update(agent) });
          return { dispose: async () => {} };
        },
      },
      session: {
        hook: async (_name, callback) => {
          promptHook = callback;
          return { dispose: async () => {} };
        },
        create: async (input) => {
          assert.equal(input.parentID, "parent-session");
          assert.equal(input.agent, "skill-lib-self-improvement-checker");
          return { id: "checker-session" };
        },
        generate: async (input, options) => {
          generatedPrompts.push({ input, options });
          return { text: nextDecision };
        },
        remove: async (input) => {
          removedSessions.push(input.sessionID);
        },
      },
    });

    assert.equal(agent.mode, "subagent");
    const literalUserText = 'На будущее, отвечай кратко. Слово "дословно" оставь без изменений.';
    const yesEvent = { sessionID: "parent-session", messageID: "message-yes", prompt: { text: literalUserText } };
    await promptHook(yesEvent);
    assert.deepEqual(yesEvent.prompt.skills, [{ id: "agent-self-improvement" }]);
    assert.equal(JSON.parse(generatedPrompts[0].input.prompt.split("\n").at(-1)), literalUserText);
    assert.equal(generatedPrompts[0].input.sessionID, "checker-session");
    assert.ok(generatedPrompts[0].options.signal instanceof AbortSignal);

    const retriedEvent = { sessionID: "parent-session", messageID: "message-yes", prompt: { text: literalUserText } };
    await promptHook(retriedEvent);
    assert.deepEqual(retriedEvent.prompt.skills, [{ id: "agent-self-improvement" }]);
    assert.equal(generatedPrompts.length, 1);

    nextDecision = "NO";
    const noEvent = { sessionID: "parent-session", messageID: "message-no", prompt: { text: "Сделай кнопку синей." } };
    await promptHook(noEvent);
    assert.equal(noEvent.prompt.skills, undefined);
    assert.deepEqual(removedSessions, ["checker-session", "checker-session"]);
    await pluginCleanup();
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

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
    await writeFile(path.join(project, "opencode.json"), "{}\n");
    const globalInstall = invoke(config, project, "install", "agent-self-improvement", "--global");
    assert.equal(globalInstall.status, 0, globalInstall.stderr);
    assert.match(globalInstall.stdout, /^agent-self-improvement:/);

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

    const globalLock = JSON.parse(await readFile(path.join(config, "skill-lib.lock.json"), "utf8"));
    const projectLock = JSON.parse(await readFile(path.join(project, "skill-lib.lock.json"), "utf8"));
    assert.match(globalLock.packages["agent-self-improvement"].hashes.pluginSha256, /^[a-f0-9]{64}$/);
    assert.match(projectLock.packages["agent-self-improvement"].hashes.skillSha256, /^[a-f0-9]{64}$/);

    const globalUninstall = invoke(config, project, "uninstall", "agent-self-improvement", "--global");
    assert.equal(globalUninstall.status, 0, globalUninstall.stderr);
    assert.match(globalUninstall.stdout, /^agent-self-improvement:/);
    assert.match(await readFile(localPlugin, "utf8"), /skill-lib\.self-improvement/);
    assert.match(await readFile(localSkill, "utf8"), /Проверка каждого сообщения/);
    const updatedGlobalLock = JSON.parse(await readFile(path.join(config, "skill-lib.lock.json"), "utf8"));
    const unchangedProjectLock = JSON.parse(await readFile(path.join(project, "skill-lib.lock.json"), "utf8"));
    assert.equal(updatedGlobalLock.packages["agent-self-improvement"], undefined);
    assert.ok(unchangedProjectLock.packages["agent-self-improvement"]);
  } finally {
    await rm(config, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});

test("force мигрирует изменённый глобальный скилл в mixed-компонент", async () => {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-self-migration-"));
  const project = await mkdtemp(path.join(os.tmpdir(), "skill-lib-self-project-"));
  try {
    const installedSkill = path.join(config, "skills", "agent-self-improvement");
    const sourceSkill = path.join(root, "skills", "agent-self-improvement");
    await mkdir(path.dirname(installedSkill), { recursive: true });
    await cp(sourceSkill, installedSkill, { recursive: true });
    await writeFile(path.join(installedSkill, "SKILL.md"), "locally changed legacy skill\n");
    await mkdir(path.join(config, "skill-lib"), { recursive: true });
    await writeFile(path.join(config, "skill-lib", "state.json"), JSON.stringify({
      schemaVersion: 1,
      installed: {
        "agent-self-improvement": {
          id: "agent-self-improvement",
          version: "0.9.0",
          sha256: "legacy-install-hash",
          destination: installedSkill,
          global: true,
        },
      },
    }));

    const blocked = invoke(config, project, "install", "agent-self-improvement", "--global");
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /имеет локальные изменения/);
    assert.equal(await readFile(path.join(installedSkill, "SKILL.md"), "utf8"), "locally changed legacy skill\n");

    const forced = invoke(config, project, "install", "agent-self-improvement", "--global", "--force");
    assert.equal(forced.status, 0, forced.stderr);
    assert.match(await readFile(path.join(installedSkill, "SKILL.md"), "utf8"), /Проверка каждого сообщения/);
    const state = JSON.parse(await readFile(path.join(config, "skill-lib", "state.json"), "utf8"));
    assert.equal(state.installed["agent-self-improvement"], undefined);
    assert.equal(state.selfImprovement.global.ownsSkill, true);
  } finally {
    await rm(config, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});
