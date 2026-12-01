<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { getRoom, updateRoom } from '$lib/appwrite/rooms';
	import { listObjects, createObject, updateObject, deleteObject } from '$lib/appwrite/objects';
	import { BACKGROUND_PRESETS } from '$lib/theme/backgrounds';
	import { errorMessage } from '$lib/utils';
	import type { Room, RoomObject, ContentType, DepthLayer } from '$lib/types';
	import { Canvas, FabricImage } from 'fabric';
	import { ensureSession, storage } from '$lib/appwrite';
	import {
		PUBLIC_APPWRITE_BUCKET_ID,
		PUBLIC_APPWRITE_ENDPOINT,
		PUBLIC_APPWRITE_PROJECT_ID
	} from '$env/static/public';

	let { params } = $props();
	let roomId = $derived(params.roomId);

	const CONTENT_TYPES: ContentType[] = ['memory', 'poem', 'fact'];
	const DEPTH_LAYERS: DepthLayer[] = ['background', 'midground', 'foreground'];
	const DEPTH_RANK: Record<DepthLayer, number> = {
		background: 0,
		midground: 1,
		foreground: 2
	};
	const VIEWER_OBJECT_WIDTH = 220;

	let room = $state<Room | null>(null);
	let objects = $state<RoomObject[]>([]);
	let loading = $state(true);
	let loadError = $state('');

	let saving = $state(false);
	let saved = $state(false);
	let dirty = $state(false);
	let saveError = $state('');
	let builderError = $state('');

	let uploading = $state(false);
	let uploadError = $state('');
	let confirmingDelete = $state(false);

	let selectedObjectId = $state<string | null>(null);
	let previewMode = $state(false);

	let canvasEl = $state<HTMLCanvasElement>();
	let canvasFrame = $state<HTMLDivElement>();
	let canvas: Canvas | null = null;
	let fileInput = $state<HTMLInputElement>();

	const fabricObjects = new Map<string, FabricImage>();

	let editLabel = $state('');
	let editContentType: ContentType = $state('memory');
	let editContent = $state('');
	let editDepth: DepthLayer = $state('midground');
	let editScale = $state(1);

	let resizeFrame = 0;
	let savedTimer: ReturnType<typeof setTimeout> | undefined;

	const backgroundPresets = BACKGROUND_PRESETS;
	const activeBackground = $derived(
		backgroundPresets.find((preset) => preset.id === room?.background) ?? backgroundPresets[0]
	);
	const selectedObject = $derived(
		selectedObjectId ? (objects.find((object) => object.$id === selectedObjectId) ?? null) : null
	);
	const selectedIndex = $derived(
		selectedObjectId ? objects.findIndex((object) => object.$id === selectedObjectId) : -1
	);

	$effect(() => {
		if (!selectedObject) return;
		editLabel = selectedObject.label;
		editContentType = selectedObject.contentType;
		editContent = selectedObject.content;
		editDepth = selectedObject.depth;
		editScale = selectedObject.scale;
	});

	$effect(() => {
		// Reset transient inspector state whenever the selection changes.
		selectedObjectId;
		confirmingDelete = false;
		uploadError = '';
	});

	$effect(() => {
		if (!loading && room && !canvas && canvasEl && canvasFrame) {
			initCanvas();
		}
	});

	onMount(() => {
		window.addEventListener('beforeunload', handleBeforeUnload);
		loadBuilder();

		return () => {
			window.removeEventListener('beforeunload', handleBeforeUnload);
			window.removeEventListener('resize', handleResize);
			cancelAnimationFrame(resizeFrame);
			clearTimeout(savedTimer);
			canvas?.dispose();
			canvas = null;
			fabricObjects.clear();
		};
	});

	async function loadBuilder() {
		loading = true;
		loadError = '';
		try {
			const [loadedRoom, loadedObjects] = await Promise.all([
				getRoom(roomId),
				listObjects(roomId)
			]);
			room = loadedRoom;
			objects = loadedObjects;
			dirty = false;
			saved = false;
		} catch (error) {
			loadError = errorMessage(
				error,
				'The builder could not open this room. Check your connection and try again.'
			);
		} finally {
			loading = false;
		}
	}

	function handleBeforeUnload(event: BeforeUnloadEvent) {
		if (!dirty) return;
		event.preventDefault();
		event.returnValue = '';
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
			event.preventDefault();
			handleSave();
			return;
		}

		if (event.key === 'Escape' && previewMode) {
			event.preventDefault();
			togglePreview();
		}
	}

	function markDirty() {
		dirty = true;
		saved = false;
		saveError = '';
	}

	function initCanvas() {
		if (!canvasEl || !canvasFrame) return;

		const rect = canvasFrame.getBoundingClientRect();
		canvas = new Canvas(canvasEl, {
			width: Math.max(1, rect.width),
			height: Math.max(1, rect.height),
			backgroundColor: 'transparent',
			selection: !previewMode,
			preserveObjectStacking: true
		});

		canvas.on('selection:created', handleCanvasSelection);
		canvas.on('selection:updated', handleCanvasSelection);
		canvas.on('selection:cleared', () => {
			selectedObjectId = null;
		});
		canvas.on('object:modified', handleObjectModified);

		renderObjectsOnCanvas();
		window.addEventListener('resize', handleResize);
	}

	function handleCanvasSelection(event: any) {
		const target = event.selected?.[0] as (FabricImage & { fabricId?: string }) | undefined;
		if (target?.fabricId) selectedObjectId = target.fabricId;
	}

	function handleObjectModified(event: any) {
		const target = event.target as (FabricImage & { fabricId?: string }) | undefined;
		if (!target?.fabricId || !canvas) return;

		const baseWidth = target.width || 1;
		const renderedWidth = Math.abs(target.scaleX) * baseWidth;
		const nextScale = clamp(renderedWidth / VIEWER_OBJECT_WIDTH, 0.3, 3);
		applyFabricScale(target, nextScale);

		const positionX = roundPercent((target.left / canvasWidth()) * 100);
		const positionY = roundPercent((target.top / canvasHeight()) * 100);

		objects = objects.map((object) =>
			object.$id === target.fabricId
				? { ...object, positionX, positionY, scale: roundScale(nextScale) }
				: object
		);

		markDirty();
		canvas.renderAll();
	}

	function canvasWidth(): number {
		return canvas?.width ?? 1;
	}

	function canvasHeight(): number {
		return canvas?.height ?? 1;
	}

	function roundPercent(value: number): number {
		return Math.round(value * 100) / 100;
	}

	function roundScale(value: number): number {
		return Math.round(value * 100) / 100;
	}

	function clamp(value: number, minimum: number, maximum: number): number {
		return Math.min(maximum, Math.max(minimum, value));
	}

	async function renderObjectsOnCanvas() {
		if (!canvas) return;
		for (const object of objects) {
			await addFabricObject(object);
		}
		applyDepthOrder();
	}

	async function addFabricObject(object: RoomObject) {
		if (!canvas) return;

		let fabricImage: FabricImage;
		if (object.imageUrl) {
			try {
				fabricImage = await FabricImage.fromURL(object.imageUrl, {
					crossOrigin: 'anonymous'
				});
			} catch {
				fabricImage = await createPlaceholderFabricObject();
			}
		} else {
			fabricImage = await createPlaceholderFabricObject();
		}

		fabricImage.set({
			left: (object.positionX / 100) * canvasWidth(),
			top: (object.positionY / 100) * canvasHeight(),
			originX: 'center',
			originY: 'center',
			selectable: !previewMode,
			evented: !previewMode,
			hoverCursor: previewMode ? 'default' : 'grab',
			borderColor: '#d9a35b',
			cornerColor: '#d9a35b',
			cornerStrokeColor: '#0e0d16',
			cornerStyle: 'circle',
			cornerSize: 9,
			transparentCorners: false,
			borderScaleFactor: 1.5
		});
		fabricImage.setControlsVisibility({ mtr: false });
		applyFabricScale(fabricImage, object.scale);
		(fabricImage as any).fabricId = object.$id;

		canvas.add(fabricImage);
		fabricObjects.set(object.$id, fabricImage);
		canvas.renderAll();
	}

	function applyFabricScale(fabricImage: FabricImage, scale: number) {
		const baseWidth = fabricImage.width || 1;
		const factor = (VIEWER_OBJECT_WIDTH * clamp(scale, 0.3, 3)) / baseWidth;
		fabricImage.set({ scaleX: factor, scaleY: factor });
	}

	function applyDepthOrder() {
		if (!canvas) return;

		const ordered = [...objects].sort(
			(a, b) => DEPTH_RANK[a.depth] - DEPTH_RANK[b.depth] || (a.order ?? 0) - (b.order ?? 0)
		);

		for (const object of ordered) {
			const fabricImage = fabricObjects.get(object.$id);
			if (!fabricImage) continue;
			fabricImage.set({
				opacity: object.depth === 'background' ? 0.72 : object.depth === 'midground' ? 0.92 : 1
			});
			canvas.bringObjectToFront(fabricImage);
		}

		canvas.renderAll();
	}

	function layoutFabricObjects() {
		if (!canvas) return;

		for (const object of objects) {
			const fabricImage = fabricObjects.get(object.$id);
			if (!fabricImage) continue;
			fabricImage.set({
				left: (object.positionX / 100) * canvasWidth(),
				top: (object.positionY / 100) * canvasHeight()
			});
			applyFabricScale(fabricImage, object.scale);
		}
	}

	function handleResize() {
		cancelAnimationFrame(resizeFrame);
		resizeFrame = requestAnimationFrame(() => {
			if (!canvas || !canvasFrame) return;
			const rect = canvasFrame.getBoundingClientRect();
			canvas.setDimensions({
				width: Math.max(1, rect.width),
				height: Math.max(1, rect.height)
			});
			canvas.calcOffset();
			layoutFabricObjects();
			canvas.renderAll();
		});
	}

	async function createPlaceholderFabricObject(): Promise<FabricImage> {
		const svg = `
			<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
				<circle cx="60" cy="60" r="38" fill="rgba(243,237,227,0.04)" stroke="rgba(243,237,227,0.18)" stroke-width="1.2" stroke-dasharray="4 6" />
				<path d="M60 44v32M44 60h32" stroke="rgba(217,163,91,0.7)" stroke-width="2" stroke-linecap="round" />
			</svg>
		`;
		return FabricImage.fromURL(
			`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
		);
	}

	async function handleAddObject() {
		if (!room) return;
		builderError = '';
		try {
			const newObject = await createObject({
				roomId,
				imageUrl: '',
				label: 'New object',
				contentType: 'memory',
				content: '',
				positionX: 50,
				positionY: 50,
				depth: 'midground',
				scale: 1
			});
			objects = [...objects, newObject];
			await addFabricObject(newObject);
			applyDepthOrder();
			selectedObjectId = newObject.$id;
			markDirty();
		} catch (error) {
			builderError = errorMessage(error, 'The object could not be added.');
		}
	}

	async function handleImageUpload(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		const objectId = selectedObjectId;
		if (!file || !objectId || uploading) return;

		uploading = true;
		uploadError = '';

		try {
			await ensureSession();
			const upload = await storage.createFile(PUBLIC_APPWRITE_BUCKET_ID, 'unique()', file);
			const imageUrl = `${PUBLIC_APPWRITE_ENDPOINT}/storage/buckets/${PUBLIC_APPWRITE_BUCKET_ID}/files/${upload.$id}/view?project=${PUBLIC_APPWRITE_PROJECT_ID}`;

			objects = objects.map((object) =>
				object.$id === objectId ? { ...object, imageUrl } : object
			);

			const existing = fabricObjects.get(objectId);
			if (existing && canvas) {
				canvas.remove(existing);
				fabricObjects.delete(objectId);
			}

			const object = objects.find((candidate) => candidate.$id === objectId);
			if (object) {
				await addFabricObject(object);
				applyDepthOrder();
				const next = fabricObjects.get(objectId);
				if (next && canvas && selectedObjectId === objectId) {
					canvas.setActiveObject(next);
					canvas.renderAll();
				}
			}

			markDirty();
		} catch (error) {
			uploadError = errorMessage(error, 'The image could not be uploaded.');
		} finally {
			uploading = false;
			input.value = '';
		}
	}

	async function handleSave() {
		if (!room || saving) return;

		saving = true;
		saved = false;
		saveError = '';

		const name = room.name.trim() || 'Untitled room';
		room = { ...room, name };

		try {
			await updateRoom(room.$id, { name, background: room.background });
			await Promise.all(
				objects.map((object, index) =>
					updateObject(object.$id, {
						label: object.label,
						contentType: object.contentType,
						content: object.content,
						imageUrl: object.imageUrl,
						positionX: object.positionX,
						positionY: object.positionY,
						depth: object.depth,
						scale: object.scale,
						order: index
					})
				)
			);

			dirty = false;
			saved = true;
			clearTimeout(savedTimer);
			savedTimer = setTimeout(() => {
				saved = false;
			}, 2400);
		} catch (error) {
			saveError = errorMessage(error, 'The room could not be saved.');
		} finally {
			saving = false;
		}
	}

	function handleSelectObject(id: string) {
		selectedObjectId = id;
		if (!canvas) return;
		const fabricImage = fabricObjects.get(id);
		if (fabricImage) {
			canvas.setActiveObject(fabricImage);
			canvas.renderAll();
		}
	}

	async function handleDeleteObject() {
		if (!selectedObjectId) return;
		builderError = '';

		const objectId = selectedObjectId;
		try {
			await deleteObject(objectId);

			const fabricImage = fabricObjects.get(objectId);
			if (fabricImage && canvas) {
				canvas.remove(fabricImage);
				fabricObjects.delete(objectId);
				canvas.renderAll();
			}

			objects = objects
				.filter((object) => object.$id !== objectId)
				.map((object, index) => ({ ...object, order: index }));

			selectedObjectId = null;
			confirmingDelete = false;
			markDirty();
		} catch (error) {
			builderError = errorMessage(error, 'The object could not be removed.');
		}
	}

	function moveObject(id: string, direction: 1 | -1) {
		const index = objects.findIndex((object) => object.$id === id);
		const target = index + direction;
		if (index < 0 || target < 0 || target >= objects.length) return;

		const reordered = [...objects];
		[reordered[index], reordered[target]] = [reordered[target], reordered[index]];
		objects = reordered.map((object, position) => ({ ...object, order: position }));
		markDirty();
	}

	function updateSelectedField(field: keyof RoomObject, value: string | number) {
		if (!selectedObjectId) return;

		objects = objects.map((object) =>
			object.$id === selectedObjectId ? { ...object, [field]: value } : object
		);
		markDirty();

		if (field === 'scale' && typeof value === 'number' && canvas) {
			const fabricImage = fabricObjects.get(selectedObjectId);
			if (fabricImage) {
				applyFabricScale(fabricImage, value);
				canvas.renderAll();
			}
		}

		if (field === 'depth') {
			applyDepthOrder();
		}
	}

	function handleBackgroundChange(presetId: string) {
		if (!room || room.background === presetId) return;
		room = { ...room, background: presetId };
		markDirty();
	}

	async function togglePreview() {
		previewMode = !previewMode;
		builderError = '';
		if (previewMode && canvas) {
			canvas.discardActiveObject();
		}
		await tick();
		syncCanvasInteractivity();
		handleResize();
	}

	function syncCanvasInteractivity() {
		if (!canvas) return;
		canvas.selection = !previewMode;
		for (const fabricImage of fabricObjects.values()) {
			fabricImage.set({
				selectable: !previewMode,
				evented: !previewMode,
				hoverCursor: previewMode ? 'default' : 'grab'
			});
		}
		canvas.renderAll();
	}
</script>

<svelte:head>
	<title>{room?.name ?? 'Builder'} — The Impossible Room</title>
</svelte:head>

<svelte:window onkeydown={handleWindowKeydown} />

{#if loading}
	<div class="grain state-screen">
		<p class="state-copy">Opening the builder…</p>
	</div>
{:else if loadError || !room}
	<div class="grain state-screen">
		<div class="state-panel" role="alert">
			<p class="state-eyebrow">Builder unavailable</p>
			<h1 class="state-title">This room could not be opened.</h1>
			<p class="state-copy">
				{loadError || 'The room could not be found. It may have been removed.'}
			</p>
			<div class="state-actions">
				<button type="button" class="btn btn-primary" onclick={loadBuilder}>Try again</button>
				<a class="btn btn-ghost" href="/">Back to rooms</a>
			</div>
		</div>
	</div>
{:else}
	<div class="builder-layout" class:preview-mode={previewMode}>
		<header class="header">
			<div class="header-left">
				<a href="/" class="back-link">Rooms</a>
				<span class="header-separator" aria-hidden="true">/</span>
				<input
					type="text"
					class="room-name-input"
					bind:value={room.name}
					oninput={markDirty}
					aria-label="Room name"
				/>
			</div>
			<div class="header-right">
				{#if dirty}
					<span class="dirty-indicator" aria-hidden="true">
						<span class="dirty-dot"></span>
						Unsaved
					</span>
				{/if}
				<button type="button" class="btn btn-ghost" onclick={togglePreview}>
					{previewMode ? 'Exit preview' : 'Preview'}
				</button>
				<button
					type="button"
					class="btn btn-primary"
					onclick={handleSave}
					disabled={saving}
				>
					{#if saved}
						<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
							<path
								d="M3 8.5l3.2 3L13 4.5"
								stroke="currentColor"
								stroke-width="1.7"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
						Saved
					{:else if saving}
						Saving…
					{:else}
						Save room
					{/if}
				</button>
			</div>
		</header>

		{#if saveError || builderError}
			<p class="builder-error" role="alert">{saveError || builderError}</p>
		{/if}

		<div class="main">
			{#if !previewMode}
				<aside class="rail" aria-label="Objects in this room">
					<div class="rail-header">
						<h2 class="rail-title">Objects</h2>
						<span class="rail-count">{String(objects.length).padStart(2, '0')}</span>
					</div>

					<div class="rail-list">
						{#each objects as object, index (object.$id)}
							<div class="rail-item" class:selected={object.$id === selectedObjectId}>
								<button
									type="button"
									class="rail-select"
									aria-current={object.$id === selectedObjectId ? 'true' : undefined}
									onclick={() => handleSelectObject(object.$id)}
								>
									<span class="rail-item-index">{String(index + 1).padStart(2, '0')}</span>
									<span class="rail-item-label">{object.label || 'Untitled'}</span>
								</button>

								{#if objects.length > 1}
									<span class="rail-order">
										<button
											type="button"
											class="rail-order-btn"
											disabled={index === 0}
											aria-label="Move {object.label || 'object'} earlier"
											title="Move earlier"
											onclick={() => moveObject(object.$id, -1)}
										>
											<svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
												<path
													d="M6 10V2M2.5 5.5L6 2l3.5 3.5"
													stroke="currentColor"
													stroke-width="1.3"
													stroke-linecap="round"
													stroke-linejoin="round"
												/>
											</svg>
										</button>
										<button
											type="button"
											class="rail-order-btn"
											disabled={index === objects.length - 1}
											aria-label="Move {object.label || 'object'} later"
											title="Move later"
											onclick={() => moveObject(object.$id, 1)}
										>
											<svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
												<path
													d="M6 2v8M2.5 6.5L6 10l3.5-3.5"
													stroke="currentColor"
													stroke-width="1.3"
													stroke-linecap="round"
													stroke-linejoin="round"
												/>
											</svg>
										</button>
									</span>
								{/if}
							</div>
						{/each}

						{#if objects.length === 0}
							<p class="rail-empty">No objects yet.</p>
						{/if}
					</div>

					<button type="button" class="btn btn-add" onclick={handleAddObject}>
						+ Add object
					</button>
				</aside>
			{/if}

			<div class="canvas-area" class:preview-mode={previewMode}>
				{#if !previewMode}
					<div class="canvas-header">
						<div class="bg-control">
							<span class="micro-label">Background</span>
							<div class="bg-swatches" role="group" aria-label="Room background">
								{#each backgroundPresets as preset (preset.id)}
									<button
										type="button"
										class="swatch"
										class:active={room.background === preset.id}
										style="background: {preset.css}"
										aria-label={preset.label}
										aria-pressed={room.background === preset.id}
										title={preset.label}
										onclick={() => handleBackgroundChange(preset.id)}
									></button>
								{/each}
							</div>
						</div>
						<span class="bg-name">{activeBackground.label}</span>
					</div>
				{/if}

				<div
					class="canvas-frame grain"
					bind:this={canvasFrame}
					style="background: {activeBackground.css}"
				>
					{#if !previewMode}
						<div class="grid-overlay"></div>
					{/if}
					<canvas bind:this={canvasEl}></canvas>

					{#if objects.length === 0 && !previewMode}
						<div class="canvas-empty">
							<p class="canvas-empty-title">An empty room</p>
							<p class="canvas-empty-copy">
								Place your first object, then give it a story.
							</p>
							<button type="button" class="btn btn-add canvas-empty-btn" onclick={handleAddObject}>
								Add an object
							</button>
						</div>
					{/if}
				</div>
			</div>

			{#if !previewMode}
				<aside class="inspector" aria-label="Object inspector">
					{#if selectedObject}
						<div class="inspector-content">
							<div class="inspector-heading">
								<h3 class="inspector-title">Object</h3>
								<span class="inspector-index">
									{String(selectedIndex + 1).padStart(2, '0')} /
									{String(objects.length).padStart(2, '0')}
								</span>
							</div>

							<div class="field">
								<span class="field-label">Image</span>
								<input
									bind:this={fileInput}
									id="obj-image"
									type="file"
									accept="image/png,image/jpeg,image/webp"
									class="sr-only"
									onchange={handleImageUpload}
								/>
								<button
									type="button"
									class="upload-btn"
									disabled={uploading}
									onclick={() => fileInput?.click()}
								>
									{uploading
										? 'Uploading…'
										: selectedObject.imageUrl
											? 'Replace image'
											: 'Choose an image'}
								</button>
								{#if uploadError}
									<p class="field-error" role="alert">{uploadError}</p>
								{/if}
								{#if selectedObject.imageUrl}
									<img
										src={selectedObject.imageUrl}
										alt="Preview of {selectedObject.label}"
										class="image-preview"
									/>
								{/if}
							</div>

							<div class="field">
								<label class="field-label" for="obj-label">Label</label>
								<input
									id="obj-label"
									type="text"
									class="text-input"
									value={editLabel}
									oninput={(event) => {
										const value = (event.target as HTMLInputElement).value;
										editLabel = value;
										updateSelectedField('label', value);
									}}
								/>
							</div>

							<div class="field">
								<span class="field-label" id="type-label">Content type</span>
								<div class="segmented-control" role="group" aria-labelledby="type-label">
									{#each CONTENT_TYPES as type (type)}
										<button
											type="button"
											class="segmented-option"
											class:active={editContentType === type}
											aria-pressed={editContentType === type}
											onclick={() => {
												editContentType = type;
												updateSelectedField('contentType', type);
											}}
										>
											{type}
										</button>
									{/each}
								</div>
							</div>

							<div class="field">
								<label class="field-label" for="obj-content">Story</label>
								<textarea
									id="obj-content"
									class="text-input textarea"
									rows="5"
									value={editContent}
									placeholder={editContentType === 'poem'
										? 'Write it the way the lines arrive…'
										: editContentType === 'fact'
											? 'A small truth about this object…'
											: 'What does this object remember?'}
									oninput={(event) => {
										const value = (event.target as HTMLTextAreaElement).value;
										editContent = value;
										updateSelectedField('content', value);
									}}
								></textarea>
							</div>

							<div class="field">
								<span class="field-label" id="depth-label">Depth</span>
								<div class="segmented-control" role="group" aria-labelledby="depth-label">
									{#each DEPTH_LAYERS as depth (depth)}
										<button
											type="button"
											class="segmented-option"
											class:active={editDepth === depth}
											aria-pressed={editDepth === depth}
											onclick={() => {
												editDepth = depth;
												updateSelectedField('depth', depth);
											}}
										>
											{depth}
										</button>
									{/each}
								</div>
							</div>

							<div class="field">
								<label class="field-label" for="obj-scale">
									Scale
									<span class="field-value">{editScale.toFixed(2)}×</span>
								</label>
								<input
									id="obj-scale"
									type="range"
									min="0.3"
									max="3"
									step="0.01"
									class="range-input"
									value={editScale}
									oninput={(event) => {
										const value = parseFloat((event.target as HTMLInputElement).value);
										editScale = value;
										updateSelectedField('scale', value);
									}}
								/>
							</div>

							<div class="inspector-footer">
								{#if confirmingDelete}
									<p class="delete-question">Remove this object from the room?</p>
									<div class="delete-actions">
										<button type="button" class="btn btn-danger" onclick={handleDeleteObject}>
											Remove
										</button>
										<button
											type="button"
											class="btn btn-quiet"
											onclick={() => (confirmingDelete = false)}
										>
											Cancel
										</button>
									</div>
								{:else}
									<button
										type="button"
										class="btn btn-destructive"
										onclick={() => (confirmingDelete = true)}
									>
										Remove object
									</button>
								{/if}
							</div>
						</div>
					{:else}
						<div class="inspector-empty-state">
							<p class="inspector-empty-title">Nothing selected</p>
							<p class="inspector-empty-copy">
								Choose an object on the canvas or in the list to edit its story.
							</p>
						</div>
					{/if}
				</aside>
			{/if}
		</div>
	</div>
{/if}

<p class="sr-only" aria-live="polite">
	{saving ? 'Saving room.' : saved ? 'Room saved.' : dirty ? 'Unsaved changes.' : ''}
</p>

<style>
	.builder-layout {
		display: flex;
		flex-direction: column;
		height: 100vh;
		background: var(--color-ink);
		overflow: hidden;
	}

	/* Header */
	.header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.75rem 1.5rem;
		border-bottom: 1px solid rgba(243, 237, 227, 0.08);
		background: var(--color-ink-soft);
		z-index: 20;
		flex-shrink: 0;
		transition:
			background 0.3s ease,
			border-color 0.3s ease;
	}

	.header-left {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
	}

	.header-right {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-shrink: 0;
	}

	.back-link {
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: rgba(243, 237, 227, 0.45);
		text-decoration: none;
		transition: color 0.2s ease;
	}

	.back-link:hover {
		color: var(--color-cream);
	}

	.back-link:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 3px;
		border-radius: 0.25rem;
	}

	.header-separator {
		color: rgba(243, 237, 227, 0.15);
	}

	.room-name-input {
		min-width: 120px;
		max-width: 28rem;
		padding: 0.25rem 0.5rem;
		border: none;
		border-radius: 0.375rem;
		background: transparent;
		font-family: var(--font-family-display);
		font-size: 1.125rem;
		font-weight: 300;
		color: var(--color-cream);
		outline: none;
		transition: background 0.2s ease;
	}

	.room-name-input:hover,
	.room-name-input:focus {
		background: rgba(243, 237, 227, 0.05);
	}

	.dirty-indicator {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.35);
		white-space: nowrap;
	}

	.dirty-dot {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--color-amber);
	}

	/* Buttons */
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.375rem;
		padding: 0.5rem 1rem;
		border: none;
		border-radius: 9999px;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		font-weight: 500;
		line-height: 1;
		cursor: pointer;
		text-decoration: none;
		transition:
			background 0.2s ease,
			color 0.2s ease,
			border-color 0.2s ease;
	}

	.btn:disabled {
		opacity: 0.4;
		pointer-events: none;
	}

	.btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 2px;
	}

	.btn-primary {
		background: var(--color-amber);
		color: var(--color-ink);
	}
	.btn-primary:hover {
		background: var(--color-amber-hover);
	}

	.btn-ghost {
		background: transparent;
		color: rgba(243, 237, 227, 0.65);
	}
	.btn-ghost:hover {
		background: rgba(243, 237, 227, 0.05);
		color: var(--color-cream);
	}

	.btn-add {
		width: calc(100% - 1.5rem);
		margin: 0.75rem;
		padding: 0.625rem;
		background: transparent;
		border: 1px dashed color-mix(in srgb, var(--color-amber) 40%, transparent);
		color: var(--color-amber);
	}
	.btn-add:hover {
		background: color-mix(in srgb, var(--color-amber) 8%, transparent);
	}

	.btn-destructive {
		width: 100%;
		padding: 0.5rem 0;
		border-radius: 0.5rem;
		background: transparent;
		color: var(--color-rose);
		text-align: left;
		justify-content: flex-start;
	}
	.btn-destructive:hover {
		background: color-mix(in srgb, var(--color-rose) 8%, transparent);
	}

	.btn-danger {
		background: color-mix(in srgb, var(--color-rose) 14%, transparent);
		border: 1px solid color-mix(in srgb, var(--color-rose) 32%, transparent);
		color: var(--color-rose);
	}
	.btn-danger:hover {
		background: color-mix(in srgb, var(--color-rose) 22%, transparent);
	}

	.btn-quiet {
		background: transparent;
		color: rgba(243, 237, 227, 0.5);
	}
	.btn-quiet:hover {
		background: rgba(243, 237, 227, 0.05);
		color: var(--color-cream);
	}

	.builder-error {
		margin: 0;
		padding: 0.5rem 1.5rem;
		background: color-mix(in srgb, var(--color-rose) 8%, var(--color-ink));
		border-bottom: 1px solid color-mix(in srgb, var(--color-rose) 18%, transparent);
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		color: var(--color-rose);
	}

	/* Main layout */
	.main {
		display: flex;
		flex: 1;
		overflow: hidden;
	}

	/* Left rail */
	.rail {
		width: 14rem;
		flex-shrink: 0;
		display: flex;
		flex-direction: column;
		border-right: 1px solid rgba(243, 237, 227, 0.08);
		background: var(--color-ink-soft);
	}

	.rail-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 1rem 0.75rem 0.5rem;
		border-bottom: 1px solid rgba(243, 237, 227, 0.06);
	}

	.rail-title {
		margin: 0;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.35);
	}

	.rail-count {
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		color: rgba(243, 237, 227, 0.25);
	}

	.rail-list {
		flex: 1;
		overflow-y: auto;
		padding: 0.25rem 0;
		scrollbar-width: thin;
		scrollbar-color: rgba(243, 237, 227, 0.14) transparent;
	}

	.rail-item {
		display: flex;
		align-items: center;
		padding-right: 0.375rem;
		transition: background 0.15s ease;
	}

	.rail-item:hover {
		background: rgba(243, 237, 227, 0.03);
	}

	.rail-item.selected {
		background: color-mix(in srgb, var(--color-amber) 8%, transparent);
	}

	.rail-select {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		flex: 1;
		min-width: 0;
		padding: 0.5rem 0.75rem;
		border: none;
		background: none;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: rgba(243, 237, 227, 0.6);
		text-align: left;
		cursor: pointer;
		transition: color 0.15s ease;
	}

	.rail-item.selected .rail-select {
		color: var(--color-cream);
	}

	.rail-select:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 55%, transparent);
		outline-offset: -2px;
	}

	.rail-item-index {
		min-width: 1.5rem;
		font-size: 0.625rem;
		color: rgba(243, 237, 227, 0.25);
	}

	.rail-item-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.rail-order {
		display: flex;
		gap: 0.125rem;
		flex-shrink: 0;
		opacity: 0;
		transition: opacity 0.15s ease;
	}

	.rail-item:hover .rail-order,
	.rail-item:focus-within .rail-order,
	.rail-item.selected .rail-order {
		opacity: 1;
	}

	.rail-order-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.375rem;
		height: 1.375rem;
		padding: 0;
		border: none;
		border-radius: 0.25rem;
		background: transparent;
		color: rgba(243, 237, 227, 0.35);
		cursor: pointer;
		transition:
			color 0.15s ease,
			background 0.15s ease;
	}

	.rail-order-btn:hover:not(:disabled) {
		background: rgba(243, 237, 227, 0.06);
		color: var(--color-cream);
	}

	.rail-order-btn:disabled {
		opacity: 0.18;
		cursor: default;
	}

	.rail-empty {
		margin: 0;
		padding: 1.25rem 0.75rem;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		color: rgba(243, 237, 227, 0.25);
		text-align: center;
	}

	/* Canvas area */
	.canvas-area {
		flex: 1;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		min-width: 0;
	}

	.canvas-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.75rem 1rem;
		flex-shrink: 0;
	}

	.bg-control {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.micro-label {
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.28);
	}

	.bg-swatches {
		display: flex;
		gap: 0.5rem;
	}

	.swatch {
		width: 26px;
		height: 26px;
		border-radius: 50%;
		border: 2px solid transparent;
		cursor: pointer;
		outline: none;
		transition:
			border-color 0.2s ease,
			transform 0.2s ease;
	}

	.swatch:hover {
		transform: scale(1.08);
	}

	.swatch.active {
		border-color: var(--color-amber);
	}

	.swatch:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 3px;
	}

	.bg-name {
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.25);
	}

	.canvas-frame {
		flex: 1;
		position: relative;
		overflow: hidden;
		margin: 0 0.75rem 0.75rem;
		border-radius: 1rem;
		border: 1px solid rgba(243, 237, 227, 0.08);
	}

	.canvas-frame :global(.canvas-container) {
		position: absolute !important;
		inset: 0;
		width: 100% !important;
		height: 100% !important;
		z-index: 1;
	}

	.canvas-frame canvas {
		position: absolute;
		inset: 0;
		width: 100% !important;
		height: 100% !important;
	}

	.grid-overlay {
		position: absolute;
		inset: 0;
		z-index: 0;
		pointer-events: none;
		background-image:
			linear-gradient(rgba(243, 237, 227, 0.04) 1px, transparent 1px),
			linear-gradient(90deg, rgba(243, 237, 227, 0.04) 1px, transparent 1px);
		background-size: 40px 40px;
	}

	.canvas-empty {
		position: absolute;
		inset: 0;
		z-index: 3;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 2rem;
		text-align: center;
		pointer-events: none;
	}

	.canvas-empty-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 1.75rem;
		font-weight: 300;
		color: rgba(243, 237, 227, 0.75);
	}

	.canvas-empty-copy {
		margin: 0.5rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: rgba(243, 237, 227, 0.4);
	}

	.canvas-empty-btn {
		width: auto;
		margin: 1.25rem 0 0;
		padding: 0.625rem 1rem;
		pointer-events: auto;
	}

	/* Preview */
	.canvas-area.preview-mode {
		position: fixed;
		inset: 0;
		z-index: 10;
	}

	.canvas-area.preview-mode .canvas-frame {
		margin: 0;
		border: 0;
		border-radius: 0;
	}

	.builder-layout.preview-mode .header {
		background: rgba(14, 13, 22, 0.62);
		backdrop-filter: blur(12px);
		border-bottom-color: transparent;
	}

	/* Inspector */
	.inspector {
		width: 20rem;
		flex-shrink: 0;
		overflow-y: auto;
		border-left: 1px solid rgba(243, 237, 227, 0.08);
		background: var(--color-ink-soft);
		scrollbar-width: thin;
		scrollbar-color: rgba(243, 237, 227, 0.14) transparent;
	}

	.inspector-content {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding: 1.25rem;
	}

	.inspector-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.inspector-title {
		margin: 0;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.15em;
		text-transform: uppercase;
		color: rgba(243, 237, 227, 0.35);
	}

	.inspector-index {
		font-family: var(--font-family-sans);
		font-size: 0.625rem;
		letter-spacing: 0.08em;
		color: rgba(243, 237, 227, 0.22);
	}

	.inspector-empty-state {
		padding: 2.5rem 1.5rem;
		text-align: center;
	}

	.inspector-empty-title {
		margin: 0;
		font-family: var(--font-family-display);
		font-size: 1.125rem;
		font-weight: 300;
		color: rgba(243, 237, 227, 0.5);
	}

	.inspector-empty-copy {
		margin: 0.5rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		line-height: 1.6;
		color: rgba(243, 237, 227, 0.28);
	}

	/* Form fields */
	.field {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	.field-label {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		color: rgba(243, 237, 227, 0.5);
	}

	.field-value {
		font-size: 0.6875rem;
		color: rgba(243, 237, 227, 0.3);
	}

	.field-error {
		margin: 0.125rem 0 0;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		line-height: 1.5;
		color: var(--color-rose);
	}

	.text-input {
		padding: 0.5rem 0.75rem;
		border: 1px solid rgba(243, 237, 227, 0.1);
		border-radius: 0.75rem;
		background: rgba(243, 237, 227, 0.03);
		font-family: var(--font-family-sans);
		font-size: 0.8125rem;
		color: var(--color-cream);
		outline: none;
		transition:
			border-color 0.2s ease,
			background 0.2s ease;
	}

	.text-input:focus {
		border-color: color-mix(in srgb, var(--color-amber) 60%, transparent);
		background: rgba(243, 237, 227, 0.045);
	}

	.textarea {
		min-height: 96px;
		line-height: 1.55;
		resize: vertical;
	}

	.upload-btn {
		width: 100%;
		padding: 0.5rem 0.75rem;
		border: 1px solid rgba(243, 237, 227, 0.1);
		border-radius: 0.75rem;
		background: rgba(243, 237, 227, 0.03);
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		color: rgba(243, 237, 227, 0.65);
		cursor: pointer;
		transition:
			background 0.2s ease,
			border-color 0.2s ease,
			color 0.2s ease;
	}

	.upload-btn:hover:not(:disabled) {
		background: rgba(243, 237, 227, 0.06);
		border-color: rgba(243, 237, 227, 0.2);
		color: var(--color-cream);
	}

	.upload-btn:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.upload-btn:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 2px;
	}

	.image-preview {
		width: 100%;
		max-height: 140px;
		margin-top: 0.375rem;
		object-fit: contain;
		border-radius: 0.5rem;
		border: 1px solid rgba(243, 237, 227, 0.07);
		background: rgba(14, 13, 22, 0.5);
	}

	.segmented-control {
		display: flex;
		overflow: hidden;
		border: 1px solid rgba(243, 237, 227, 0.1);
		border-radius: 0.75rem;
	}

	.segmented-option {
		flex: 1;
		padding: 0.375rem 0.5rem;
		border: none;
		background: transparent;
		font-family: var(--font-family-sans);
		font-size: 0.6875rem;
		font-weight: 500;
		text-transform: capitalize;
		color: rgba(243, 237, 227, 0.4);
		cursor: pointer;
		transition:
			background 0.15s ease,
			color 0.15s ease;
	}

	.segmented-option:hover {
		color: rgba(243, 237, 227, 0.65);
	}

	.segmented-option.active {
		background: color-mix(in srgb, var(--color-amber) 10%, transparent);
		color: var(--color-amber);
	}

	.segmented-option:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: -2px;
	}

	.range-input {
		width: 100%;
		height: 4px;
		border-radius: 2px;
		background: rgba(243, 237, 227, 0.1);
		outline: none;
		-webkit-appearance: none;
		appearance: none;
	}

	.range-input::-webkit-slider-thumb {
		width: 14px;
		height: 14px;
		border-radius: 50%;
		background: var(--color-amber);
		cursor: pointer;
		-webkit-appearance: none;
		appearance: none;
	}

	.range-input::-moz-range-thumb {
		width: 14px;
		height: 14px;
		border: none;
		border-radius: 50%;
		background: var(--color-amber);
		cursor: pointer;
	}

	.range-input:focus-visible {
		outline: 2px solid color-mix(in srgb, var(--color-amber) 65%, transparent);
		outline-offset: 4px;
	}

	.inspector-footer {
		margin-top: 0.25rem;
		padding-top: 1rem;
		border-top: 1px solid rgba(243, 237, 227, 0.07);
	}

	.delete-question {
		margin: 0 0 0.75rem;
		font-family: var(--font-family-sans);
		font-size: 0.75rem;
		line-height: 1.5;
		color: rgba(243, 237, 227, 0.5);
	}

	.delete-actions {
		display: flex;
		gap: 0.5rem;
	}

	/* Loading / error */
	.state-screen {
		position: fixed;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1.5rem;
		background: var(--color-ink);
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
		justify-content: center;
		flex-wrap: wrap;
		gap: 0.75rem;
		margin-top: 1.75rem;
	}

	@media (max-width: 1100px) {
		.inspector {
			width: 17rem;
		}
	}

	@media (max-width: 900px) {
		.rail {
			width: 12rem;
		}

		.bg-name {
			display: none;
		}
	}

	@media (max-width: 760px) {
		.header {
			padding: 0.625rem 1rem;
		}

		.dirty-indicator {
			display: none;
		}

		.rail,
		.inspector {
			display: none;
		}

		.canvas-frame {
			margin: 0 0.5rem 0.5rem;
		}

		.bg-control .micro-label {
			display: none;
		}

		.state-title {
			font-size: 1.875rem;
		}
	}
</style>
