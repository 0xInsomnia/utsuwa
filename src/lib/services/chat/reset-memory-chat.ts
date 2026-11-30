import { db } from '$lib/db';
import { resetWorkingMemory } from '$lib/engine/memory-session';
import { chatStore } from '$lib/stores/chat.svelte';
import { chatDraftStore } from '$lib/stores/chat-draft.svelte';
import { vrmStore } from '$lib/stores/vrm.svelte';
import { ttsStore } from '$lib/stores/tts.svelte';
import { beginConversationReset, endConversationReset, drainWardrobeMemory } from '$lib/services/chat/companion-chat';

// Deliberately narrower than clearAllData: never clear avatar, provider, persona,
// reminder, animation, relationship, or general app configuration storage.
export async function resetMemoryAndChat(): Promise<void> {
	if (!beginConversationReset()) throw new Error('Attendi la fine della risposta in corso.');
	try {
		await drainWardrobeMemory();
		await db.transaction('rw', [db.facts, db.sessions, db.conversationTurns], async () => {
			await db.facts.clear();
			await db.sessions.clear();
			await db.conversationTurns.clear();
		});
		resetWorkingMemory();
		chatStore.clearMessages();
		chatDraftStore.takeAll();
		ttsStore.stop();
		vrmStore.stopTalking();
		vrmStore.setThinking(false);
	} finally { endConversationReset(); }
}
