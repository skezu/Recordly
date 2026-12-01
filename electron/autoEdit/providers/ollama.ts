import { spawn } from "node:child_process";
import type { AutoEditProviderStatus } from "../../../src/shared/autoEdit/types";
import { cliEnv, resolveCli } from "../resolveCli";
import { type AutoEditProvider, type CompletionRequest, parseJsonLoose } from "./types";

const OLLAMA_URL = process.env.OLLAMA_HOST?.startsWith("http")
	? process.env.OLLAMA_HOST.replace(/\/$/, "")
	: "http://127.0.0.1:11434";
const TIMEOUT_MS = 10 * 60 * 1000;

interface OllamaTag {
	name: string;
	details?: { parameter_size?: string; family?: string };
}

async function fetchTags(signal?: AbortSignal): Promise<OllamaTag[]> {
	const response = await fetch(`${OLLAMA_URL}/api/tags`, {
		signal: signal ?? AbortSignal.timeout(2500),
	});
	if (!response.ok) throw new Error(`Ollama ${response.status}`);
	const body = (await response.json()) as { models?: OllamaTag[] };
	return body.models ?? [];
}

/** Start `ollama serve` in the background, then wait for it to answer. */
export async function startOllama(): Promise<boolean> {
	try {
		await fetchTags();
		return true;
	} catch {
		/* Not running yet. */
	}
	const binary = await resolveCli("ollama");
	if (!binary) return false;
	const child = spawn(binary, ["serve"], {
		detached: true,
		stdio: "ignore",
		env: cliEnv(binary),
	});
	child.unref();
	for (let attempt = 0; attempt < 20; attempt++) {
		await new Promise((resolve) => setTimeout(resolve, 500));
		try {
			await fetchTags();
			return true;
		} catch {
			/* Keep waiting. */
		}
	}
	return false;
}

/** A local model served by Ollama. Nothing leaves the machine. */
export const ollamaProvider: AutoEditProvider = {
	async status(): Promise<AutoEditProviderStatus> {
		try {
			const tags = await fetchTags();
			return {
				id: "ollama",
				label: "Ollama",
				available: tags.length > 0,
				message:
					tags.length > 0 ? undefined : "Aucun modèle Ollama installé (ollama pull …).",
				models: tags.map((tag) => ({
					id: tag.name,
					label: tag.details?.parameter_size
						? `${tag.name} · ${tag.details.parameter_size}`
						: tag.name,
				})),
			};
		} catch {
			const installed = Boolean(await resolveCli("ollama"));
			return {
				id: "ollama",
				label: "Ollama",
				available: false,
				canStart: installed,
				message: installed
					? "Ollama est installé mais arrêté."
					: "Ollama n'est pas installé.",
				models: [],
			};
		}
	},

	async complete(request: CompletionRequest) {
		if (!request.model) throw new Error("Choisis un modèle Ollama.");
		const signal = request.signal
			? AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)])
			: AbortSignal.timeout(TIMEOUT_MS);
		const response = await fetch(`${OLLAMA_URL}/api/chat`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			signal,
			body: JSON.stringify({
				model: request.model,
				stream: false,
				format: request.schema,
				options: { temperature: 0 },
				messages: [
					{ role: "system", content: request.system },
					{ role: "user", content: request.prompt },
				],
			}),
		});
		if (!response.ok) {
			throw new Error(
				`Ollama : ${response.status} ${await response.text().catch(() => "")}`.trim(),
			);
		}
		const body = (await response.json()) as { message?: { content?: string } };
		return parseJsonLoose(body.message?.content ?? "");
	},
};
