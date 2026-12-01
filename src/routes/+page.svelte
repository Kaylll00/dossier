<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { listRooms, createRoom } from '$lib/appwrite/rooms';
	import { listObjects } from '$lib/appwrite/objects';
	import { errorMessage } from '$lib/utils';
	import type { Room, RoomObject } from '$lib/types';
	import Button from '$lib/components/Button.svelte';
	import RoomCard from '$lib/components/RoomCard.svelte';

	let rooms = $state<Room[]>([]);
	let roomObjects = $state<Record<string, RoomObject[]>>({});
	let loading = $state(true);
	let loadError = $state('');

	let showCreateModal = $state(false);
	let newRoomName = $state('');
	let creating = $state(false);
	let createError = $state('');
	let nameInput = $state<HTMLInputElement>();

	const paused = $derived(/paused/i.test(loadError));

	onMount(() => {
		loadRooms();
	});

	$effect(() => {
		if (!showCreateModal) return;
		const timer = setTimeout(() => {
			nameInput?.focus();
			nameInput?.select();
		}, 40);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		if (!showCreateModal) return;
		const previous = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = previous;
		};
	});

	async function loadRooms() {
		loading = true;
		loadError = '';
		try {
			const allRooms = await listRooms();
			rooms = allRooms;

			const entries = await Promise.all(
				allRooms.map(async (room) => {
					try {
						return [room.$id, await listObjects(room.$id)] as const;
					} catch {
						return [room.$id, [] as RoomObject[]] as const;
					}
				})
			);

			const map: Record<string, RoomObject[]> = {};
			for (const [id, objects] of entries) map[id] = objects;
			roomObjects = map;
		} catch (error) {
			loadError = errorMessage(
				error,
				'The archive did not respond. Check your connection and try again.'
			);
		} finally {
			loading = false;
		}
	}

	function openCreateModal() {
		showCreateModal = true;
		newRoomName = '';
		createError = '';
	}

	async function closeCreateModal() {
		if (creating) return;
		showCreateModal = false;
		newRoomName = '';
		createError = '';
		await tick();
	}

	async function handleCreate() {
		const name = newRoomName.trim();
		if (!name || creating) return;

		creating = true;
		createError = '';
		try {
			const room = await createRoom(name, 'dusk');
			await goto(`/builder/${room.$id}`);
		} catch (error) {
			createError = errorMessage(error, 'The room could not be created. Please try again.');
			creating = false;
		}
	}

	function handleGlobalKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && showCreateModal) {
			closeCreateModal();
		}
	}
</script>

<svelte:head>
	<title>The Impossible Room</title>
	<meta
		name="description"
		content="A growing, dreamlike archive of rooms, objects and the stories they carry."
	/>
