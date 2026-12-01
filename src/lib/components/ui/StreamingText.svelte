<script lang="ts">
	import { browser } from '$app/environment';
	import { untrack } from 'svelte';

	interface Props {
		text: string;
		/** Per-word cadence; <= 0 renders instantly. */
		speedMs?: number;
		onComplete?: () => void;
	}

	let { text, speedMs = 60, onComplete }: Props = $props();

	const reducedMotion = browser
		? window.matchMedia('(prefers-reduced-motion: reduce)').matches
		: false;

	// Whitespace kept as segments so spacing renders exactly as written;
	// words carry their index, whitespace carries -1
	const segments = $derived.by(() => {
		let wordIndex = 0;
		return text
			.split(/(\s+)/)
			.filter((s) => s !== '')
			.map((s) => ({ text: s, index: /^\s+$/.test(s) ? -1 : wordIndex++ }));
	});
	const wordCount = $derived(segments.filter((s) => s.index >= 0).length);

	let shown = $state(0);

	const instant = $derived(speedMs <= 0 || reducedMotion);
	const revealing = $derived(!instant && shown < wordCount);

	// Kept across text updates (not reactive): the words of the last text, how
	// many there are, and the one reveal timer.
	let previousWords: string[] = [];
	let total = 0;
	let timer: ReturnType<typeof setInterval> | null = null;
	let lastTick = 0;

	function stop() {
		if (timer) clearInterval(timer);
		timer = null;
	}

	function tick() {
		// Time-based: a busy main thread that delays the timer still reveals the
		// words that were due, and a long backlog catches up instead of trailing.
		const now = performance.now();
		const due = Math.max(1, Math.round((now - lastTick) / speedMs));
		lastTick = now;
		const backlog = total - shown;
		shown = Math.min(total, shown + due + Math.floor(backlog / 12));
		if (shown >= total) {
			stop();
			onComplete?.();
		}
	}

	$effect(() => {
		const words = segments.filter((s) => s.index >= 0).map((s) => s.text);
		total = words.length;
		if (instant) {
			stop();
			shown = words.length;
			previousWords = words;
			onComplete?.();
			return;
		}
		// While a reply streams in, the text only grows: keep the words already
		// on screen and continue from there instead of starting over. A word
		// still being streamed ("Og" -> "Oggi") stays shown; a different text
		// starts from its first changed word. The timer is not restarted on
		// each update, or a stream faster than the cadence would never reveal.
		let common = 0;
		while (common < previousWords.length && common < words.length && previousWords[common] === words[common]) common++;
		if (common === previousWords.length - 1 && words[common]?.startsWith(previousWords[common])) common++;
		previousWords = words;
		shown = Math.min(untrack(() => shown), common);
		if (shown < total && !timer) {
			lastTick = performance.now();
			timer = setInterval(tick, speedMs);
		}
	});

	$effect(() => stop);
</script>

<span class="streaming-text">
	{#each segments as segment, i (i)}
		{#if segment.index < 0}{segment.text}{:else}
			<span class="word" class:shown={instant || segment.index < shown}>{segment.text}</span>
		{/if}
	{/each}
	{#if revealing}<span class="caret" aria-hidden="true"></span>{/if}
</span>

<style>
	.streaming-text {
		white-space: pre-wrap;
	}

	.word {
		opacity: 0;
	}

	.word.shown {
		opacity: 1;
		transition: opacity 0.24s ease-out;
	}

	.caret {
		display: inline-block;
		width: 2px;
		height: 1em;
		margin-left: 2px;
		vertical-align: text-bottom;
		background: var(--text-secondary);
		animation: caret-blink 1s steps(2, start) infinite;
	}

	@keyframes caret-blink {
		to {
			visibility: hidden;
		}
	}
</style>
