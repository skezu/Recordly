import os from "node:os";
import type {
	AutoEditModelOption,
	AutoEditProviderStatus,
} from "../../../src/shared/autoEdit/types";
import { runProcess } from "../process";
import { cliEnv, resolveCli } from "../resolveCli";
import { type AutoEditProvider, type CompletionRequest, firstLine, parseJsonLoose } from "./types";

const TIMEOUT_MS = 5 * 60 * 1000;
let cachedModels: { at: number; models: AutoEditModelOption[] } | null = null;

/** `agy models` prints "<id>\t<label>" lines after a "Fetching…" header. */
export function parseAgyModels(stdout: string): AutoEditModelOption[] {
	return stdout
		.split("\n")
		.map((line) => line.split("\t"))
		.filter((parts) => parts.length >= 2 && /^[a-z0-9][\w.-]*$/i.test(parts[0].trim()))
		.map(([id, label]) => ({ id: id.trim(), label: label.trim() }));
}

async function listModels(binary: string): Promise<AutoEditModelOption[]> {
	if (cachedModels && Date.now() - cachedModels.at < 10 * 60 * 1000) return cachedModels.models;
	const { stdout, code } = await runProcess(binary, {
		args: ["models"],
		env: cliEnv(binary),
		timeoutMs: 30_000,
	});
	if (code !== 0) return [];
	const models = parseAgyModels(stdout);
	cachedModels = { at: Date.now(), models };
	return models;
}

/** Google Antigravity CLI in print mode, on the user's own subscription. */
export const antigravityProvider: AutoEditProvider = {
	async status(): Promise<AutoEditProviderStatus> {
		const binary = await resolveCli("agy");
		if (!binary) {
			return {
				id: "antigravity",
				label: "Antigravity",
				available: false,
				message: "Antigravity n'est pas installé (commande « agy » introuvable).",
				models: [],
			};
		}
		const models = await listModels(binary).catch(() => []);
		return {
			id: "antigravity",
			label: "Antigravity",
			available: models.length > 0,
			message: models.length > 0 ? undefined : "Antigravity ne répond pas. Es-tu connecté ?",
			models,
		};
	},

	async complete(request: CompletionRequest) {
		const binary = await resolveCli("agy");
		if (!binary) throw new Error("Antigravity n'est pas installé.");
		const args = [
			"--output-format",
			"json",
			"--json-schema",
			JSON.stringify(request.schema),
			"--mode",
			"plan",
			...(request.model ? ["--model", request.model] : []),
			// agy takes the prompt as the value of -p, not from stdin.
			"-p",
			`${request.system}\n\n${request.prompt}`,
		];
		const { stdout, stderr, code } = await runProcess(binary, {
			args,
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
		if (code !== 0 || !envelope || envelope.status !== "SUCCESS") {
			throw new Error(`Antigravity : ${firstLine(stderr || stdout, "échec de l'appel")}`);
		}
		if (envelope.structured_output && typeof envelope.structured_output === "object") {
			return envelope.structured_output;
		}
		return parseJsonLoose(String(envelope.response ?? ""));
	},
};
