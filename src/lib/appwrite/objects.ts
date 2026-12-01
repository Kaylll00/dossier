import { databases, ensureSession } from '$lib/appwrite';
import { PUBLIC_APPWRITE_DATABASE_ID, PUBLIC_APPWRITE_OBJECTS_TABLE_ID } from '$env/static/public';
import type { RoomObject, ContentType, DepthLayer } from '$lib/types';
import { Query } from 'appwrite';

export async function listObjects(roomId: string): Promise<RoomObject[]> {
	await ensureSession();
	const res = await databases.listDocuments<RoomObject>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_OBJECTS_TABLE_ID,
		[Query.equal('roomId', roomId), Query.orderAsc('order')]
	);
	return res.documents;
}

export async function getObject(objectId: string): Promise<RoomObject> {
	await ensureSession();
	return databases.getDocument<RoomObject>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_OBJECTS_TABLE_ID,
		objectId
	);
}

export async function createObject(data: {
	roomId: string;
	imageUrl: string;
	label: string;
	contentType: ContentType;
	content: string;
	positionX: number;
	positionY: number;
	depth: DepthLayer;
	scale: number;
}): Promise<RoomObject> {
	const objects = await listObjects(data.roomId);
	const nextOrder = objects.reduce((highest, object) => Math.max(highest, object.order ?? 0), -1) + 1;
	return databases.createDocument<RoomObject>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_OBJECTS_TABLE_ID,
		'unique()',
		{ ...data, order: nextOrder }
	);
}

export async function updateObject(
	objectId: string,
	data: Partial<RoomObject>
): Promise<RoomObject> {
	await ensureSession();
	return databases.updateDocument<RoomObject>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_OBJECTS_TABLE_ID,
		objectId,
		data
	);
}

export async function deleteObject(objectId: string): Promise<void> {
	await ensureSession();
	await databases.deleteDocument(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_OBJECTS_TABLE_ID,
		objectId
	);
}
