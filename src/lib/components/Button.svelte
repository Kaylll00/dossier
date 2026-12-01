<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		variant?: 'primary' | 'secondary' | 'amber-outline' | 'add' | 'destructive' | 'icon';
		href?: string;
		type?: 'button' | 'submit';
		disabled?: boolean;
		onclick?: (event: MouseEvent) => void;
		ariaLabel?: string;
		children: Snippet;
	}

	let {
		variant = 'primary',
		href,
		type = 'button',
		disabled,
		onclick,
		ariaLabel,
		children
	}: Props = $props();
</script>

{#if href}
	<a {href} class="btn btn-{variant}" aria-label={ariaLabel} data-sveltekit-preload-data="hover">
		{@render children()}
	</a>
{:else}
	<button {type} class="btn btn-{variant}" {disabled} {onclick} aria-label={ariaLabel}>
		{@render children()}
	</button>
{/if}

<style>
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		font-family: var(--font-family-sans);
		font-size: 0.875rem;
		font-weight: 500;
		border-radius: 9999px;
		padding: 0.625rem 1.25rem;
		text-decoration: none;
		cursor: pointer;
		transition:
			background 0.2s,
			border-color 0.2s,
			color 0.2s;
		border: none;
		line-height: 1;
		white-space: nowrap;
	}
	.btn:disabled {
		opacity: 0.4;
		pointer-events: none;
	}

	.btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 70%, transparent);
		outline-offset: 2px;
	}

	.btn-primary {
		background: var(--color-amber);
		color: var(--color-ink);
	}
	.btn-primary:hover {
		background: var(--color-amber-hover);
	}

	.btn-secondary {
		background: transparent;
		border: 1px solid rgba(243, 237, 227, 0.15);
		color: rgba(243, 237, 227, 0.8);
	}
	.btn-secondary:hover {
		background: rgba(243, 237, 227, 0.05);
		border-color: rgba(243, 237, 227, 0.25);
	}

	.btn-amber-outline {
		background: transparent;
		border: 1px solid color-mix(in srgb, var(--color-amber) 30%, transparent);
		color: var(--color-amber);
	}
	.btn-amber-outline:hover {
		background: color-mix(in srgb, var(--color-amber) 10%, transparent);
		border-color: color-mix(in srgb, var(--color-amber) 50%, transparent);
	}

	.btn-add {
		background: transparent;
		border: 1px dashed color-mix(in srgb, var(--color-amber) 40%, transparent);
		color: var(--color-amber);
	}
	.btn-add:hover {
		background: color-mix(in srgb, var(--color-amber) 10%, transparent);
	}

	.btn-destructive {
		background: transparent;
		color: var(--color-rose);
	}
	.btn-destructive:hover {
		background: color-mix(in srgb, var(--color-rose) 10%, transparent);
	}

	.btn-icon {
		padding: 0.5rem;
		background: transparent;
		color: rgba(243, 237, 227, 0.8);
	}
	.btn-icon:hover {
		background: rgba(243, 237, 227, 0.05);
	}
</style>