</svelte:head>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="grain vignette-landing min-h-screen">
	<header class="page-header">
		<a class="wordmark" href="/">The Impossible Room</a>
		<Button variant="primary" onclick={openCreateModal}>Create a room</Button>
	</header>

	<main class="page-main">
		<section class="hero">
			<p class="eyebrow">A room that keeps growing.</p>
			<h1 class="hero-title">
				A place for things<br />that don't fit<br />anywhere else.
			</h1>
			<p class="hero-copy">
				Build a room. Fill it with objects and the stories they carry. Add more whenever you
				want. It's your impossible room.
			</p>
			<div class="hero-actions">
				<Button variant="primary" onclick={openCreateModal}>Create a room</Button>
				{#if rooms.length > 0}
					<Button variant="secondary" href="/room/{rooms[0].$id}">Enter the first room</Button>
				{/if}
			</div>
		</section>

		<section class="gallery" aria-labelledby="gallery-heading">
			<div class="gallery-heading-row">
				<div>
					<p class="eyebrow">The archive</p>
					<h2 id="gallery-heading" class="gallery-title">Your rooms</h2>
				</div>
				{#if !loading && rooms.length > 0}
					<p class="gallery-count">
						{String(rooms.length).padStart(2, '0')} room{rooms.length === 1 ? '' : 's'}
					</p>
				{/if}
			</div>

			{#if loading}
				<div class="grid" aria-busy="true" aria-label="Loading rooms">
					{#each [0, 1, 2] as index (index)}
						<div class="skeleton-card" aria-hidden="true">
							<div class="skeleton-preview"></div>
							<div class="skeleton-info">
								<div class="skeleton-line skeleton-line-wide"></div>
								<div class="skeleton-line"></div>
							</div>
						</div>
					{/each}
				</div>
				<p class="loading-note">Opening the archive…</p>
			{:else if loadError}
				<div class="notice-panel" role="alert">
					<p class="eyebrow notice-eyebrow">Archive unavailable</p>
					<h2 class="notice-title">The rooms are out of reach.</h2>
					<p class="notice-copy">{loadError}</p>
					{#if paused}
						<p class="notice-hint">
							The Appwrite project appears to be paused. Restore it from the Appwrite console,
							then come back.
						</p>
					{/if}
					<div class="notice-actions">
						<Button variant="primary" onclick={loadRooms}>Try again</Button>
						<a class="quiet-link" href="https://cloud.appwrite.io/console">Open Appwrite console</a>
					</div>
				</div>
			{:else if rooms.length === 0}
				<div class="notice-panel">
					<p class="eyebrow">No rooms yet</p>
					<h2 class="notice-title">The archive is empty.</h2>
					<p class="notice-copy">
						Every room begins with a name. Add the first one, then start placing the objects
						and stories that belong there.
					</p>
					<div class="notice-actions">
						<Button variant="primary" onclick={openCreateModal}>Create the first room</Button>
					</div>
				</div>
			{:else}
				<div class="grid">
					{#each rooms as room (room.$id)}
						<RoomCard {room} objects={roomObjects[room.$id] ?? []} />
					{/each}
					<button type="button" class="add-room-card" onclick={openCreateModal}>
						<span class="plus-icon" aria-hidden="true">+</span>
						<span class="add-label">New room</span>
					</button>
				</div>
			{/if}
		</section>
	</main>
</div>

{#if showCreateModal}
	<div
		class="modal-backdrop"
		role="presentation"
		onclick={(event) => {
			if (event.target === event.currentTarget) closeCreateModal();
		}}
		onkeydown={(event) => event.key === 'Escape' && closeCreateModal()}
	>
		<div
			class="modal-panel"
			role="dialog"
			aria-modal="true"
			aria-labelledby="create-room-title"
			tabindex="-1"
		>
			<p class="eyebrow">New room</p>
			<h2 id="create-room-title" class="modal-title">Name a room</h2>
			<p class="modal-copy">
				This is only the beginning. You can shape the room and its story once you're inside.
			</p>

			<form
				onsubmit={(event) => {
					event.preventDefault();
					handleCreate();
				}}
			>
				<label class="modal-label" for="room-name">Room name</label>
				<input
					bind:this={nameInput}
					id="room-name"
					type="text"
					placeholder='e.g. "The Night Shelf"'
					bind:value={newRoomName}
					maxlength="60"
					autocomplete="off"
					class="modal-input"
					aria-describedby={createError ? 'create-room-error' : undefined}
				/>

				{#if createError}
					<p id="create-room-error" class="modal-error" role="alert">{createError}</p>
				{/if}

				<div class="modal-actions">
					<Button variant="secondary" onclick={closeCreateModal}>Cancel</Button>
					<Button
						variant="primary"
						type="submit"
						disabled={!newRoomName.trim() || creating}
					>
						{creating ? 'Creating…' : 'Create'}
					</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<style>
	.page-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 1.75rem 1.5rem;
	}

	.wordmark {
		font-family: var(--font-family-display);
		font-size: 1.125rem;
		font-weight: 300;
		color: var(--color-cream);
		text-decoration: none;
		letter-spacing: 0.01em;
	}

	.wordmark:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 4px;
		border-radius: 0.25rem;
	}

	.page-main {
		padding: 0 1.5rem 6rem;
	}

	.hero {
		max-width: 44rem;
		margin: 4.5rem 0 5.5rem;
	}

	.eyebrow {
		margin: 0 0 0.875rem;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.22em;
		text-transform: uppercase;
		color: var(--color-amber);
	}

	.hero-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: clamp(3rem, 8vw, 4.75rem);
		font-weight: 300;
		line-height: 0.96;
		letter-spacing: -0.01em;
		color: var(--color-cream);
	}

	.hero-copy {
		margin: 1.5rem 0 0;
		max-width: 31rem;
		font-family: var(--font-family-sans);
		font-size: 0.9375rem;
		line-height: 1.7;
		color: rgba(243, 237, 227, 0.6);
	}

	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 2rem;
	}

	.gallery-heading-row {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1.5rem;
		padding-bottom: 1.25rem;
		margin-bottom: 1.5rem;
		border-bottom: 1px solid rgba(243, 237, 227, 0.08);
	}

	.gallery-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 1.625rem;
		font-weight: 300;
		color: var(--color-cream);
	}

	.gallery-heading-row .eyebrow {
		margin-bottom: 0.5rem;
		color: rgba(243, 237, 227, 0.35);
	}

	.gallery-count {
		margin: 0 0 0.125rem;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.3);
		white-space: nowrap;
	}

	.grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 1.25rem;
	}

	/* Add room */
	.add-room-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		min-height: 280px;
		height: 100%;
		border-radius: 1rem;
		border: 1px dashed color-mix(in srgb, var(--color-amber) 35%, transparent);
		background: transparent;
		cursor: pointer;
		transition:
			background 0.25s ease,
			border-color 0.25s ease;
	}

	.add-room-card:hover {
		background: color-mix(in srgb, var(--color-amber) 5%, transparent);
		border-color: color-mix(in srgb, var(--color-amber) 55%, transparent);
	}

	.add-room-card:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 3px;
	}

	.plus-icon {
		font-family: var(--font-family-display);
		font-size: 2rem;
		font-weight: 300;
		line-height: 1;
		color: var(--color-amber);
	}

	.add-label {
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--color-amber);
	}

	/* Loading */
	.skeleton-card {
		border-radius: 1rem;
		overflow: hidden;
		background: var(--color-ink-soft);
		border: 1px solid rgba(243, 237, 227, 0.07);
		animation: breathe 2.4s ease-in-out infinite;
	}

	.skeleton-preview {
		height: 190px;
		background: linear-gradient(
			145deg,
			rgba(243, 237, 227, 0.035),
			rgba(243, 237, 227, 0.012)
		);
	}

	.skeleton-info {
		padding: 1.125rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.skeleton-line {
		width: 32%;
		height: 0.4375rem;
		border-radius: 9999px;
		background: rgba(243, 237, 227, 0.045);
	}

	.skeleton-line-wide {
		width: 58%;
		height: 0.6875rem;
	}

	@keyframes breathe {
		0%,
		100% {
			opacity: 0.55;
		}
		50% {
			opacity: 0.9;
		}
	}

	.loading-note {
		margin: 1rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.25);
	}

	/* Notice / empty / error */
	.notice-panel {
		max-width: 34rem;
		padding: 2.5rem;
		border-radius: 1rem;
		border: 1px solid rgba(243, 237, 227, 0.1);
		background: rgba(23, 21, 31, 0.6);
	}

	.notice-eyebrow {
		color: var(--color-rose);
	}

	.notice-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 2rem;
		font-weight: 300;
		line-height: 1.1;
		color: var(--color-cream);
	}

	.notice-copy {
		margin: 0.875rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.875rem;
		line-height: 1.65;
		color: rgba(243, 237, 227, 0.55);
	}

	.notice-hint {
		margin: 0.875rem 0 0;
		padding-left: 0.875rem;
		border-left: 1px solid color-mix(in srgb, var(--color-rose) 45%, transparent);
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		line-height: 1.6;
		color: rgba(243, 237, 227, 0.4);
	}

	.notice-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 1.25rem;
		margin-top: 1.75rem;
	}

	.quiet-link {
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: rgba(243, 237, 227, 0.45);
		text-decoration: underline;
		text-decoration-color: rgba(243, 237, 227, 0.2);
		text-underline-offset: 3px;
		transition: color 0.2s ease;
	}

	.quiet-link:hover {
		color: rgba(243, 237, 227, 0.8);
	}

	/* Modal */
	.modal-backdrop {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1.5rem;
		background: rgba(14, 13, 22, 0.78);
		backdrop-filter: blur(6px);
		animation: fade-in 0.2s ease;
	}

	.modal-panel {
		width: 100%;
		max-width: 27rem;
		padding: 2rem;
		border-radius: 1rem;
		border: 1px solid rgba(243, 237, 227, 0.12);
		background: var(--color-ink-soft);
		box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45);
		animation: rise-in 0.25s cubic-bezier(0.22, 0.9, 0.3, 1);
	}

	.modal-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 1.875rem;
		font-weight: 300;
		color: var(--color-cream);
	}

	.modal-copy {
		margin: 0.75rem 0 1.5rem;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		line-height: 1.6;
		color: rgba(243, 237, 227, 0.45);
	}

	.modal-label {
		display: block;
		margin-bottom: 0.5rem;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		font-weight: 500;
		color: rgba(243, 237, 227, 0.65);
	}

	.modal-input {
		width: 100%;
		padding: 0.75rem 0.875rem;
		border-radius: 0.75rem;
		border: 1px solid rgba(243, 237, 227, 0.12);
		background: rgba(243, 237, 227, 0.03);
		font-family: var(--font-family-sans);
		font-size: 0.9375rem;
		color: var(--color-cream);
		outline: none;
		transition:
			border-color 0.2s ease,
			background 0.2s ease;
	}

	.modal-input::placeholder {
		color: rgba(243, 237, 227, 0.22);
	}

	.modal-input:focus {
		border-color: color-mix(in srgb, var(--color-amber) 60%, transparent);
		background: rgba(243, 237, 227, 0.045);
	}

	.modal-error {
		margin: 0.75rem 0 0;
		padding: 0.625rem 0.75rem;
		border-radius: 0.5rem;
		border: 1px solid color-mix(in srgb, var(--color-rose) 22%, transparent);
		background: color-mix(in srgb, var(--color-rose) 8%, transparent);
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		line-height: 1.5;
		color: var(--color-rose);
	}

	.modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.75rem;
		margin-top: 1.75rem;
	}

	@keyframes fade-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}

	@keyframes rise-in {
		from {
			opacity: 0;
			transform: translateY(10px) scale(0.99);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@media (min-width: 640px) {
		.page-header {
			padding: 2rem 2.5rem;
		}

		.page-main {
			padding: 0 2.5rem 7rem;
		}

		.grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 1.5rem;
		}

		.notice-panel {
			padding: 3rem;
		}
	}

	@media (min-width: 1024px) {
		.grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (max-width: 640px) {
		.hero {
			margin: 3rem 0 4rem;
		}

		.gallery-heading-row {
			align-items: flex-start;
		}

		.notice-panel {
			padding: 1.75rem;
		}

		.modal-panel {
			padding: 1.5rem;
		}
	}
</style>
