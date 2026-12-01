<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { getRoom, listRooms } from '$lib/appwrite/rooms';
	import { listObjects } from '$lib/appwrite/objects';
	import { BACKGROUND_PRESETS } from '$lib/theme/backgrounds';
	import { errorMessage } from '$lib/utils';
	import type { Room, RoomObject } from '$lib/types';
	import Button from '$lib/components/Button.svelte';
	import StepIndicator from '$lib/components/StepIndicator.svelte';
	import DetailDrawer from '$lib/components/DetailDrawer.svelte';

	let { params } = $props();
	let roomId = $derived(params.roomId);

	let rooms = $state<Room[]>([]);
	let room = $state<Room | null>(null);
	let objects = $state<RoomObject[]>([]);
	let loading = $state(true);
	let loadError = $state('');

	let currentIndex = $state(0);
	let cooldown = $state(false);
	let drawerOpen = $state(false);
	let switching = $state(false);
	let navError = $state('');

	const objectsCache = new Map<string, RoomObject[]>();
	let cooldownTimer: ReturnType<typeof setTimeout> | undefined;
	let navErrorTimer: ReturnType<typeof setTimeout> | undefined;

	const backgroundCss = $derived.by(() => {
		const backgroundId = room?.background;
		if (!backgroundId) return BACKGROUND_PRESETS[0].css;
		return (
			BACKGROUND_PRESETS.find((preset) => preset.id === backgroundId)?.css ??
			BACKGROUND_PRESETS[0].css
		);
	});

	const roomIndex = $derived(
		room ? rooms.findIndex((candidate) => candidate.$id === room?.$id) : -1
	);
	const prevRoom = $derived(roomIndex > 0 ? rooms[roomIndex - 1] : null);
	const nextRoom = $derived(roomIndex >= 0 ? (rooms[roomIndex + 1] ?? null) : null);
	const currentObject = $derived(objects[currentIndex] ?? null);
	const isLast = $derived(objects.length > 0 && currentIndex === objects.length - 1);

	const hintText = $derived.by(() => {
		if (loading || switching || objects.length === 0) return '';
		if (currentIndex === 0) return 'Scroll to begin';
		if (isLast && nextRoom) return `Scroll to enter ${nextRoom.name}`;
		return '';
	});

	onMount(() => {
		load();
	});

	onDestroy(() => {
		clearTimeout(cooldownTimer);
		clearTimeout(navErrorTimer);
	});

	async function load() {
		loading = true;
		loadError = '';
		try {
			let allRooms: Room[] = [];
			try {
				allRooms = await listRooms();
			} catch {
				allRooms = [];
			}

			if (allRooms.length === 0) {
				allRooms = [await getRoom(roomId)];
			}

			let target = allRooms.find((candidate) => candidate.$id === roomId);
			if (!target) {
				target = await getRoom(roomId);
				allRooms = [...allRooms, target];
			}

			const roomObjects = await listObjects(target.$id);

			rooms = allRooms;
			room = target;
			objects = roomObjects;
			objectsCache.set(target.$id, roomObjects);
			currentIndex = 0;
			drawerOpen = false;
			prefetchNeighbours();
		} catch (error) {
			loadError = errorMessage(
				error,
				'This room could not be opened. Check your connection and try again.'
			);
		} finally {
			loading = false;
		}
	}

	function prefetchNeighbours() {
		const index = roomIndex;
		if (index < 0) return;

		for (const neighbour of [rooms[index - 1], rooms[index + 1]]) {
			if (!neighbour || objectsCache.has(neighbour.$id)) continue;
			listObjects(neighbour.$id)
				.then((neighbourObjects) => objectsCache.set(neighbour.$id, neighbourObjects))
				.catch(() => {
					// Prefetching is an optimisation; navigation can retry it later.
				});
		}
	}

	function triggerCooldown() {
		cooldown = true;
		clearTimeout(cooldownTimer);
		cooldownTimer = setTimeout(() => {
			cooldown = false;
		}, 1000);
	}

	function showNavError(message: string) {
		navError = message;
		clearTimeout(navErrorTimer);
		navErrorTimer = setTimeout(() => {
			navError = '';
		}, 4200);
	}

	function goTo(index: number) {
		if (cooldown || switching || index === currentIndex || index < 0 || index >= objects.length) {
			return;
		}
		triggerCooldown();
		currentIndex = index;
	}

	async function goToRoom(direction: 1 | -1) {
		if (cooldown || switching || !room) return;

		const target = direction > 0 ? nextRoom : prevRoom;
		if (!target) return;

		triggerCooldown();
		switching = true;
		drawerOpen = false;

		const cached = objectsCache.get(target.$id);
		const wait = new Promise<void>((resolve) => setTimeout(resolve, 280));

		try {
			const [targetObjects] = await Promise.all([
				cached ? Promise.resolve(cached) : listObjects(target.$id),
				wait
			]);
			if (!targetObjects) return;

			objectsCache.set(target.$id, targetObjects);
			room = target;
			objects = targetObjects;
			currentIndex = direction > 0 ? 0 : Math.max(targetObjects.length - 1, 0);
			replaceState(`/room/${target.$id}`, {});
			prefetchNeighbours();
		} catch (error) {
			showNavError(
				errorMessage(
					error,
					`The ${direction > 0 ? 'next' : 'previous'} room could not be opened.`
				)
			);
		} finally {
			switching = false;
		}
	}

	function step(direction: 1 | -1) {
		if (cooldown || switching) return;

		const next = currentIndex + direction;
		if (next >= 0 && next < objects.length) {
			goTo(next);
			return;
		}

		goToRoom(direction);
	}

	function handleWheel(event: WheelEvent) {
		if (drawerOpen) return;
		if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;

		event.preventDefault();

		const delta =
			Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
		if (delta === 0) return;
		step(delta > 0 ? 1 : -1);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (drawerOpen) {
			if (event.key === 'Escape') drawerOpen = false;
			return;
		}

		if (event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === 'PageDown') {
			event.preventDefault();
			step(1);
		} else if (
			event.key === 'ArrowUp' ||
			event.key === 'ArrowLeft' ||
			event.key === 'PageUp'
		) {
			event.preventDefault();
			step(-1);
		} else if (event.key === 'Enter' || event.key === ' ') {
			if (currentObject) {
				event.preventDefault();
				drawerOpen = true;
			}
		} else if (event.key === 'Escape') {
			drawerOpen = false;
		}
	}

	let touchStartX = 0;
	let touchStartY = 0;

	function handleTouchStart(event: TouchEvent) {
		if (drawerOpen) return;
		touchStartX = event.touches[0].clientX;
		touchStartY = event.touches[0].clientY;
	}

	function handleTouchEnd(event: TouchEvent) {
		if (drawerOpen) return;

		const deltaX = touchStartX - event.changedTouches[0].clientX;
		const deltaY = touchStartY - event.changedTouches[0].clientY;

		if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < 44) return;

		if (Math.abs(deltaY) >= Math.abs(deltaX)) {
			step(deltaY > 0 ? 1 : -1);
		} else {
			step(deltaX > 0 ? 1 : -1);
		}
	}

	function objectStyle(obj: RoomObject, index: number): string {
		const active = index === currentIndex;
		const depthScale = obj.depth === 'background' ? 0.86 : obj.depth === 'midground' ? 1 : 1.08;
		const activeScale = active ? 1.06 : 1;
		const opacity = obj.depth === 'background' ? 0.72 : obj.depth === 'midground' ? 0.92 : 1;
		const blur = obj.depth === 'background' ? 1.4 : 0;
		const zIndex = obj.depth === 'background' ? 1 : obj.depth === 'midground' ? 2 : 3;

		const parallax =
			obj.depth === 'background' ? 0.1 : obj.depth === 'midground' ? 0.16 : 0.22;
		const focalX = currentObject?.positionX ?? 50;
		const focalY = currentObject?.positionY ?? 50;
		const cameraX = (50 - focalX) * parallax;
		const cameraY = (50 - focalY) * parallax;

		return [
			`left: ${obj.positionX}%`,
			`top: ${obj.positionY}%`,
			`z-index: ${zIndex}`,
			`opacity: ${opacity}`,
			`filter: blur(${blur}px)`,
			`transform: translate(calc(-50% + ${cameraX.toFixed(2)}vw), calc(-50% + ${cameraY.toFixed(
				2
			)}vh)) scale(${(depthScale * activeScale).toFixed(3)})`,
			'transition: transform 1s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.8s ease, filter 0.8s ease',
			'will-change: transform, opacity'
		].join('; ');
	}
