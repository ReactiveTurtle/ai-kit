#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = path.join(packageRoot, "catalog.json");
const coreInstructionPath = path.join(packageRoot, "core", "session-scope.md");
const installedCoreInstructionPath = path.join("skill-lib", "core", "session-scope.md");
const uiInstructionPath = path.join(packageRoot, "core", "ui-development.md");
const installedUiInstructionPath = path.join("skill-lib", "core", "ui-development.md");
const selfImprovementPluginPath = path.join(packageRoot, "plugins", "self-improvement.ts");
const selfImprovementPluginName = "skill-lib-self-improvement.ts";
const selfImprovementSkillID = "agent-self-improvement";
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const coreDiscovery = "<!-- skill-lib:core-discovery -->\n<!-- Компоненты skill-lib управляются командами `skill-lib install <id>` и `skill-lib uninstall <id>`. -->";

function configRoot() {
  return process.env.SKILL_LIB_OPENCODE_CONFIG
    ? path.resolve(process.env.SKILL_LIB_OPENCODE_CONFIG)
    : path.join(os.homedir(), ".config", "opencode");
}

function skillsRoot() {
  return path.join(configRoot(), "skills");
}

function projectSkillsRoot(projectRoot = process.cwd()) {
  return path.join(projectRoot, ".opencode", "skills");
}

function statePath() {
  return path.join(configRoot(), "skill-lib", "state.json");
}

function lockPath(global, projectRoot = process.cwd()) {
  return global
    ? path.join(configRoot(), "skill-lib.lock.json")
    : path.join(path.resolve(projectRoot), "skill-lib.lock.json");
}

function printHelp() {
  console.log(`skill-lib — установка пакетов для OpenCode

Использование:
  skill-lib list
  skill-lib installed
  skill-lib install <id...|--all> (--local|--global) [--force]
  skill-lib uninstall <id...|--all> (--local|--global) [--force]
  skill-lib update [id...]

Для install и uninstall обязательно укажи scope: --local или --global.
Список доступных пакетов можно посмотреть командой 'skill-lib list'.
`);
}

async function loadCatalog() {
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.skills)
    || (catalog.components !== undefined && !Array.isArray(catalog.components))) {
    throw new Error("Формат catalog.json не поддерживается или файл некорректен.");
  }

  const ids = new Set();
  for (const entry of [...catalog.skills, ...(catalog.components ?? [])]) {
    if (!idPattern.test(entry.id) || ids.has(entry.id)) {
      throw new Error(`В каталоге указан некорректный или повторяющийся идентификатор пакета: ${entry.id}`);
    }
    if (typeof entry.version !== "string" || typeof entry.path !== "string") {
      throw new Error(`В записи пакета ${entry.id} не указана версия или путь.`);
    }
    ids.add(entry.id);
  }
  return catalog;
}

async function loadState() {
  try {
    const state = JSON.parse(await readFile(statePath(), "utf8"));
    if (state.schemaVersion !== 1 || typeof state.installed !== "object" || state.installed === null
      || (state.components !== undefined && (typeof state.components !== "object" || state.components === null || Array.isArray(state.components)))
      || (state.selfImprovement !== undefined
        && (typeof state.selfImprovement !== "object" || state.selfImprovement === null || Array.isArray(state.selfImprovement)))) {
      throw new Error("Файл состояния skill-lib некорректен; замена отменена.");
    }
    return state;
  } catch (error) {
    if (error.code === "ENOENT") return { schemaVersion: 1, installed: {}, components: {} };
    throw error;
  }
}

async function saveState(state, scopeTargets = []) {
  const destination = statePath();
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await rename(temporary, destination);
  for (const scopeTarget of scopeTargets) {
    await saveLockFile(state, scopeTarget.global, scopeTarget.projectRoot);
  }
}

