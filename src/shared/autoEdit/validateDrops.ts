import type { ClauseWindow } from "./clauses";
import type { AutoEditDrop, AutoEditDropType } from "./types";

const DROP_TYPES = new Set<AutoEditDropType>(["retake", "false_start", "filler"]);

/**
 * A window where the model drops more than this share of clauses is ignored.
 * Retakes can legitimately be most of a short passage, so only a near-total
 * removal is treated as a model failure.
 */
export const MAX_DROPPED_SHARE = 0.8;

export interface DropValidation {
	drops: AutoEditDrop[];
	warnings: string[];
}

function extractDropsArray(raw: unknown): unknown[] {
	if (Array.isArray(raw)) return raw;
	if (raw && typeof raw === "object" && Array.isArray((raw as { drops?: unknown }).drops)) {
		return (raw as { drops: unknown[] }).drops;
	}
	return [];
}

/** Keep only well-formed decisions about the window's own clauses. */
export function validateDrops(
	raw: unknown,
	window: ClauseWindow,
	allowedTypes: AutoEditDropType[],
): DropValidation {
	const warnings: string[] = [];
	const indexById = new Map(window.clauses.map((clause) => [clause.id, clause.index]));
	const allowed = new Set(allowedTypes);
	const accepted = new Map<string, AutoEditDrop>();

	for (const item of extractDropsArray(raw)) {
		if (!item || typeof item !== "object") continue;
		const { id, type, keptId, reason } = item as Record<string, unknown>;
		if (typeof id !== "string" || !indexById.has(id)) continue;
		if (typeof type !== "string" || !DROP_TYPES.has(type as AutoEditDropType)) continue;
		if (!allowed.has(type as AutoEditDropType)) continue;
		if (!window.coreIds.has(id)) continue;

		const drop: AutoEditDrop = {
			id,
			type: type as AutoEditDropType,
			reason: typeof reason === "string" ? reason.slice(0, 160) : undefined,
		};
		if (drop.type === "retake") {
			const keptIndex = typeof keptId === "string" ? indexById.get(keptId) : undefined;
			// A retake must point to a later clause that is itself kept.
			if (keptIndex === undefined || keptIndex <= (indexById.get(id) as number)) continue;
			drop.keptId = keptId as string;
		}
		accepted.set(id, drop);
	}

	// Retakes can chain (take 1 → take 2 → take 3). Point each one at the take that
	// actually survives; drop the decision if the chain ends on a removed clause.
	for (const drop of [...accepted.values()]) {
		if (!drop.keptId) continue;
		let target = drop.keptId;
		const seen = new Set([drop.id]);
		while (accepted.get(target)?.type === "retake" && !seen.has(target)) {
			seen.add(target);
			target = accepted.get(target)?.keptId as string;
		}
		if (accepted.has(target)) {
			accepted.delete(drop.id);
		} else {
			drop.keptId = target;
		}
	}

	const coreCount = window.coreIds.size;
	if (coreCount >= 6 && accepted.size / coreCount > MAX_DROPPED_SHARE) {
		warnings.push(
			`The agent wanted to remove ${accepted.size} of ${coreCount} clauses in one passage; that passage was left untouched.`,
		);
		return { drops: [], warnings };
	}

	return { drops: [...accepted.values()], warnings };
}
