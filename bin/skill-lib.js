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
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalogPath = path.join(packageRoot, "catalog.json");
const coreInstructionPath = path.join(packageRoot, "core", "session-scope.md");
const installedCoreInstructionPath = path.join("skill-lib", "core", "session-scope.md");
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const coreDiscovery = "<!-- skill-lib:core-discovery -->\n<!-- skill-lib core instructions: `skill-lib core enable` restores the default session-scope rule; `skill-lib core status` shows whether it is enabled. -->";

function configRoot() {
  return process.env.SKILL_LIB_OPENCODE_CONFIG
    ? path.resolve(process.env.SKILL_LIB_OPENCODE_CONFIG)
    : path.join(os.homedir(), ".config", "opencode");
}

function skillsRoot() {
  return path.join(configRoot(), "skills");
}

function statePath() {
  return path.join(configRoot(), "skill-lib", "state.json");
}

function printHelp() {
  console.log(`skill-lib — install curated skills for OpenCode

Usage:
  skill-lib list
  skill-lib installed
  skill-lib install <id...> | --all
  skill-lib update [id...]
  skill-lib remove <id...>
  skill-lib core <enable|disable|status>

Install and update only manage skills recorded by skill-lib. Existing
unmanaged skills and locally edited managed skills are protected.
`);
}

async function loadCatalog() {
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.skills)) {
    throw new Error("Unsupported or invalid catalog.json.");
  }

  const ids = new Set();
  for (const entry of catalog.skills) {
    if (!idPattern.test(entry.id) || ids.has(entry.id)) {
      throw new Error(`Invalid or duplicate skill ID in catalog: ${entry.id}`);
    }
    if (typeof entry.version !== "string" || typeof entry.path !== "string") {
      throw new Error(`Skill ${entry.id} is missing its version or path.`);
    }
    ids.add(entry.id);
  }
  return catalog;
}

async function loadState() {
  try {
    const state = JSON.parse(await readFile(statePath(), "utf8"));
    if (state.schemaVersion !== 1 || typeof state.installed !== "object" || state.installed === null) {
      throw new Error("Invalid skill-lib state file; refusing to replace it.");
    }
    return state;
  } catch (error) {
    if (error.code === "ENOENT") return { schemaVersion: 1, installed: {} };
    throw error;
  }
}

async function saveState(state) {
  const destination = statePath();
  await mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, "utf8");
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
    throw new Error("Found global opencode.jsonc; skill-lib currently manages only a valid JSON opencode.json and will not create a competing config file.");
  }
  let config = {};
  try {
    config = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw new Error(`Cannot safely update ${configPath}; expected valid JSON without comments.`);
    }
  }
  if (config.instructions !== undefined && !Array.isArray(config.instructions)) {
    throw new Error(`Cannot safely update ${configPath}; "instructions" must be an array.`);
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
  console.log(`Core instructions ${enabled ? "enabled" : "disabled"}.`);
}