</script>

<svelte:head>
	<title>{room?.name ?? 'Room'} — The Impossible Room</title>
</svelte:head>

<svelte:window onkeydown={handleKeydown} />

{#if loading}
	<div class="grain vignette-viewer state-screen">
		<p class="state-copy">Opening the room…</p>
	</div>
{:else if loadError || !room}
	<div class="grain vignette-viewer state-screen">
		<div class="state-panel" role="alert">
			<p class="state-eyebrow">Room unavailable</p>
			<h1 class="state-title">This room is out of reach.</h1>
			<p class="state-copy">{loadError || 'The room could not be found.'}</p>
			<div class="state-actions">
				<Button variant="primary" onclick={load}>Try again</Button>
				<Button variant="secondary" href="/">Back to rooms</Button>
			</div>
		</div>
	</div>
{:else}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="grain vignette-viewer viewer"
		style="background: {backgroundCss}"
		role="main"
		aria-label="{room.name} room viewer"
		onwheel={handleWheel}
		ontouchstart={handleTouchStart}
		ontouchend={handleTouchEnd}
	>
		<div class="floor" aria-hidden="true"></div>

		<header class="viewer-header">
			<a href="/" class="back-link">Rooms</a>
			<h1 class="room-name">{room.name}</h1>
			<a href="/builder/{room.$id}" class="edit-link">
				<span class="edit-text">Edit room</span>
				<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
					<path
						d="M11.5 1.5L14.5 4.5M2 14L4.5 5.5L10.5 11.5L2 14Z"
						stroke="currentColor"
						stroke-width="1.3"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
			</a>
		</header>

		<main class="stage" class:switching aria-label="Room objects">
			{#each objects as obj, index (obj.$id)}
				<div
					class="object"
					class:active={index === currentIndex}
					style={objectStyle(obj, index)}
				>
					{#if obj.imageUrl}
						<img class="object-img" src={obj.imageUrl} alt={obj.label} draggable="false" />
					{:else}
						<div class="placeholder-img" aria-hidden="true">
							<span>{obj.label[0] ?? '?'}</span>
						</div>
					{/if}
					<div class="floor-shadow" aria-hidden="true"></div>
					{#if index === currentIndex}
						<button
							type="button"
							class="object-hit"
							aria-label="Reveal the story of {obj.label}"
							onclick={() => (drawerOpen = true)}
						></button>
					{/if}
				</div>
			{/each}

			{#if objects.length === 0}
				<div class="empty-state">
					<p class="empty-eyebrow">Nothing here yet</p>
					<h2 class="empty-title">This room is waiting.</h2>
					<p class="empty-copy">
						Place the first object and its story in the builder. The room will remember it.
					</p>
					<Button variant="amber-outline" href="/builder/{room.$id}">Open the builder</Button>
				</div>
			{/if}
		</main>

		{#if currentObject && !switching}
			<div class="active-info">
				<p
					class="active-type"
					class:poem={currentObject.contentType === 'poem'}
				>
					{currentObject.contentType}
				</p>
				<p class="active-label">{currentObject.label}</p>
				<button type="button" class="reveal-btn" onclick={() => (drawerOpen = true)}>
					Reveal its story
					<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M2 8h11M9 4l4 4-4 4"
							stroke="currentColor"
							stroke-width="1.3"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</button>
			</div>
		{/if}

		{#if objects.length > 0 && !switching}
			<StepIndicator {objects} {currentIndex} onclick={goTo} />
		{/if}

		{#if hintText && !switching}
			<div class="scroll-hint" aria-hidden="true">
				<svg width="15" height="22" viewBox="0 0 16 24" fill="none">
					<path
						d="M8 2V16M8 16L12 12M8 16L4 12"
						stroke="currentColor"
						stroke-width="1.3"
						stroke-linecap="round"
						stroke-linejoin="round"
					/>
				</svg>
				<span>{hintText}</span>
			</div>
		{/if}

		{#if rooms.length > 1 && !switching}
			<nav class="room-nav" aria-label="Room navigation">
				<button
					type="button"
					class="room-nav-btn"
					disabled={!prevRoom}
					aria-label={prevRoom ? `Previous room: ${prevRoom.name}` : 'No previous room'}
					onclick={() => goToRoom(-1)}
				>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M10 3L5 8l5 5"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
					<span class="room-nav-name">{prevRoom?.name ?? 'Previous'}</span>
				</button>

				<span class="room-nav-rule" aria-hidden="true"></span>

				<button
					type="button"
					class="room-nav-btn"
					disabled={!nextRoom}
					aria-label={nextRoom ? `Next room: ${nextRoom.name}` : 'No next room'}
					onclick={() => goToRoom(1)}
				>
					<span class="room-nav-name">{nextRoom?.name ?? 'Next'}</span>
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path
							d="M6 3l5 5-5 5"
							stroke="currentColor"
							stroke-width="1.4"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</button>
			</nav>
		{/if}

		{#if navError}
			<p class="nav-error" role="alert">{navError}</p>
		{/if}

		<p class="sr-only" aria-live="polite">
			{currentObject ? `Now viewing ${currentObject.label}.` : 'This room is empty.'}
		</p>

		<DetailDrawer object={currentObject} open={drawerOpen} onclose={() => (drawerOpen = false)} />
	</div>
{/if}

<style>
	.viewer {
		position: fixed;
		inset: 0;
		overflow: hidden;
		isolation: isolate;
		outline: none;
		touch-action: none;
	}

	.floor {
		position: absolute;
		inset: auto 0 0;
		height: 42%;
		z-index: 0;
		background: linear-gradient(to top, rgba(0, 0, 0, 0.38), transparent 100%);
		pointer-events: none;
	}

	.viewer-header {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 1.25rem 1.5rem 2.5rem;
		background: linear-gradient(to bottom, rgba(14, 13, 22, 0.6), transparent);
		pointer-events: none;
	}

	.viewer-header > * {
		pointer-events: auto;
	}

	.back-link {
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: rgba(243, 237, 227, 0.5);
		text-decoration: none;
		transition: color 0.2s ease;
	}

	.back-link:hover {
		color: var(--color-cream);
	}

	.room-name {
		flex: 1;
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 1.125rem;
		font-weight: 300;
		color: var(--color-cream);
		line-height: 1.2;
	}

	.edit-link {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: var(--color-amber);
		text-decoration: none;
		transition: color 0.2s ease;
	}

	.edit-link:hover {
		color: var(--color-amber-hover);
	}

	.back-link:focus-visible,
	.edit-link:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 3px;
		border-radius: 0.25rem;
	}

	.stage {
		position: absolute;
		inset: 0;
		overflow: hidden;
		transition:
			opacity 0.32s ease,
			filter 0.32s ease;
	}

	.stage.switching {
		opacity: 0.1;
		filter: blur(7px);
	}

	.object {
		position: absolute;
		width: 220px;
		height: auto;
		pointer-events: none;
	}

	.object.active {
		pointer-events: auto;
	}

	.object.active::before {
		content: '';
		position: absolute;
		inset: -18%;
		border-radius: 50%;
		background: radial-gradient(closest-side, rgba(217, 163, 91, 0.14), transparent 72%);
		pointer-events: none;
		z-index: -1;
	}

	.object-img {
		display: block;
		width: 100%;
		height: auto;
		-webkit-mask-image: radial-gradient(ellipse at center, black 65%, transparent 85%);
		mask-image: radial-gradient(ellipse at center, black 65%, transparent 85%);
		filter: drop-shadow(0 14px 26px rgba(0, 0, 0, 0.45));
		user-select: none;
		-webkit-user-drag: none;
		transition: filter 0.4s ease;
	}

	.object.active .object-img {
		filter:
			drop-shadow(0 0 1px rgba(217, 163, 91, 0.8))
			drop-shadow(0 0 22px rgba(217, 163, 91, 0.18))
			drop-shadow(0 16px 30px rgba(0, 0, 0, 0.42));
	}

	.object-hit {
		position: absolute;
		inset: 0;
		border: none;
		background: transparent;
		cursor: pointer;
		border-radius: 0.75rem;
	}

	.object-hit:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 6px;
	}

	.placeholder-img {
		width: 120px;
		height: 120px;
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 50%;
		border: 1px solid rgba(243, 237, 227, 0.1);
		background: rgba(243, 237, 227, 0.05);
		font-family: var(--font-family-display);
		font-size: 2rem;
		color: rgba(243, 237, 227, 0.2);
	}

	.floor-shadow {
		position: absolute;
		bottom: -10%;
		left: 50%;
		width: 80%;
		height: 20px;
		transform: translateX(-50%);
		background: radial-gradient(ellipse, rgba(0, 0, 0, 0.3) 0%, transparent 70%);
		pointer-events: none;
	}

	/* Active object information */
	.active-info {
		position: fixed;
		bottom: 2.5rem;
		left: 1.5rem;
		z-index: 30;
		max-width: min(28rem, 55vw);
	}

	.active-type {
		margin: 0 0 0.5rem;
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		font-weight: 500;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: var(--color-amber);
	}

	.active-type.poem {
		color: var(--color-rose);
	}

	.active-label {
		margin: 0 0 0.75rem;
		font-family: var(--font-family-display);
		font-size: 2.25rem;
		font-weight: 300;
		line-height: 1.08;
		color: var(--color-cream);
		text-wrap: balance;
	}

	.reveal-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0;
		border: none;
		background: none;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--color-amber);
		cursor: pointer;
		transition: color 0.2s ease;
	}

	.reveal-btn svg {
		transition: transform 0.25s ease;
	}

	.reveal-btn:hover {
		color: var(--color-amber-hover);
	}

	.reveal-btn:hover svg {
		transform: translateX(3px);
	}

	.reveal-btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 4px;
		border-radius: 0.25rem;
	}

	/* Scroll hint */
	.scroll-hint {
		position: fixed;
		bottom: 2.5rem;
		left: 50%;
		transform: translateX(-50%);
		z-index: 30;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		color: rgba(243, 237, 227, 0.28);
		animation: drift 2.4s ease-in-out infinite;
		pointer-events: none;
	}

	.scroll-hint span {
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		white-space: nowrap;
	}

	@keyframes drift {
		0%,
		100% {
			transform: translateX(-50%) translateY(0);
		}
		50% {
			transform: translateX(-50%) translateY(6px);
		}
	}

	/* Room navigation */
	.room-nav {
		position: fixed;
		right: 1.5rem;
		bottom: 2.5rem;
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem;
		border-radius: 9999px;
		border: 1px solid rgba(243, 237, 227, 0.08);
		background: rgba(14, 13, 22, 0.35);
		backdrop-filter: blur(8px);
		max-width: min(30rem, 42vw);
	}

	.room-nav-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		min-width: 0;
		padding: 0.5rem 0.75rem;
		border: none;
		border-radius: 9999px;
		background: transparent;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		color: rgba(243, 237, 227, 0.55);
		cursor: pointer;
		transition:
			color 0.2s ease,
			background 0.2s ease;
	}

	.room-nav-btn:hover:not(:disabled) {
		background: rgba(243, 237, 227, 0.05);
		color: var(--color-cream);
	}

	.room-nav-btn:disabled {
		opacity: 0.25;
		cursor: default;
	}

	.room-nav-btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 1px;
	}

	.room-nav-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.room-nav-rule {
		width: 1px;
		height: 1rem;
		background: rgba(243, 237, 227, 0.1);
		flex-shrink: 0;
	}

	.nav-error {
		position: fixed;
		top: 4.75rem;
		left: 50%;
		transform: translateX(-50%);
		z-index: 35;
		margin: 0;
		padding: 0.5rem 0.875rem;
		border-radius: 9999px;
		border: 1px solid color-mix(in srgb, var(--color-rose) 25%, transparent);
		background: rgba(14, 13, 22, 0.72);
		backdrop-filter: blur(8px);
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		color: var(--color-rose);
		white-space: nowrap;
	}

	/* Empty room */
	.empty-state {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: min(28rem, calc(100vw - 3rem));
		text-align: center;
		padding: 2.5rem;
		border-radius: 1rem;
		border: 1px solid rgba(243, 237, 227, 0.08);
		background: rgba(14, 13, 22, 0.28);
		backdrop-filter: blur(6px);
		z-index: 5;
	}

	.empty-eyebrow {
		margin: 0 0 0.75rem;
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		font-weight: 500;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.3);
	}

	.empty-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 2rem;
		font-weight: 300;
		color: var(--color-cream);
	}

	.empty-copy {
		margin: 0.75rem auto 1.5rem;
		max-width: 22rem;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		line-height: 1.65;
		color: rgba(243, 237, 227, 0.5);
	}

	/* Loading / error screens */
	.state-screen {
		position: fixed;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-ink);
		padding: 1.5rem;
	}

	.state-panel {
		max-width: 30rem;
		text-align: center;
	}

	.state-eyebrow {
		margin: 0 0 0.75rem;
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		font-weight: 500;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: var(--color-rose);
	}

	.state-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 2.25rem;
		font-weight: 300;
		color: var(--color-cream);
	}

	.state-copy {
		margin: 0.875rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.875rem;
		line-height: 1.65;
		color: rgba(243, 237, 227, 0.45);
	}

	.state-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.75rem;
		margin-top: 1.75rem;
	}

	@media (max-width: 760px) {
		.viewer-header {
			padding: 1rem 1rem 2rem;
		}

		.edit-text {
			display: none;
		}

		.object {
			width: 160px;
		}

		.active-info {
			bottom: 1.5rem;
			left: 1rem;
			max-width: 60vw;
		}

		.active-label {
			font-size: 1.5rem;
		}

		.room-nav {
			right: 1rem;
			bottom: 1.5rem;
			padding: 0.1875rem;
		}

		.room-nav-btn {
			padding: 0.5rem;
		}

		.room-nav-name {
			display: none;
		}

		.scroll-hint {
			bottom: 5.75rem;
		}

		.nav-error {
			top: 4rem;
			max-width: calc(100vw - 2rem);
			text-align: center;
			white-space: normal;
		}
	}

	@media (max-width: 420px) {
		.empty-state {
			padding: 1.75rem;
		}

		.state-title {
			font-size: 1.875rem;
		}
	}
</style>
