import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runProcess } from "./process";

/**
 * An app opened from the Finder doesn't inherit the shell PATH, so `claude`
 * and `agy` (usually in ~/.local/bin) aren't found by name. Ask the login shell,
 * then try the usual install locations.
 */
const cache = new Map<string, string | null>();

async function isExecutable(filePath: string): Promise<boolean> {
	try {
		await fs.access(filePath, fsConstants.X_OK);
		return (await fs.stat(filePath)).isFile();
	} catch {
		return false;
	}
}

function candidateDirs(): string[] {
	const home = os.homedir();
	return [
		path.join(home, ".local", "bin"),
		path.join(home, ".claude", "local"),
		path.join(home, ".npm-global", "bin"),
		path.join(home, ".bun", "bin"),
		"/opt/homebrew/bin",
		"/usr/local/bin",
		"/usr/bin",
	];
}

async function fromLoginShell(name: string): Promise<string | null> {
	if (process.platform === "win32") return null;
	const shell = process.env.SHELL || "/bin/zsh";
	try {
		const { stdout, code } = await runProcess(shell, {
			args: ["-ilc", `command -v ${name}`],
			timeoutMs: 5000,
		});
		if (code !== 0) return null;
		const resolved = stdout
			.split("\n")
			.map((line) => line.trim())
			.reverse()
			.find((line) => path.isAbsolute(line));
		return resolved && (await isExecutable(resolved)) ? resolved : null;
	} catch {
		return null;
	}
}

export async function resolveCli(name: "claude" | "agy" | "ollama"): Promise<string | null> {
	if (cache.has(name)) return cache.get(name) ?? null;
	let resolved: string | null = null;
	for (const dir of candidateDirs()) {
		const candidate = path.join(dir, process.platform === "win32" ? `${name}.exe` : name);
		if (await isExecutable(candidate)) {
			resolved = candidate;
			break;
		}
	}
	resolved ??= await fromLoginShell(name);
	cache.set(name, resolved);
	return resolved;
}

/** PATH for child CLIs: they may launch node or other helpers by name. */
export function cliEnv(binaryPath: string): NodeJS.ProcessEnv {
	const dirs = [path.dirname(binaryPath), ...candidateDirs(), process.env.PATH ?? ""];
	return { ...process.env, PATH: [...new Set(dirs.filter(Boolean))].join(path.delimiter) };
}

export function clearCliCache() {
	cache.clear();
}