async function showCoreStatus() {
  console.log(await isCoreEnabled() ? "Core instructions enabled." : "Core instructions disabled.");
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
      throw new Error(`Symbolic links are not supported in skills: ${childRelative}`);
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

function sourcePath(entry) {
  const resolved = path.resolve(packageRoot, entry.path);
  const relative = path.relative(packageRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Skill path escapes the library: ${entry.id}`);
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

function selectEntries(catalog, ids, allowAll = false) {
  const entries = new Map(catalog.skills.map((entry) => [entry.id, entry]));
  if (ids.length === 1 && ids[0] === "--all" && allowAll) return catalog.skills;
  if (ids.length === 0) throw new Error("Specify at least one skill ID.");
  return ids.map((id) => {
    const entry = entries.get(id);
    if (!entry) throw new Error(`Unknown skill: ${id}. Run 'skill-lib list' to see available skills.`);
    return entry;
  });
}

async function showCatalog(catalog) {
  const state = await loadState();
  for (const entry of catalog.skills) {
    const installed = state.installed[entry.id];
    const status = installed ? `installed ${installed.version}` : "not installed";
    console.log(`${entry.id}\t${entry.version}\t${status}\t${entry.description}`);
  }
}

async function showInstalled(state) {
  const entries = Object.entries(state.installed);
  if (entries.length === 0) {
    console.log("No skill-lib skills are installed.");
    return;
  }
  for (const [id, record] of entries.sort(([left], [right]) => left.localeCompare(right))) {
    console.log(`${id}\t${record.version}`);
  }
}

async function installEntry(entry, state, force) {
  const source = sourcePath(entry);
  await assertSkillDirectory(source, entry.id);
  const destination = path.join(skillsRoot(), entry.id);
  const previous = state.installed[entry.id];
  const targetExists = await exists(destination);

  if (targetExists && !previous && !await isEmptyDirectory(destination)) {
    throw new Error(`Skill already exists and is not managed by skill-lib: ${destination}`);
  }
  if (previous && !targetExists) {
    throw new Error(`Managed skill is missing from disk: ${destination}. Remove its state entry manually only if intentional.`);
  }

  if (previous) {
    const currentHash = await directoryHash(destination);
    if (currentHash !== previous.sha256 && !force) {
      throw new Error(`Local changes detected in ${entry.id}; refusing to overwrite. Review the files or rerun with --force.`);
    }
    const sourceHash = await directoryHash(source);
    if (currentHash === sourceHash) {
      state.installed[entry.id] = { version: entry.version, sha256: sourceHash };
      await saveState(state);
      console.log(`${entry.id} is already up to date.`);
      return;
    }
    await replaceDirectory(source, destination);
    state.installed[entry.id] = { version: entry.version, sha256: sourceHash };
    await saveState(state);
    console.log(`Updated ${entry.id} to ${entry.version}.`);
    return;
  }

  await mkdir(path.dirname(destination), { recursive: true });
  const sourceHash = await directoryHash(source);
  await replaceDirectory(source, destination);
  state.installed[entry.id] = { version: entry.version, sha256: sourceHash };
  await saveState(state);
  console.log(`Installed ${entry.id} ${entry.version}.`);
}

async function removeEntry(entry, state, force) {
  const previous = state.installed[entry.id];
  if (!previous) throw new Error(`${entry.id} is not managed by skill-lib.`);
  const destination = path.join(skillsRoot(), entry.id);
  await assertSkillDirectory(destination, entry.id);
  const currentHash = await directoryHash(destination);
  if (currentHash !== previous.sha256 && !force) {
    throw new Error(`Local changes detected in ${entry.id}; refusing to delete. Review the files or rerun with --force.`);
  }
  await rm(destination, { recursive: true });
  delete state.installed[entry.id];
  await saveState(state);
  console.log(`Removed ${entry.id}.`);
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
  const positional = rest.filter((value) => value !== "--force");
  if (command === "core") {
    if (positional.length !== 1 || !["enable", "disable", "status"].includes(positional[0])) {
      throw new Error("Usage: skill-lib core <enable|disable|status>.");
    }
    if (positional[0] === "status") return showCoreStatus();
    return setCoreInstruction(positional[0] === "enable");
  }
  const catalog = await loadCatalog();

  if (command === "list") return showCatalog(catalog);
  const state = await loadState();
  if (command === "installed") return showInstalled(state);

  if (command === "install") {
    const selected = selectEntries(catalog, positional, true);
    const errors = [];
    for (const entry of selected) {
      try {
        await installEntry(entry, state, force);
      } catch (error) {
        console.error(`Failed to install ${entry.id}: ${error.message}`);
        errors.push(entry.id);
      }
    }
    if (errors.length > 0) throw new Error(`Could not install: ${errors.join(", ")}.`);
    await setCoreInstruction(true);
    return;
  }
  if (command === "update") {
    const installedIds = Object.keys(state.installed);
    const selected = positional.length
      ? selectEntries(catalog, positional)
      : selectEntries(catalog, installedIds);
    const errors = [];
    for (const entry of selected) {
      try {
        if (!state.installed[entry.id]) throw new Error(`${entry.id} is not installed; use 'install' first.`);
        await installEntry(entry, state, force);
      } catch (error) {
        console.error(`Failed to update ${entry.id}: ${error.message}`);
        errors.push(entry.id);
      }
    }
    if (errors.length > 0) throw new Error(`Could not update: ${errors.join(", ")}.`);
    if (await isCoreEnabled()) await setCoreInstruction(true);
    return;
  }
  if (command === "remove") {
    const selected = selectEntries(catalog, positional);
    const errors = [];
    for (const entry of selected) {
      try {
        await removeEntry(entry, state, force);
      } catch (error) {
        console.error(`Failed to remove ${entry.id}: ${error.message}`);
        errors.push(entry.id);
      }
    }
    if (errors.length > 0) throw new Error(`Could not remove: ${errors.join(", ")}.`);
    return;
  }
  throw new Error(`Unknown command: ${command}. Run 'skill-lib help'.`);
}

run(process.argv.slice(2)).catch((error) => {
  console.error(`skill-lib: ${error.message}`);
  process.exitCode = 1;
});
