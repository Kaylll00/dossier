<script lang="ts">
	import type { Room, RoomObject } from '$lib/types';
	import { BACKGROUND_PRESETS } from '$lib/theme/backgrounds';

	let { room, objects = [] }: { room: Room; objects?: RoomObject[] } = $props();

	const preset = $derived(BACKGROUND_PRESETS.find((p) => p.id === room.background));
	const previewObjects = $derived(objects.slice(0, 7));
	const objectLabel = $derived(
		objects.length === 0
			? 'Empty room'
			: `${objects.length} object${objects.length === 1 ? '' : 's'}`
	);

	function previewStyle(obj: RoomObject): string {
		const base = obj.depth === 'background' ? 0.72 : obj.depth === 'midground' ? 0.92 : 1;
		const width = Math.min(48, 32 * (obj.scale ?? 1) + 8);
		return [
			`left: ${obj.positionX}%`,
			`top: ${obj.positionY}%`,
			`width: ${width}px`,
			`opacity: ${base}`,
			`z-index: ${obj.depth === 'background' ? 1 : obj.depth === 'midground' ? 2 : 3}`,
			`filter: blur(${obj.depth === 'background' ? 1 : 0}px) drop-shadow(0 5px 10px rgba(0, 0, 0, 0.35))`
		].join('; ');
	}
</script>

<article class="room-card">
	<a
		class="preview grain"
		href="/room/{room.$id}"
		aria-label="Enter {room.name}"
		style="background: {preset?.css ?? BACKGROUND_PRESETS[0].css}"
	>
		<span class="preview-scene" aria-hidden="true">
			{#each previewObjects as obj (obj.$id)}
				{#if obj.imageUrl}
					<img
						class="preview-object"
						src={obj.imageUrl}
						alt=""
						style={previewStyle(obj)}
						draggable="false"
						loading="lazy"
					/>
				{/if}
			{/each}
		</span>

		{#if previewObjects.length === 0}
			<span class="empty-preview">Waiting for objects</span>
		{/if}

		<span class="preset-label">{preset?.label ?? 'Dusk'}</span>
		<span class="preview-vignette"></span>
	</a>

	<div class="info">
		<div class="titles">
			<h3 class="name">{room.name}</h3>
			<p class="meta">{objectLabel}</p>
		</div>
		<div class="actions">
			<a class="enter-link" href="/room/{room.$id}" aria-label="Enter {room.name}">Enter</a>
			<a class="edit-link" href="/builder/{room.$id}" aria-label="Edit {room.name}">Edit</a>
		</div>
	</div>
</article>

<style>
	.room-card {
		display: flex;
		flex-direction: column;
		border-radius: 1rem;
		overflow: hidden;
		background: var(--color-ink-soft);
		border: 1px solid rgba(243, 237, 227, 0.1);
		transition: border-color 0.25s ease;
	}
	.room-card:hover {
		border-color: rgba(243, 237, 227, 0.2);
	}

	.preview {
		position: relative;
		display: block;
		height: 190px;
		overflow: hidden;
		isolation: isolate;
	}

	.preview::before {
		content: '';
		position: absolute;
		inset: 0;
		background: radial-gradient(circle at 50% 35%, transparent 30%, rgba(0, 0, 0, 0.4) 100%);
		pointer-events: none;
		z-index: 4;
	}

	.preview-scene {
		position: absolute;
		inset: 0;
		z-index: 1;
	}

	.preview-object {
		position: absolute;
		transform: translate(-50%, -50%);
		object-fit: contain;
		max-height: 72px;
		user-select: none;
		-webkit-user-drag: none;
		-mask-image: radial-gradient(ellipse at center, black 62%, transparent 88%);
		mask-image: radial-gradient(ellipse at center, black 62%, transparent 88%);
	}

	.empty-preview {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		font-family: var(--font-family-display);
		font-size: 0.9375rem;
		font-style: italic;
		font-weight: 300;
		color: rgba(243, 237, 227, 0.28);
		z-index: 2;
	}

	.preset-label {
		position: absolute;
		top: 0.75rem;
		right: 0.75rem;
		z-index: 5;
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		font-weight: 500;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.45);
	}

	.preview-vignette {
		position: absolute;
		inset: 0;
		z-index: 3;
		pointer-events: none;
		box-shadow: inset 0 -40px 60px rgba(14, 13, 22, 0.35);
	}

	.info {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem;
		padding: 1rem 1.125rem 1.125rem;
	}

	.titles {
		min-width: 0;
	}

	.name {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 1.125rem;
		font-weight: 300;
		line-height: 1.2;
		color: var(--color-cream);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.meta {
		margin: 0.3125rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.3);
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 0.875rem;
		flex-shrink: 0;
	}

	.enter-link,
	.edit-link {
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		font-weight: 500;
		text-decoration: none;
		transition: color 0.2s ease;
	}

	.enter-link {
		color: var(--color-amber);
	}
	.enter-link:hover {
		color: var(--color-amber-hover);
	}

	.edit-link {
		color: rgba(243, 237, 227, 0.45);
	}
	.edit-link:hover {
		color: rgba(243, 237, 227, 0.8);
	}

	.enter-link:focus-visible,
	.edit-link:focus-visible,
	.preview:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 3px;
		border-radius: 0.5rem;
	}

	@media (max-width: 480px) {
		.preview {
			height: 160px;
		}
	}
</style>