async function saveLockFile(state, global, projectRoot = process.cwd()) {
  const packages = new Map();
  const resolvedProjectRoot = path.resolve(projectRoot);
  const belongsToScope = (record, key) => {
    const recordIsGlobal = record.global ?? !key.startsWith("project:");
    if (recordIsGlobal !== global) return false;
    if (global) return true;

    let recordProjectRoot = record.projectRoot;
    if (!recordProjectRoot && key.startsWith("project:")) {
      recordProjectRoot = key.slice("project:".length);
      if (record.id && recordProjectRoot.endsWith(`:${record.id}`)) {
        recordProjectRoot = recordProjectRoot.slice(0, -(`:${record.id}`).length);
      }
    }
    if (recordProjectRoot) recordProjectRoot = path.resolve(recordProjectRoot);
    return recordProjectRoot === resolvedProjectRoot;
  };
  const addPackage = (id, version, hashes) => {
    const validHashes = Object.fromEntries(
      Object.entries(hashes).filter(([, hash]) => typeof hash === "string"),
    );
    if (Object.keys(validHashes).length === 0) return;

    const existing = packages.get(id);
    packages.set(id, {
      version: typeof version === "string" ? version : existing?.version ?? "unknown",
      hashes: { ...(existing?.hashes ?? {}), ...validHashes },
    });
  };

  for (const [key, record] of Object.entries(state.installed ?? {})) {
    if (!belongsToScope(record, key)) continue;
    const id = record.id ?? key;
    addPackage(id, record.version, {
      skillSha256: record.sha256,
      pluginSha256: record.pluginSha256,
    });
  }
  for (const [key, record] of Object.entries(state.components ?? {})) {
    if (!belongsToScope(record, key)) continue;
    addPackage(record.id, record.version, {
      instructionSha256: record.sha256,
    });
  }
  for (const [key, record] of Object.entries(state.selfImprovement ?? {})) {
    if (!belongsToScope(record, key)) continue;
    addPackage(record.id ?? selfImprovementSkillID, record.version, {
      ...(record.ownsSkill ? { skillSha256: record.skillSha256 } : {}),
      pluginSha256: record.pluginSha256,
    });
  }

  const lockFile = {
    schemaVersion: 1,
    packages: Object.fromEntries([...packages.entries()].sort(([left], [right]) => left.localeCompare(right))),
  };
  const destination = lockPath(global, resolvedProjectRoot);
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(lockFile, null, 2)}\n`, "utf8");
  await rename(temporary, destination);
}

function globalInstructionsPath() {
  return path.join(configRoot(), "AGENTS.md");
}

function globalConfigPath() {
  return path.join(configRoot(), "opencode.json");
}

async function updateGlobalConfig(enabled) {
  const configPath = globalConfigPath();
  if (!await exists(configPath) && await exists(path.join(configRoot(), "opencode.jsonc"))) {
    throw new Error("Найден глобальный opencode.jsonc. Сейчас skill-lib управляет только корректным JSON-файлом opencode.json и не будет создавать конкурирующий файл конфигурации.");
  }
  let config = {};
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw new Error(`Нельзя безопасно обновить ${configPath}: ожидается корректный JSON без комментариев.`);
    }
  }
  if (config.instructions !== undefined && !Array.isArray(config.instructions)) {
    throw new Error(`Нельзя безопасно обновить ${configPath}: значение "instructions" должно быть массивом.`);
  }
  const instructionPath = path.join(configRoot(), installedCoreInstructionPath).replaceAll(path.sep, "/");
  const instructions = Array.isArray(config.instructions) ? config.instructions : [];
  config.instructions = enabled
    ? [...new Set([...instructions, instructionPath])]
    : instructions.filter((entry) => entry !== instructionPath);
  const temporary = `${configPath}.${randomUUID()}.tmp`;
  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  await rename(temporary, configPath);
}

async function ensureCoreDiscovery() {
  const agentsPath = globalInstructionsPath();
  let instructions = "";
  try {
    instructions = await readFile(agentsPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!instructions.includes("<!-- skill-lib:core-discovery -->")) {
    instructions = `${instructions.trimEnd()}${instructions.trim() ? "\n\n" : ""}${coreDiscovery}\n`;
    await mkdir(path.dirname(agentsPath), { recursive: true });
    await writeFile(agentsPath, instructions, "utf8");
  }
}

async function setCoreInstruction(enabled) {
  if (enabled) {
    const installedPath = path.join(configRoot(), installedCoreInstructionPath);
    await mkdir(path.dirname(installedPath), { recursive: true });
    await writeFile(installedPath, await readFile(coreInstructionPath, "utf8"), "utf8");
  }
  await updateGlobalConfig(enabled);
  await ensureCoreDiscovery();
  console.log(`Основные инструкции ${enabled ? "включены" : "отключены"}.`);
}

async function showCoreStatus() {
  console.log(await isCoreEnabled() ? "Основные инструкции включены." : "Основные инструкции отключены.");
}

async function setUiInstruction(enabled) {
  const installedPath = path.join(configRoot(), installedUiInstructionPath);
  const configPath = globalConfigPath();
  let config = {};
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error(`Нельзя безопасно обновить ${configPath}: ожидается корректный JSON без комментариев.`);
  }
  if (config.instructions !== undefined && !Array.isArray(config.instructions)) {
    throw new Error(`Нельзя безопасно обновить ${configPath}: значение "instructions" должно быть массивом.`);
  }
  const uiPath = path.join(configRoot(), installedUiInstructionPath).replaceAll(path.sep, "/");
  const instructions = Array.isArray(config.instructions) ? config.instructions : [];
  if (enabled) {
    await mkdir(path.dirname(installedPath), { recursive: true });
    await writeFile(installedPath, await readFile(uiInstructionPath, "utf8"), "utf8");
  }
  config.instructions = enabled
    ? [...new Set([...instructions, uiPath])]
    : instructions.filter((entry) => entry !== uiPath);
  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  await ensureCoreDiscovery();
  console.log(`Правила разработки UI/MVC/MVVM ${enabled ? "включены" : "отключены"}.`);
}

async function showUiStatus() {
  let config = {};
  try {
    config = JSON.parse(await readFile(globalConfigPath(), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const uiPath = path.join(configRoot(), installedUiInstructionPath).replaceAll(path.sep, "/");
  console.log(Array.isArray(config.instructions) && config.instructions.includes(uiPath)
    ? "Правила разработки UI/MVC/MVVM включены."
    : "Правила разработки UI/MVC/MVVM отключены.");
}

async function setInstruction(entry, enabled, global, state, force = false, projectRoot = process.cwd()) {
  const configDirectory = global ? configRoot() : path.join(projectRoot, ".opencode");
  const configPath = path.join(configDirectory, "opencode.json");
  if (!await exists(configPath) && await exists(path.join(configDirectory, "opencode.jsonc"))) {
    throw new Error(`Найден ${path.join(configDirectory, "opencode.jsonc")}; безопасное изменение JSONC пока не поддерживается.`);
  }
  let config = {};
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error(`Нельзя безопасно обновить ${configPath}: ожидается корректный JSON.`);
  }
  if (config.instructions !== undefined && !Array.isArray(config.instructions)) {
    throw new Error(`Нельзя безопасно обновить ${configPath}: "instructions" должно быть массивом.`);
  }

  const source = sourcePath(entry);
  const installedPath = path.join(configDirectory, "skill-lib", "core", path.basename(source));
  const componentKey = global ? `global:${entry.id}` : `project:${path.resolve(projectRoot)}:${entry.id}`;
  const previous = state.components?.[componentKey];
  if (enabled && previous && await exists(installedPath)
    && await fileHash(installedPath) !== previous.sha256 && !force) {
    throw new Error(`В установленной инструкции ${entry.id} обнаружены локальные изменения; перезапись отменена.`);
  }
  const instructionPath = installedPath.replaceAll(path.sep, "/");
  const instructions = Array.isArray(config.instructions) ? config.instructions : [];
  if (enabled) {
    await mkdir(path.dirname(installedPath), { recursive: true });
    await writeFile(installedPath, await readFile(source, "utf8"), "utf8");
  }
  config.instructions = enabled
    ? [...new Set([...instructions, instructionPath])]
    : instructions.filter((instruction) => instruction !== instructionPath);
  await mkdir(path.dirname(configPath), { recursive: true });
  await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  state.components ??= {};
  if (enabled) {
    state.components[componentKey] = {
      id: entry.id,
      version: entry.version,
      global,
      projectRoot: path.resolve(projectRoot),
      installedPath,
      sha256: await fileHash(installedPath),
    };
  } else {
    delete state.components[componentKey];
  }
  await saveState(state, [{ global, projectRoot }]);
  if (global) await ensureCoreDiscovery();
  console.log(`${entry.id} ${enabled ? "установлен" : "удалён"}${global ? " глобально" : " для проекта"}.`);
}

async function isCoreEnabled() {
  let instructions = "";
  try {
    instructions = await readFile(globalConfigPath(), "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  let config = {};
  try {
    config = JSON.parse(instructions);
  } catch {}
  const instructionPath = path.join(configRoot(), installedCoreInstructionPath).replaceAll(path.sep, "/");
  return Array.isArray(config.instructions) && config.instructions.includes(instructionPath);
}

async function listFiles(directory, relative = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  const files = [];

  for (const entry of entries) {
    const childRelative = path.join(relative, entry.name);
    const childPath = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Символические ссылки в содержимом пакетов не поддерживаются: ${childRelative}`);
    }
    if (entry.isDirectory()) {
      files.push(...await listFiles(childPath, childRelative));
    } else if (entry.isFile()) {
      files.push({ absolute: childPath, relative: childRelative });
    }
  }
  return files;
}

