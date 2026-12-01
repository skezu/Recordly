import type {
	AutoEditProviderId,
	AutoEditProviderStatus,
} from "../../../src/shared/autoEdit/types";
import { antigravityProvider } from "./antigravity";
import { claudeCodeProvider } from "./claudeCode";
import { ollamaProvider } from "./ollama";
import type { AutoEditProvider } from "./types";

const PROVIDERS = {
	"claude-code": claudeCodeProvider,
	antigravity: antigravityProvider,
	ollama: ollamaProvider,
} satisfies Record<Exclude<AutoEditProviderId, "none">, AutoEditProvider>;

export function getProvider(id: Exclude<AutoEditProviderId, "none">): AutoEditProvider {
	const provider = PROVIDERS[id];
	if (!provider) throw new Error(`Unknown AI provider: ${id}`);
	return provider;
}

const LABELS: Record<keyof typeof PROVIDERS, string> = {
	"claude-code": "Claude Code",
	antigravity: "Antigravity",
	ollama: "Ollama",
};

export async function listProviderStatuses(): Promise<AutoEditProviderStatus[]> {
	return Promise.all(
		(Object.keys(PROVIDERS) as Array<keyof typeof PROVIDERS>).map((id) =>
			PROVIDERS[id].status().catch(
				(error): AutoEditProviderStatus => ({
					id,
					label: LABELS[id],
					available: false,
					message: error instanceof Error ? error.message : String(error),
					models: [],
				}),
			),
		),
	);
}
