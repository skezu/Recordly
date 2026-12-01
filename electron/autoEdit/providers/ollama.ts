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

/** Long enough for a full list of drops; stops a model that never closes its JSON. */
const MAX_OUTPUT_TOKENS = 4096;

/**
 * Stream the reply so headers arrive at once: a non-streamed answer from a large
 * local model can exceed Node fetch's 300 s header timeout. Thinking is turned
 * off because some local models (gemma4) otherwise reason without end here.
 */
async function chat(
	request: CompletionRequest,
	signal: AbortSignal,
	disableThinking: boolean,
): Promise<string> {
	const response = await fetch(`${OLLAMA_URL}/api/chat`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		signal,
		body: JSON.stringify({
			model: request.model,
			stream: true,
			...(disableThinking ? { think: false } : {}),
			format: request.schema,
			options: { temperature: 0, num_predict: MAX_OUTPUT_TOKENS },
			messages: [
				{ role: "system", content: request.system },
				{ role: "user", content: request.prompt },
			],
		}),
	});
	if (!response.ok || !response.body) {
		throw new Error(
			`Ollama : ${response.status} ${await response.text().catch(() => "")}`.trim(),
		);
	}
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let content = "";
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		let newline = buffer.indexOf("\n");
		while (newline >= 0) {
			const line = buffer.slice(0, newline).trim();
			buffer = buffer.slice(newline + 1);
			newline = buffer.indexOf("\n");
			if (!line) continue;
			const chunk = JSON.parse(line) as { error?: string; message?: { content?: string } };
			if (chunk.error) throw new Error(`Ollama : ${chunk.error}`);
			content += chunk.message?.content ?? "";
		}
	}
	if (!content.trim()) {
		throw new Error(
			`${request.model} n'a renvoyé aucune réponse. Essaie un autre modèle, ou Claude Code / Antigravity.`,
		);
	}
	return content;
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
		try {
			return parseJsonLoose(await chat(request, signal, true));
		} catch (error) {
			// Models without a thinking mode reject `think`; ask again without it.
			if (error instanceof Error && /think/i.test(error.message)) {
				return parseJsonLoose(await chat(request, signal, false));
			}
			throw error;
		}
	},
};
