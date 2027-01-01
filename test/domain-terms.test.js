import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "bin", "skill-lib.js");

function invoke(config, project, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: project,
    encoding: "utf8",
    env: { ...process.env, SKILL_LIB_OPENCODE_CONFIG: config },
  });
}

test("plugin domain-terms регистрирует отдельного классификатора и подключает skill attachment", async () => {
  const pluginSource = await readFile(path.join(root, "plugins", "domain-terms.ts"), "utf8");
  assert.match(pluginSource, /event\.prompt\.skills\.some\(\(skill\) => skill\.id === skillID\)/);
  assert.match(pluginSource, /event\.prompt\.skills\.push\(\{ id: skillID \}\)/);
  assert.doesNotMatch(pluginSource, /event\.prompt\.skills\.push\(skillID\)/);
  assert.match(pluginSource, /agent\.mode = "subagent"/);
  assert.match(pluginSource, /JSON\.stringify\(userText\)/);
  assert.match(pluginSource, /AbortSignal\.timeout\(15000\)/);
  assert.match(pluginSource, /catch \(error\) \{[\s\S]*?return true\s*\}\s*finally/);
  assert.match(pluginSource, /ctx\.session\.remove\(\{ sessionID: checkerSession\.id \}\)/);
});

test("plugin классифицирует дословное сообщение, кэширует повтор и очищает временные сессии", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "skill-lib-domain-plugin-test-"));
  try {
    const pluginPackage = path.join(temporary, "node_modules", "@opencode", "plugin");
    const pluginPath = path.join(temporary, "domain-terms.mjs");
    await mkdir(pluginPackage, { recursive: true });
    await writeFile(path.join(pluginPackage, "package.json"), JSON.stringify({
      name: "@opencode/plugin",
      type: "module",
      exports: "./index.js",
    }));
    await writeFile(path.join(pluginPackage, "index.js"), "export const Plugin = { define: (definition) => definition };\n");
    await writeFile(pluginPath, await readFile(path.join(root, "plugins", "domain-terms.ts"), "utf8"));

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
          assert.equal(input.agent, "skill-lib-domain-terms-checker");
          return { id: `checker-session-${generatedPrompts.length + 1}` };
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
    const literalUserText = 'Замени «участник» на «оператор» в описании роли.';
    const yesEvent = { sessionID: "parent-session", messageID: "message-yes", prompt: { text: literalUserText } };
    await promptHook(yesEvent);
    assert.deepEqual(yesEvent.prompt.skills, [{ id: "domain-terms" }]);
    assert.equal(JSON.parse(generatedPrompts[0].input.prompt.split("\n").at(-1)), literalUserText);
    assert.equal(generatedPrompts[0].input.sessionID, "checker-session-1");
    assert.ok(generatedPrompts[0].options.signal instanceof AbortSignal);

    const retriedEvent = { sessionID: "parent-session", messageID: "message-yes", prompt: { text: literalUserText } };
    await promptHook(retriedEvent);
    assert.deepEqual(retriedEvent.prompt.skills, [{ id: "domain-terms" }]);
    assert.equal(generatedPrompts.length, 1);

    nextDecision = "NO";
    const noEvent = { sessionID: "parent-session", messageID: "message-no", prompt: { text: "Сделай кнопку синей." } };
    await promptHook(noEvent);
    assert.equal(noEvent.prompt.skills, undefined);
    assert.deepEqual(removedSessions, ["checker-session-1", "checker-session-2"]);
    await pluginCleanup();
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test("domain-terms устанавливается и удаляется вместе с plugin в scope проекта", async () => {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-domain-config-"));
  const project = await mkdtemp(path.join(os.tmpdir(), "skill-lib-domain-project-"));
  try {
    await writeFile(path.join(project, "opencode.json"), "{}\n");
    const installed = invoke(config, project, "install", "domain-terms", "--local");
    assert.equal(installed.status, 0, installed.stderr);

    const skillPath = path.join(project, ".opencode", "skills", "domain-terms", "SKILL.md");
    const pluginPath = path.join(project, ".opencode", "plugins", "skill-lib-domain-terms.ts");
    assert.match(await readFile(skillPath, "utf8"), /name: domain-terms/);
    assert.equal(await readFile(pluginPath, "utf8"), await readFile(path.join(root, "plugins", "domain-terms.ts"), "utf8"));

    const removed = invoke(config, project, "uninstall", "domain-terms", "--local");
    assert.equal(removed.status, 0, removed.stderr);
    await assert.rejects(readFile(skillPath, "utf8"), { code: "ENOENT" });
    await assert.rejects(readFile(pluginPath, "utf8"), { code: "ENOENT" });
  } finally {
    await rm(config, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});

test("глобальная установка domain-terms защищает изменённый plugin при обновлении", async () => {
  const config = await mkdtemp(path.join(os.tmpdir(), "skill-lib-domain-global-config-"));
  const project = await mkdtemp(path.join(os.tmpdir(), "skill-lib-domain-global-project-"));
  try {
    const installed = invoke(config, project, "install", "domain-terms", "--global");
    assert.equal(installed.status, 0, installed.stderr);

    const pluginPath = path.join(config, "plugins", "skill-lib-domain-terms.ts");
    const sourcePlugin = await readFile(path.join(root, "plugins", "domain-terms.ts"), "utf8");
    assert.equal(await readFile(pluginPath, "utf8"), sourcePlugin);

    await writeFile(pluginPath, "локальное изменение\n");
    const blockedUpdate = invoke(config, project, "update", "domain-terms");
    assert.notEqual(blockedUpdate.status, 0);
    assert.match(blockedUpdate.stderr, /В плагине domain-terms обнаружены локальные изменения/);

    const forcedUpdate = invoke(config, project, "update", "domain-terms", "--force");
    assert.equal(forcedUpdate.status, 0, forcedUpdate.stderr);
    assert.equal(await readFile(pluginPath, "utf8"), sourcePlugin);

    const removed = invoke(config, project, "uninstall", "domain-terms", "--global");
    assert.equal(removed.status, 0, removed.stderr);
    await assert.rejects(readFile(pluginPath, "utf8"), { code: "ENOENT" });
  } finally {
    await rm(config, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});
