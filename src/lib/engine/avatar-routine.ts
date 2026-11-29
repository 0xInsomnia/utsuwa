// Offline, opt-in free time. No chat messages, tools, or network calls.
export const ROUTINES = [
	{ id: 'relax', url: '/animations/neliel/neliel_o_idle_4.vrma', durationMs: 18000 },
	{ id: 'reflect', url: '/animations/neliel/neliel_o_think.vrma', durationMs: 9000 },
	{ id: 'dance', url: '/animations/neliel/neliel_q_dance.vrma', durationMs: 6000 },
	{ id: 'change_stance', url: '/animations/neliel/neliel_o_idle_2.vrma', durationMs: 16000 }
] as const;
export type RoutineState = { phase: 'rest' | 'activity'; until: number; index: number };
export function advanceRoutine(state: RoutineState | null, now: number, allowed: boolean, random = Math.random): RoutineState | null {
	if (!allowed) return null;
	if (!state) return { phase: 'rest', until: now + 20000, index: -1 };
	if (now < state.until) return state;
	if (state.phase === 'activity') return { phase: 'rest', until: now + 25000 + Math.floor(random() * 30000), index: state.index };
	const choices = ROUTINES.map((_, i) => i).filter(i => i !== state.index);
	const index = choices[Math.min(choices.length - 1, Math.max(0, Math.floor(random() * choices.length)))];
	return { phase: 'activity', until: now + ROUTINES[index].durationMs, index };
}
export function routineUrl(state: RoutineState | null): string | null {
	return state?.phase === 'activity' ? ROUTINES[state.index]?.url ?? null : null;
}
