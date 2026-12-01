import os from "node:os";
import type { AutoEditProviderStatus } from "../../../src/shared/autoEdit/types";
import { runProcess } from "../process";
import { cliEnv, resolveCli } from "../resolveCli";
import { type AutoEditProvider, type CompletionRequest, firstLine, parseJsonLoose } from "./types";

const MODELS = [
	{ id: "haiku", label: "Haiku (rapide)" },
	{ id: "sonnet", label: "Sonnet" },
	{ id: "opus", label: "Opus" },
];

const TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Claude Code in print mode, on the user's own subscription. `--bare` is not
 * used because it disables OAuth; instead tools, MCP servers, settings and
 * session history are all turned off, and it runs from an empty directory.
 */
export const claudeCodeProvider: AutoEditProvider = {
	async status(): Promise<AutoEditProviderStatus> {
		const binary = await resolveCli("claude");
		if (!binary) {
			return {
				id: "claude-code",
				label: "Claude Code",
				available: false,
				message: "Claude Code n'est pas installé (commande « claude » introuvable).",
				models: MODELS,
			};
		}
		return { id: "claude-code", label: "Claude Code", available: true, models: MODELS };
	},

	async complete(request: CompletionRequest) {
		const binary = await resolveCli("claude");
		if (!binary) throw new Error("Claude Code n'est pas installé.");
		const { stdout, stderr, code } = await runProcess(binary, {
			args: [
				"-p",
				"--output-format",
				"json",
				"--json-schema",
				JSON.stringify(request.schema),
				"--model",
				request.model || "sonnet",
				"--tools",
				"",
				"--strict-mcp-config",
				"--setting-sources",
				"",
				"--no-session-persistence",
				"--system-prompt",
				request.system,
			],
			input: request.prompt,
			cwd: os.tmpdir(),
			env: cliEnv(binary),
			signal: request.signal,
			timeoutMs: TIMEOUT_MS,
		});

		let envelope: Record<string, unknown> | null = null;
		try {
			envelope = JSON.parse(stdout) as Record<string, unknown>;
		} catch {
			envelope = null;
		}
		if (code !== 0 || !envelope || envelope.is_error) {
			const detail =
				(typeof envelope?.result === "string" && envelope.result) || stderr || stdout;
			if (/log ?in|authenticat|\/login/i.test(detail)) {
				throw new Error(
					"Claude Code n'est pas connecté. Lance « claude » une fois pour te connecter.",
				);
			}
			throw new Error(`Claude Code : ${firstLine(detail, "échec de l'appel")}`);
		}
		if (envelope.structured_output && typeof envelope.structured_output === "object") {
			return envelope.structured_output;
		}
		return parseJsonLoose(String(envelope.result ?? ""));
	},
};
