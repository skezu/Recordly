import { spawn } from "node:child_process";

export interface RunProcessOptions {
	args: string[];
	input?: string;
	signal?: AbortSignal;
	timeoutMs?: number;
	cwd?: string;
	env?: NodeJS.ProcessEnv;
	/** Called with each stderr chunk (ffmpeg progress). */
	onStderr?: (chunk: string) => void;
	maxOutputBytes?: number;
}

export interface RunProcessResult {
	code: number | null;
	stdout: string;
	stderr: string;
}

export class ProcessAbortedError extends Error {
	constructor() {
		super("Canceled");
		this.name = "ProcessAbortedError";
	}
}

/** Spawn a process, collect its output, and kill it on abort or timeout. */
export function runProcess(command: string, options: RunProcessOptions): Promise<RunProcessResult> {
	const maxBytes = options.maxOutputBytes ?? 32 * 1024 * 1024;
	return new Promise((resolve, reject) => {
		if (options.signal?.aborted) {
			reject(new ProcessAbortedError());
			return;
		}
		const child = spawn(command, options.args, {
			cwd: options.cwd,
			env: options.env ?? process.env,
			stdio: ["pipe", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		let settled = false;
		let timedOut = false;

		const finish = (fn: () => void) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			options.signal?.removeEventListener("abort", onAbort);
			fn();
		};
		const onAbort = () => {
			child.kill("SIGTERM");
			finish(() => reject(new ProcessAbortedError()));
		};
		const timer = options.timeoutMs
			? setTimeout(() => {
					timedOut = true;
					child.kill("SIGTERM");
				}, options.timeoutMs)
			: undefined;
		options.signal?.addEventListener("abort", onAbort, { once: true });

		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		child.stdout.on("data", (chunk: string) => {
			if (stdout.length < maxBytes) stdout += chunk;
		});
		child.stderr.on("data", (chunk: string) => {
			if (stderr.length < maxBytes) stderr += chunk;
			options.onStderr?.(chunk);
		});
		child.on("error", (error) => finish(() => reject(error)));
		child.on("close", (code) =>
			finish(() => {
				if (timedOut) reject(new Error(`${command} timed out`));
				else resolve({ code, stdout, stderr });
			}),
		);
		child.stdin.on("error", () => {
			/* The process may exit before reading its input. */
		});
		child.stdin.end(options.input ?? "");
	});
}
