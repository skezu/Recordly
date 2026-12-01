import type { AutoEditProviderStatus } from "../../../src/shared/autoEdit/types";

export interface CompletionRequest {
	prompt: string;
	system: string;
	schema: object;
	model?: string;
	signal?: AbortSignal;
}

export interface AutoEditProvider {
	status(): Promise<AutoEditProviderStatus>;
	/** Returns the parsed JSON object the model produced. */
	complete(request: CompletionRequest): Promise<unknown>;
}

/** Models sometimes wrap JSON in prose or a code fence. */
export function parseJsonLoose(text: string): unknown {
	const trimmed = text.trim();
	try {
		return JSON.parse(trimmed);
	} catch {
		const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
		const candidate =
			fenced?.[1] ?? trimmed.slice(trimmed.indexOf("{"), trimmed.lastIndexOf("}") + 1);
		return JSON.parse(candidate);
	}
}

export function firstLine(text: string, fallback: string): string {
	const line = text
		.split("\n")
		.map((part) => part.trim())
		.find((part) => part.length > 0);
	return (line ?? fallback).slice(0, 300);
}