async function directoryHash(directory) {
  const hash = createHash("sha256");
  const files = await listFiles(directory);
  for (const file of files) {
    hash.update(file.relative.replaceAll(path.sep, "/"));
    hash.update("\0");
    hash.update(await readFile(file.absolute));
    hash.update("\0");
  }
  return hash.digest("hex");
}

async function fileHash(filePath) {
  return createHash("sha256").update(await readFile(filePath)).digest("hex");
}

function selfImprovementTarget(global) {
  const root = global ? configRoot() : process.cwd();
  const key = global ? "global" : `project:${path.resolve(root)}`;
  const pluginDirectory = global
    ? path.join(root, "plugins")
    : path.join(root, ".opencode", "plugins");
  const skillDirectory = global
    ? path.join(root, "skills", selfImprovementSkillID)
    : path.join(root, ".opencode", "skills", selfImprovementSkillID);
  return {
    key,
    pluginPath: path.join(pluginDirectory, selfImprovementPluginName),
    skillDirectory,
    global,
  };
}

async function replaceFile(source, destination) {
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.skill-lib-${randomUUID()}`;
  const backup = `${destination}.skill-lib-backup-${randomUUID()}`;
  await writeFile(temporary, await readFile(source), { flag: "wx" });

  const hadDestination = await exists(destination);
  try {
    if (hadDestination) await rename(destination, backup);
    await rename(temporary, destination);
    if (hadDestination) await rm(backup, { force: true });
  } catch (error) {
    await rm(temporary, { force: true });
    if (hadDestination && await exists(backup) && !await exists(destination)) {
      await rename(backup, destination);
    }
    throw error;
  }
}

function selfImprovementRecords(state) {
  state.selfImprovement ??= {};
  return state.selfImprovement;
}

async function installSelfImprovement(state, target, force, version) {
  const records = selfImprovementRecords(state);
  const previous = records[target.key];
  const skillSource = sourcePath({ id: selfImprovementSkillID, path: `skills/${selfImprovementSkillID}` });
  const sourcePluginHash = await fileHash(selfImprovementPluginPath);
  const sourceSkillHash = await directoryHash(skillSource);
  const pluginExists = await exists(target.pluginPath);
  const skillExists = await exists(target.skillDirectory);
  const managedGlobalSkill = target.global && skillExists ? state.installed[selfImprovementSkillID] : undefined;
  const ownsSkill = previous
    ? previous.ownsSkill || !skillExists
    : !skillExists || Boolean(managedGlobalSkill);

  if (previous) {
    if (!pluginExists) throw new Error(`Управляемый плагин отсутствует: ${target.pluginPath}`);
    if (await fileHash(target.pluginPath) !== previous.pluginSha256 && !force) {
      throw new Error(`В плагине обнаружены локальные изменения; установка отменена. Повтори команду с --force только если согласен их перезаписать.`);
    }
    if (previous.ownsSkill) {
      if (!skillExists) throw new Error(`Управляемое содержимое пакета отсутствует: ${target.skillDirectory}`);
      if (await directoryHash(target.skillDirectory) !== previous.skillSha256 && !force) {
        throw new Error(`В содержимом пакета ${selfImprovementSkillID} обнаружены локальные изменения; установка отменена. Повтори команду с --force только если согласен их перезаписать.`);
      }
    }
  } else {
    if (pluginExists) {
      if (await fileHash(target.pluginPath) !== sourcePluginHash) {
        throw new Error(`Плагин уже существует и не управляется skill-lib: ${target.pluginPath}`);
      }
    }
    if (skillExists) {
      if (managedGlobalSkill) {
        if (await directoryHash(target.skillDirectory) !== managedGlobalSkill.sha256 && !force) {
          throw new Error(`Глобальный пакет ${selfImprovementSkillID} имеет локальные изменения; установка отменена.`);
        }
      } else if (await directoryHash(target.skillDirectory) !== sourceSkillHash) {
        throw new Error(`Пакет уже существует и не управляется skill-lib: ${target.skillDirectory}`);
      }
    }
  }

  if (!pluginExists || previous) await replaceFile(selfImprovementPluginPath, target.pluginPath);
  if (!skillExists) {
    await replaceDirectory(skillSource, target.skillDirectory);
  } else if (previous?.ownsSkill || managedGlobalSkill) {
    await replaceDirectory(skillSource, target.skillDirectory);
  }

  if (managedGlobalSkill) delete state.installed[selfImprovementSkillID];
  records[target.key] = {
    id: selfImprovementSkillID,
    version,
    pluginPath: target.pluginPath,
    pluginSha256: sourcePluginHash,
    skillDirectory: target.skillDirectory,
    skillSha256: sourceSkillHash,
    ownsSkill,
    global: target.global,
  };
  await saveState(state, [{ global: target.global, projectRoot: target.global ? process.cwd() : target.key.slice("project:".length) }]);
  console.log(`${selfImprovementSkillID}: проверка самоулучшения включена ${target.global ? "глобально" : `для проекта ${path.resolve(process.cwd())}`}.`);
}

async function disableSelfImprovement(state, target, force) {
  const records = selfImprovementRecords(state);
  const previous = records[target.key];
  if (!previous) {
    console.log(`${selfImprovementSkillID}: проверка самоулучшения не включена ${target.global ? "глобально" : "для этого проекта"}.`);
    return;
  }

  if (await exists(previous.pluginPath)) {
    const pluginHash = await fileHash(previous.pluginPath);
    if (pluginHash !== previous.pluginSha256 && !force) {
      throw new Error(`В плагине обнаружены локальные изменения; удаление отменено. Повтори команду с --force только если согласен их удалить.`);
    }
  }
  if (previous.ownsSkill && await exists(previous.skillDirectory)) {
    const skillHash = await directoryHash(previous.skillDirectory);
    if (skillHash !== previous.skillSha256 && !force) {
      throw new Error(`В содержимом пакета ${selfImprovementSkillID} обнаружены локальные изменения; удаление отменено. Повтори команду с --force только если согласен их удалить.`);
    }
  }

  await rm(previous.pluginPath, { force: true });
  if (previous.ownsSkill) await rm(previous.skillDirectory, { recursive: true, force: true });
  delete records[target.key];
  await saveState(state, [{ global: target.global, projectRoot: target.global ? process.cwd() : target.key.slice("project:".length) }]);
  console.log(`${selfImprovementSkillID}: проверка самоулучшения отключена ${target.global ? "глобально" : "для этого проекта"}.`);
}

async function showSelfImprovementStatus(state, target) {
  const record = state.selfImprovement?.[target.key];
  if (!record) {
    console.log(`${selfImprovementSkillID}: проверка самоулучшения не включена ${target.global ? "глобально" : "для этого проекта"}.`);
    return;
  }
  const pluginExists = await exists(record.pluginPath);
  const skillExists = await exists(record.skillDirectory);
  console.log(pluginExists && skillExists
    ? `Проверка самоулучшения включена ${target.global ? "глобально" : "для этого проекта"}.`
    : "Запись о проверке самоулучшения есть, но установленные файлы отсутствуют.");
}

async function updateSelfImprovement(state, force, onlyID, version) {
  const records = selfImprovementRecords(state);
  const entries = Object.entries(records).filter(([, record]) => !onlyID || (record.id ?? selfImprovementSkillID) === onlyID);
  if (entries.length === 0) return false;
  const skillSource = sourcePath({ id: selfImprovementSkillID, path: `skills/${selfImprovementSkillID}` });
  const sourcePluginHash = await fileHash(selfImprovementPluginPath);
  const sourceSkillHash = await directoryHash(skillSource);
  const failures = [];

  for (const [key, record] of entries) {
    if (!await exists(record.pluginPath)) {
      console.error(`Пропуск отсутствующей установки плагина: ${record.pluginPath}`);
      continue;
    }
    try {
      if (await fileHash(record.pluginPath) !== record.pluginSha256 && !force) {
        throw new Error("обнаружены локальные изменения плагина");
      }
      if (record.ownsSkill) {
        if (!await exists(record.skillDirectory)) {
          console.error(`Пропуск отсутствующего содержимого пакета: ${record.skillDirectory}`);
          continue;
        }
        if (await directoryHash(record.skillDirectory) !== record.skillSha256 && !force) {
          throw new Error("обнаружены локальные изменения содержимого пакета");
        }
      }
      await replaceFile(selfImprovementPluginPath, record.pluginPath);
      if (record.ownsSkill) await replaceDirectory(skillSource, record.skillDirectory);
      records[key] = { ...record, version, pluginSha256: sourcePluginHash, skillSha256: sourceSkillHash };
      console.log(`${selfImprovementSkillID}: обновлена установка ${record.global ? "глобально" : record.skillDirectory}.`);
    } catch (error) {
      console.error(`Не удалось обновить установку ${record.global ? "глобальную" : record.skillDirectory}: ${error.message}`);
      failures.push(key);
    }
  }
  const scopeTargets = entries.map(([key, record]) => ({
    global: record.global ?? key === "global",
    projectRoot: key.startsWith("project:") ? key.slice("project:".length) : process.cwd(),
  }));
  await saveState(state, scopeTargets);
  if (failures.length > 0) {
    throw new Error(`Не удалось обновить установки самоулучшения: ${failures.join(", ")}.`);
  }
  return true;
}

function sourcePath(entry) {
  const resolved = path.resolve(packageRoot, entry.path);
  const relative = path.relative(packageRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Путь пакета выходит за пределы библиотеки: ${entry.id}`);
  }
  return resolved;
}

