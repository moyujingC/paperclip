import { constants as fsConstants, promises as fs } from "node:fs";
import path from "node:path";

function splitPath(pathValue: string): string[] {
  return pathValue.split(process.platform === "win32" ? ";" : ":").filter(Boolean);
}

function windowsPathExts(env: NodeJS.ProcessEnv): string[] {
  return (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean);
}

async function isExecutable(candidate: string): Promise<boolean> {
  try {
    await fs.access(candidate, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function resolveFromPath(command: string, cwd: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  if (command.includes("/") || command.includes("\\")) {
    const absolute = path.isAbsolute(command) ? command : path.resolve(cwd, command);
    return (await isExecutable(absolute)) ? absolute : null;
  }

  const pathValue = env.PATH ?? env.Path ?? "";
  const exts = process.platform === "win32" ? windowsPathExts(env) : [""];
  const hasExtension = process.platform === "win32" && path.extname(command).length > 0;

  for (const dir of splitPath(pathValue)) {
    const candidates =
      process.platform === "win32"
        ? hasExtension
          ? [path.join(dir, command)]
          : exts.map((ext) => path.join(dir, `${command}${ext}`))
        : [path.join(dir, command)];
    for (const candidate of candidates) {
      if (await isExecutable(candidate)) return candidate;
    }
  }

  return null;
}

function commandLooksLikeCodex(command: string): boolean {
  const base = path.basename(command).toLowerCase();
  return base === "codex" || base === "codex.cmd" || base === "codex.exe";
}

function codexFallbackCandidates(env: NodeJS.ProcessEnv): string[] {
  const fromEnv = typeof env.PAPERCLIP_CODEX_COMMAND_FALLBACK === "string"
    ? env.PAPERCLIP_CODEX_COMMAND_FALLBACK
      .split(path.delimiter)
      .map((value) => value.trim())
      .filter(Boolean)
    : [];

  if (process.platform !== "darwin") return fromEnv;

  return [
    ...fromEnv,
    "/Applications/Codex.app/Contents/Resources/codex",
  ];
}

export async function resolveCodexCommand(command: string, cwd: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  const resolved = await resolveFromPath(command, cwd, env);
  if (resolved) return resolved;
  if (!commandLooksLikeCodex(command)) return null;

  for (const candidate of codexFallbackCandidates(env)) {
    if (await isExecutable(candidate)) return candidate;
  }

  return null;
}

export async function ensureCodexCommandResolvable(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const resolved = await resolveCodexCommand(command, cwd, env);
  if (resolved) return resolved;

  if (command.includes("/") || command.includes("\\")) {
    const absolute = path.isAbsolute(command) ? command : path.resolve(cwd, command);
    throw new Error(`Command is not executable: "${command}" (resolved: "${absolute}")`);
  }
  throw new Error(`Command not found in PATH: "${command}"`);
}
