<script lang="ts">
	import { tick } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { RoomObject } from '$lib/types';

	let {
		object,
		open,
		onclose
	}: {
		object: RoomObject | null;
		open: boolean;
		onclose: () => void;
	} = $props();

	let drawerEl = $state<HTMLDivElement>();
	let closeButton = $state<HTMLButtonElement>();
	let previouslyFocused: HTMLElement | null = null;

	$effect(() => {
		if (!open) return;

		previouslyFocused = document.activeElement as HTMLElement | null;
		let cancelled = false;

		tick().then(() => {
			if (!cancelled) closeButton?.focus();
		});

		return () => {
			cancelled = true;
			previouslyFocused?.focus?.();
		};
	});

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			onclose();
			return;
		}

		if (event.key !== 'Tab' || !drawerEl) return;

		const focusable = Array.from(
			drawerEl.querySelectorAll<HTMLElement>(
				'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
			)
		);
		if (focusable.length === 0) return;

		const first = focusable[0];
		const last = focusable[focusable.length - 1];

		if (event.shiftKey && document.activeElement === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && document.activeElement === last) {
			event.preventDefault();
			first.focus();
		}
	}
</script>

{#if open && object}
	<div
		class="scrim"
		role="presentation"
		onclick={onclose}
		onkeydown={handleKeydown}
		transition:fade={{ duration: 180 }}
	>
		<div
			bind:this={drawerEl}
			class="drawer"
			role="dialog"
			aria-modal="true"
			aria-labelledby="story-title"
			tabindex="-1"
			onclick={(event) => event.stopPropagation()}
			onkeydown={handleKeydown}
			transition:fly={{ x: 96, duration: 420, easing: cubicOut }}
		>
			<div class="drawer-top">
				<span class="content-type" class:poem={object.contentType === 'poem'}>
					<span class="type-dot" aria-hidden="true"></span>
					{object.contentType}
				</span>
				<button
					bind:this={closeButton}
					type="button"
					class="close-btn"
					aria-label="Close story"
					onclick={onclose}
				>
					<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M3 3l10 10M13 3L3 13"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
						/>
					</svg>
				</button>
			</div>

			{#if object.imageUrl}
				<div class="image-frame">
					<img src={object.imageUrl} alt={object.label} class="object-image" />
				</div>
			{/if}

			<h2 id="story-title" class="object-title">{object.label}</h2>

			{#if object.content}
				<div class="story-body" class:poem={object.contentType === 'poem'}>
					{object.content}
				</div>
			{:else}
				<p class="empty-hint">No content added yet.</p>
			{/if}

			<p class="keyboard-hint">Press <kbd>Esc</kbd> to close</p>
		</div>
	</div>
{/if}

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 40;
		background: rgba(14, 13, 22, 0.58);
		backdrop-filter: blur(3px);
		display: flex;
		justify-content: flex-end;
	}

	.drawer {
		width: 100%;
		max-width: 28rem;
		height: 100%;
		background: rgba(23, 21, 31, 0.96);
		backdrop-filter: blur(24px);
		border-left: 1px solid rgba(243, 237, 227, 0.1);
		padding: 1.75rem 2rem 2.5rem;
		overflow-y: auto;
		outline: none;
		box-shadow: -30px 0 80px rgba(0, 0, 0, 0.35);
	}

	.drawer-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1.5rem;
	}

	.content-type {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--color-amber);
	}

	.content-type.poem {
		color: var(--color-rose);
	}

	.type-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: currentColor;
	}

	.close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2.25rem;
		height: 2.25rem;
		border: 1px solid transparent;
		border-radius: 9999px;
		background: transparent;
		color: rgba(243, 237, 227, 0.5);
		cursor: pointer;
		transition:
			color 0.2s ease,
			background 0.2s ease,
			border-color 0.2s ease;
	}

	.close-btn:hover {
		color: var(--color-cream);
		background: rgba(243, 237, 227, 0.06);
		border-color: rgba(243, 237, 227, 0.1);
	}

	.close-btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 2px;
	}

	.image-frame {
		margin-bottom: 1.5rem;
		padding: 0.875rem;
		border-radius: 0.75rem;
		border: 1px solid rgba(243, 237, 227, 0.08);
		background: rgba(14, 13, 22, 0.42);
	}

	.object-image {
		display: block;
		width: 100%;
		max-height: 38vh;
		margin: 0 auto;
		object-fit: contain;
	}

	.object-title {
		margin: 0 0 1rem;
		font-family: var(--font-family-display);
		font-size: 2rem;
		font-weight: 300;
		line-height: 1.1;
		color: var(--color-cream);
	}

	.story-body {
		font-family: var(--font-family-sans);
		font-size: 0.9375rem;
		line-height: 1.75;
		color: rgba(243, 237, 227, 0.78);
		white-space: pre-wrap;
	}

	.story-body.poem {
		font-family: var(--font-family-display);
		font-size: 1.125rem;
		font-style: italic;
		font-weight: 300;
		line-height: 1.85;
		color: rgba(243, 237, 227, 0.8);
	}

	.empty-hint {
		margin: 0;
		font-family: var(--font-family-sans);
		font-size: 0.875rem;
		font-style: italic;
		color: rgba(243, 237, 227, 0.35);
	}

	.keyboard-hint {
		margin-top: 2.5rem;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		letter-spacing: 0.06em;
		color: rgba(243, 237, 227, 0.25);
	}

	kbd {
		font-family: var(--font-family-sans);
		padding: 0.125rem 0.375rem;
		border: 1px solid rgba(243, 237, 227, 0.15);
		border-radius: 0.25rem;
		font-size: 0.625rem;
	}

	@media (max-width: 480px) {
		.drawer {
			padding: 1.25rem 1.25rem 2rem;
		}

		.object-title {
			font-size: 1.75rem;
		}

		.keyboard-hint {
			display: none;
		}
	}
</style>