async function exists(target) {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function assertLocalOpenCodeConfig(projectRoot = process.cwd()) {
  const resolvedProjectRoot = path.resolve(projectRoot);
  const configPaths = [
    path.join(resolvedProjectRoot, "opencode.json"),
    path.join(resolvedProjectRoot, "opencode.jsonc"),
    path.join(resolvedProjectRoot, ".opencode", "opencode.json"),
    path.join(resolvedProjectRoot, ".opencode", "opencode.jsonc"),
  ];
  for (const configPath of configPaths) {
    try {
      if ((await stat(configPath)).isFile()) return configPath;
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    }
  }
  throw new Error(
    `Для локальной установки в проекте ${resolvedProjectRoot} нужен конфиг OpenCode: `
    + `opencode.json или opencode.jsonc в корне проекта либо в каталоге .opencode.`,
  );
}

async function isEmptyDirectory(target) {
  try {
    const stat = await lstat(target);
    return stat.isDirectory() && !stat.isSymbolicLink() && (await readdir(target)).length === 0;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function assertSkillDirectory(directory, id) {
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`Refusing to manage non-directory or symbolic-link target: ${directory}`);
  }
  if (!await exists(path.join(directory, "SKILL.md"))) {
    throw new Error(`Skill ${id} is missing SKILL.md.`);
  }
}

async function replaceDirectory(source, destination) {
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.skill-lib-${randomUUID()}`;
  const backup = `${destination}.skill-lib-backup-${randomUUID()}`;
  await cp(source, temporary, { recursive: true, errorOnExist: true, force: false });

  const hadDestination = await exists(destination);
  try {
    if (hadDestination) await rename(destination, backup);
    await rename(temporary, destination);
    if (hadDestination) await rm(backup, { recursive: true, force: true });
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    if (hadDestination && await exists(backup) && !await exists(destination)) {
      await rename(backup, destination);
    }
    throw error;
  }
}

function selectEntries(catalog, ids) {
  const entries = new Map(availableEntries(catalog).map((entry) => [entry.id, entry]));
  if (ids.length === 0) throw new Error("Укажите идентификатор хотя бы одного пакета.");
  return ids.map((id) => {
    const entry = entries.get(id);
    if (!entry) throw new Error(`Неизвестный пакет: ${id}. Список пакетов можно посмотреть командой 'skill-lib list'.`);
    return entry;
  });
}

async function selectInstalledEntries(catalog, state, global, projectRoot = process.cwd()) {
  const selected = [];
  for (const entry of availableEntries(catalog)) {
    let installed = false;
    if (entry.id === selfImprovementSkillID) {
      installed = Boolean(state.selfImprovement?.[selfImprovementTarget(global).key]);
    } else if (entry.kind === "instruction") {
      const componentKey = global
        ? `global:${entry.id}`
        : `project:${path.resolve(projectRoot)}:${entry.id}`;
      installed = Boolean(state.components?.[componentKey]);
      if (!installed) {
        const configDirectory = global ? configRoot() : path.join(projectRoot, ".opencode");
        const instructionPath = path.join(configDirectory, "skill-lib", "core", path.basename(sourcePath(entry)));
        installed = await exists(instructionPath)
          && await configReferencesInstruction(path.join(configDirectory, "opencode.json"), instructionPath);
      }
    } else {
      const record = state.installed[installRecordKey(entry, global, projectRoot)];
      installed = Boolean(record && (record.global ?? true) === global);
    }
    if (installed) selected.push(entry);
  }
  return selected;
}

function availableEntries(catalog) {
  return [...catalog.skills, ...(catalog.components ?? [])];
}

function componentScriptPath(entry, action) {
  const scriptDirectory = entry.kind === "instruction" || entry.id === selfImprovementSkillID
    ? path.join(packageRoot, "installers", entry.id)
    : sourcePath(entry);
  return path.join(scriptDirectory, `${action}.js`);
}

async function runComponentScript(entry, action, operations) {
  const scriptPath = componentScriptPath(entry, action);
  if (!await exists(scriptPath)) {
    throw new Error(`Для пакета ${entry.id} отсутствует скрипт ${action}.js.`);
  }
  const scriptModule = await import(pathToFileURL(scriptPath).href);
  if (typeof scriptModule.default !== "function") {
    throw new Error(`Скрипт ${scriptPath} должен экспортировать функцию по умолчанию.`);
  }
  await scriptModule.default(operations);
}

async function showCatalog(catalog) {
  const state = await loadState();
  const skillEntryIDs = new Set(catalog.skills.map((skillEntry) => skillEntry.id));
  const rows = [];
  for (const entry of availableEntries(catalog)) {
    const scopes = await installedScopes(entry, state);
    rows.push({
      cells: [
        entry.id,
        entryTypeLabels(entry, skillEntryIDs.has(entry.id)),
        entry.version,
        scopes.length ? `включён · ${scopes.join(", ")}` : "выключен",
        entry.description,
      ],
      enabled: scopes.length > 0,
    });
  }
  printTable(["ID", "Тип", "Версия", "Статус", "Описание"], rows, 3, {
    1: {
      "правило": "\u001b[36m",
      "плагин": "\u001b[35m",
      "скилл": "\u001b[32m",
    },
  });
}

function entryTypeLabels(entry, isSkillEntry) {
  const types = [];
  if (entry.kind === "instruction" || entry.kind === "rule") types.push("правило");
  if (entry.kind === "plugin" || entry.pluginPath) types.push("плагин");
  if (isSkillEntry || entry.kind === "skill") types.push("скилл");
  return types.join(", ") || "пакет";
}

async function showInstalled(state, catalog) {
  const entriesByID = new Map(availableEntries(catalog).map((entry) => [entry.id, entry]));
  const rows = [];
  for (const [key, record] of Object.entries(state.installed)) {
    const id = record.id ?? key;
    rows.push([id, record.global === false ? "локально" : "глобально", record.version ?? entriesByID.get(id)?.version ?? "—"]);
  }
  for (const record of Object.values(state.components ?? {})) {
    rows.push([record.id, record.global ? "глобально" : "локально", record.version ?? entriesByID.get(record.id)?.version ?? "—"]);
  }
  for (const record of Object.values(state.selfImprovement ?? {})) {
    rows.push([selfImprovementSkillID, record.global ? "глобально" : "локально", entriesByID.get(selfImprovementSkillID)?.version ?? "—"]);
  }
  if (rows.length === 0) {
    console.log("Пакеты skill-lib не установлены.");
    return;
  }
  rows.sort(([leftID, leftScope], [rightID, rightScope]) =>
    leftID.localeCompare(rightID) || leftScope.localeCompare(rightScope));
  printTable(["ID", "Область", "Версия"], rows.map((cells) => ({ cells })));
}

async function installedScopes(entry, state) {
  const { id } = entry;
  const projectRoot = path.resolve(process.cwd());
  const scopes = new Set();
  if (state.installed[installRecordKey(entry, true, projectRoot)]) scopes.add("глобально");
  if (state.installed[installRecordKey(entry, false, projectRoot)]) scopes.add("локально");
  if (state.components?.[`global:${id}`]) scopes.add("глобально");
  if (state.components?.[`project:${projectRoot}:${id}`]) scopes.add("локально");
  if (id === selfImprovementSkillID) {
    if (state.selfImprovement?.global) scopes.add("глобально");
    if (state.selfImprovement?.[`project:${projectRoot}`]) scopes.add("локально");
  }
  if (entry.kind === "instruction") {
    const instructionScopes = [
      ["глобально", configRoot()],
      ["локально", path.join(projectRoot, ".opencode")],
    ];
    for (const [scope, configDirectory] of instructionScopes) {
      const instructionPath = path.join(configDirectory, "skill-lib", "core", path.basename(sourcePath(entry)));
      const configPath = path.join(configDirectory, "opencode.json");
      if (await exists(instructionPath) && await configReferencesInstruction(configPath, instructionPath)) {
        scopes.add(scope);
      }
    }
  }
  return [...scopes].sort();
}

async function configReferencesInstruction(configPath, instructionPath) {
  let config;
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return false;
    return false;
  }
  if (!Array.isArray(config.instructions)) return false;
  const expectedPath = path.resolve(instructionPath).toLowerCase();
  return config.instructions.some((configuredPath) => {
    if (typeof configuredPath !== "string") return false;
    return path.resolve(path.dirname(configPath), configuredPath).toLowerCase() === expectedPath;
  });
}

function printTable(headers, rows, statusColumn = -1, coloredColumns = {}) {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row.cells[index].length)));
  const separator = `+${widths.map((width) => "-".repeat(width + 2)).join("+")}+`;
  const printRow = (cells, enabled) => {
    const colorEnabled = isColorEnabled();
    const formatted = cells.map((cell, index) => {
      const padding = " ".repeat(widths[index] - cell.length);
      if (!colorEnabled) return ` ${cell}${padding} `;
      if (index === statusColumn && typeof enabled === "boolean") {
        const statusColor = enabled ? "\u001b[32m" : "\u001b[31m";
        return ` ${statusColor}${cell}\u001b[0m${padding} `;
      }
      const typeColors = coloredColumns[index];
      if (!typeColors) return ` ${cell}${padding} `;
      const coloredCell = cell.split(", ").map((typeLabel) => {
        const typeColor = typeColors[typeLabel];
        return typeColor ? `${typeColor}${typeLabel}\u001b[0m` : typeLabel;
      }).join(", ");
      return ` ${coloredCell}${padding} `;
    });
    console.log(`|${formatted.join("|")}|`);
  };

  console.log(separator);
  printRow(headers);
  console.log(separator);
  for (const row of rows) printRow(row.cells, row.enabled);
  console.log(separator);
}

function isColorEnabled() {
  if (Object.hasOwn(process.env, "NO_COLOR")) return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== "0") return true;
  return Boolean(process.stdout.isTTY) && process.env.TERM !== "dumb";
}

function installRecordKey(entry, global, projectRoot = process.cwd()) {
  return global ? entry.id : `project:${path.resolve(projectRoot)}:${entry.id}`;
}

function componentPluginDestination(entry, global, projectRoot = process.cwd()) {
  const pluginDirectory = global
    ? path.join(configRoot(), "plugins")
    : path.join(projectRoot, ".opencode", "plugins");
  return path.join(pluginDirectory, `skill-lib-${entry.id}.ts`);
}

async function installEntry(entry, state, force, global, projectRoot = process.cwd()) {
  const source = sourcePath(entry);
  await assertSkillDirectory(source, entry.id);
  const destination = path.join(global ? skillsRoot() : projectSkillsRoot(projectRoot), entry.id);
  const key = installRecordKey(entry, global, projectRoot);
  const previous = state.installed[key];
  const targetExists = await exists(destination);
  const sourceHash = await directoryHash(source);
  const pluginSource = entry.pluginPath ? sourcePath({ id: entry.id, path: entry.pluginPath }) : undefined;
  const pluginDestination = pluginSource ? componentPluginDestination(entry, global, projectRoot) : undefined;
  const pluginSourceHash = pluginSource ? await fileHash(pluginSource) : undefined;
  const pluginExists = pluginDestination ? await exists(pluginDestination) : false;
  let installPlugin = Boolean(pluginDestination && !pluginExists);

  if (targetExists && !previous && !await isEmptyDirectory(destination)) {
    throw new Error(`Пакет уже существует и не управляется skill-lib: ${destination}`);
  }
  if (previous && !targetExists) {
    throw new Error(`Управляемое содержимое пакета отсутствует на диске: ${destination}. Удаляй запись о нём из файла состояния вручную, только если это сделано намеренно.`);
  }

  if (pluginDestination && previous?.pluginPath) {
    if (previous.pluginPath !== pluginDestination) {
      throw new Error(`Путь управляемого плагина ${entry.id} отличается от ожидаемого: ${previous.pluginPath}`);
    }
    if (!pluginExists) {
      throw new Error(`Управляемый плагин отсутствует: ${pluginDestination}`);
    }
    const currentPluginHash = await fileHash(pluginDestination);
    if (currentPluginHash !== previous.pluginSha256 && !force) {
      throw new Error(`В плагине ${entry.id} обнаружены локальные изменения; перезапись отменена. Повтори команду с --force только если согласен их перезаписать.`);
    }
    installPlugin = currentPluginHash !== pluginSourceHash;
  } else if (pluginExists && await fileHash(pluginDestination) !== pluginSourceHash) {
    throw new Error(`Плагин уже существует и не управляется skill-lib: ${pluginDestination}`);
  }

  if (previous) {
    const currentHash = await directoryHash(destination);
    if (currentHash !== previous.sha256 && !force) {
      throw new Error(`В содержимом пакета ${entry.id} обнаружены локальные изменения; перезапись отменена. Проверь файлы или повтори команду с флагом --force.`);
    }
    if (currentHash === sourceHash && !installPlugin) {
      state.installed[key] = {
        id: entry.id,
        version: entry.version,
        sha256: sourceHash,
        destination,
        global,
        projectRoot: path.resolve(projectRoot),
        ...(pluginDestination ? { pluginPath: pluginDestination, pluginSha256: pluginSourceHash } : {}),
      };
      await saveState(state, [{ global, projectRoot }]);
      console.log(`Пакет ${entry.id} уже актуален.`);
      return;
    }
    if (currentHash !== sourceHash) await replaceDirectory(source, destination);
    if (installPlugin) await replaceFile(pluginSource, pluginDestination);
    state.installed[key] = {
      id: entry.id,
      version: entry.version,
      sha256: sourceHash,
      destination,
      global,
      projectRoot: path.resolve(projectRoot),
      ...(pluginDestination ? { pluginPath: pluginDestination, pluginSha256: pluginSourceHash } : {}),
    };
    await saveState(state, [{ global, projectRoot }]);
    console.log(`Пакет ${entry.id} обновлён до версии ${entry.version}.`);
    return;
  }

  await mkdir(path.dirname(destination), { recursive: true });
  await replaceDirectory(source, destination);
  if (installPlugin) await replaceFile(pluginSource, pluginDestination);
  state.installed[key] = {
    id: entry.id,
    version: entry.version,
    sha256: sourceHash,
    destination,
    global,
    projectRoot: path.resolve(projectRoot),
    ...(pluginDestination ? { pluginPath: pluginDestination, pluginSha256: pluginSourceHash } : {}),
  };
  await saveState(state, [{ global, projectRoot }]);
  console.log(`Установлен пакет ${entry.id}, версия ${entry.version}.`);
}

async function removeEntry(entry, state, force, global, projectRoot = process.cwd()) {
  const key = installRecordKey(entry, global, projectRoot);
  const previous = state.installed[key];
  if (!previous) throw new Error(`Пакет ${entry.id} не управляется skill-lib.`);
  const destination = previous.destination ?? path.join(global ? skillsRoot() : projectSkillsRoot(projectRoot), entry.id);
  const expectedPluginDestination = entry.pluginPath ? componentPluginDestination(entry, global, projectRoot) : undefined;
  if (previous.pluginPath && previous.pluginPath !== expectedPluginDestination) {
    throw new Error(`Путь управляемого плагина ${entry.id} отличается от ожидаемого: ${previous.pluginPath}`);
  }
  await assertSkillDirectory(destination, entry.id);
  const currentHash = await directoryHash(destination);
  if (currentHash !== previous.sha256 && !force) {
    throw new Error(`В содержимом пакета ${entry.id} обнаружены локальные изменения; удаление отменено. Проверь файлы или повтори команду с флагом --force.`);
  }
  if (previous.pluginPath && await exists(previous.pluginPath)
    && await fileHash(previous.pluginPath) !== previous.pluginSha256 && !force) {
    throw new Error(`В плагине ${entry.id} обнаружены локальные изменения; удаление отменено. Повтори команду с --force только если согласен их удалить.`);
  }
  if (previous.pluginPath) await rm(previous.pluginPath, { force: true });
  await rm(destination, { recursive: true });
  delete state.installed[key];
  await saveState(state, [{ global, projectRoot }]);
  console.log(`Пакет ${entry.id} удалён.`);
}

async function run(args) {
  const [command, ...rest] = args;
  if (!command || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }
  if (command === "--version" || command === "version") {
    const packageJson = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8"));
    console.log(packageJson.version);
    return;
  }

  const force = rest.includes("--force");
  if (rest.includes("--local") && rest.includes("--global")) {
    throw new Error("Выбери только один scope: --local или --global.");
  }
  if ((command === "install" || command === "uninstall")
    && !rest.includes("--local") && !rest.includes("--global")) {
    throw new Error(`Для команды ${command} обязательно укажи scope: --local или --global.`);
  }
  const global = rest.includes("--global");
  const positional = rest.filter((value) => !["--force", "--global", "--local"].includes(value));
  const usesAll = positional.includes("--all");
  if ((command === "install" || command === "uninstall") && usesAll && positional.length !== 1) {
    throw new Error("Флаг --all нельзя использовать вместе с идентификаторами пакетов.");
  }
  const catalog = await loadCatalog();

  if (command === "list") return showCatalog(catalog);
  const state = await loadState();
  if (command === "installed") return showInstalled(state, catalog);

  if (command === "install") {
    if (!global) await assertLocalOpenCodeConfig();
    const selected = usesAll ? availableEntries(catalog) : selectEntries(catalog, positional);
    const errors = [];
    for (const entry of selected) {
      try {
        if (entry.id === selfImprovementSkillID) {
          await runComponentScript(entry, "install", {
            install: () => installSelfImprovement(state, selfImprovementTarget(global), force, entry.version),
          });
        } else if (entry.kind === "instruction") {
          await runComponentScript(entry, "install", {
            install: () => setInstruction(entry, true, global, state, force),
          });
        } else {
          await runComponentScript(entry, "install", {
            install: () => installEntry(entry, state, force, global),
          });
        }
      } catch (error) {
        console.error(`Не удалось установить пакет ${entry.id}: ${error.message}`);
        errors.push(entry.id);
      }
    }
    if (errors.length > 0) throw new Error(`Не удалось установить пакеты: ${errors.join(", ")}.`);
    return;
  }
  if (command === "uninstall") {
    const selected = usesAll
      ? await selectInstalledEntries(catalog, state, global)
      : selectEntries(catalog, positional);
    if (selected.length === 0) {
      console.log(`В ${global ? "глобальной" : "локальной"} области нет управляемых пакетов skill-lib.`);
      return;
    }
    const errors = [];
    for (const entry of selected) {
      try {
        if (entry.id === selfImprovementSkillID) {
          await runComponentScript(entry, "uninstall", {
            uninstall: () => disableSelfImprovement(state, selfImprovementTarget(global), force),
          });
        } else if (entry.kind === "instruction") {
          await runComponentScript(entry, "uninstall", {
            uninstall: () => setInstruction(entry, false, global, state, force),
          });
        } else {
          await runComponentScript(entry, "uninstall", {
            uninstall: () => removeEntry(entry, state, force, global),
          });
        }
      } catch (error) {
        console.error(`Не удалось удалить пакет ${entry.id}: ${error.message}`);
        errors.push(entry.id);
      }
    }
    if (errors.length > 0) throw new Error(`Не удалось удалить пакеты: ${errors.join(", ")}.`);
    return;
  }
  if (command === "update") {
    const entriesByID = new Map(availableEntries(catalog).map((entry) => [entry.id, entry]));
    const requestedIDs = positional.length ? new Set(positional) : undefined;
    const installedRecords = Object.entries(state.installed).filter(([, record]) =>
      !requestedIDs || requestedIDs.has(record.id));
    if (requestedIDs) {
      for (const id of requestedIDs) {
        if (!entriesByID.has(id)) throw new Error(`Неизвестный пакет: ${id}.`);
        const installed = installedRecords.some(([, record]) => record.id === id)
          || Object.values(state.components ?? {}).some((record) => record.id === id)
          || (id === selfImprovementSkillID && Object.keys(state.selfImprovement ?? {}).length > 0);
        if (!installed) {
          throw new Error(`Пакет ${id} не установлен; сначала выполни команду 'install'.`);
        }
      }
    }
    if (installedRecords.length === 0
      && Object.keys(state.components ?? {}).length === 0
      && Object.keys(state.selfImprovement ?? {}).length === 0) {
      throw new Error("Пакеты skill-lib не установлены.");
    }
    const errors = [];
    for (const [key, record] of installedRecords) {
      const entry = entriesByID.get(record.id ?? key);
      if (!entry) continue;
      try {
        await runComponentScript(entry, "install", {
          install: () => installEntry(entry, state, force, record.global ?? true, record.projectRoot ?? process.cwd()),
        });
      } catch (error) {
        console.error(`Не удалось обновить пакет ${entry.id}: ${error.message}`);
        errors.push(entry.id);
      }
    }
    if (errors.length > 0) throw new Error(`Не удалось обновить пакеты: ${errors.join(", ")}.`);
    const instructionEntries = new Map(availableEntries(catalog).map((entry) => [entry.id, entry]));
    for (const componentRecord of Object.values(state.components ?? {})) {
      const entry = instructionEntries.get(componentRecord.id);
      if (!entry || entry.kind !== "instruction" || (requestedIDs && !requestedIDs.has(entry.id))) continue;
      await runComponentScript(entry, "install", {
        install: () => setInstruction(
          entry,
          true,
          componentRecord.global,
          state,
          force,
          componentRecord.projectRoot,
        ),
      });
    }
    if (!requestedIDs || requestedIDs.has(selfImprovementSkillID)) {
      await updateSelfImprovement(
        state,
        force,
        requestedIDs ? selfImprovementSkillID : undefined,
        entriesByID.get(selfImprovementSkillID)?.version,
      );
    }
    return;
  }
  throw new Error(`Неизвестная команда: ${command}. Справку можно посмотреть командой 'skill-lib help'.`);
}

run(process.argv.slice(2)).catch((error) => {
  console.error(`Ошибка skill-lib: ${error.message}`);
  process.exitCode = 1;
});
