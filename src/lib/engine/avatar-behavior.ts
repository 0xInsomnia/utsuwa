// Local animation decisions only: no LLM requests and no simulated user activity.
export type AvatarBehavior = 'idle' | 'waiting' | 'listening' | 'thinking' | 'speaking';
export function selectAvatarBehavior(input: { speaking: boolean; thinking: boolean; listening: boolean; typing: boolean; inactiveMs: number }): AvatarBehavior {
	if (input.speaking) return 'speaking';
	if (input.thinking) return 'thinking';
	if (input.listening || input.typing) return 'listening';
	return input.inactiveMs >= 45_000 ? 'waiting' : 'idle';
}
export const BEHAVIOR_CLIPS: Record<AvatarBehavior, readonly string[]> = {
	idle: [],
	waiting: ['/animations/neliel/neliel_o_idle_2.vrma', '/animations/neliel/neliel_o_idle_3.vrma', '/animations/neliel/neliel_o_idle_4.vrma'],
	listening: ['/animations/neliel/neliel_o_idle_3.vrma', '/animations/neliel/neliel_o_idle_4.vrma'],
	thinking: ['/animations/neliel/neliel_o_think.vrma'],
	speaking: ['/animations/talking.vrma', '/animations/neliel/neliel_o_talking_4.vrma', '/animations/neliel/neliel_o_talking_5.vrma', '/animations/neliel/neliel_o_talking_7.vrma']
};
export function chooseBehaviorClip(state: AvatarBehavior, previous: string | null, random = Math.random, thinkingOverride?: string | null): string | null {
	if (state === 'thinking' && thinkingOverride) return thinkingOverride;
	const urls = BEHAVIOR_CLIPS[state];
	const options = urls.length > 1 ? urls.filter(url => url !== previous) : urls;
	return options[Math.min(options.length - 1, Math.max(0, Math.floor(random() * options.length)))] ?? null;
}
