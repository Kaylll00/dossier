import { databases, ensureSession } from '$lib/appwrite';
import { PUBLIC_APPWRITE_DATABASE_ID, PUBLIC_APPWRITE_ROOMS_TABLE_ID } from '$env/static/public';
import type { Room } from '$lib/types';
import { Query } from 'appwrite';

export async function listRooms(): Promise<Room[]> {
	await ensureSession();
	const res = await databases.listDocuments<Room>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_ROOMS_TABLE_ID,
		[Query.orderAsc('order')]
	);
	return res.documents;
}

export async function getRoom(roomId: string): Promise<Room> {
	await ensureSession();
	return databases.getDocument<Room>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_ROOMS_TABLE_ID,
		roomId
	);
}

export async function createRoom(name: string, background: string): Promise<Room> {
	const rooms = await listRooms();
	const nextOrder = rooms.reduce((highest, room) => Math.max(highest, room.order ?? 0), -1) + 1;
	return databases.createDocument<Room>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_ROOMS_TABLE_ID,
		'unique()',
		{ name, background, order: nextOrder }
	);
}

export async function updateRoom(roomId: string, data: Partial<Room>): Promise<Room> {
	await ensureSession();
	return databases.updateDocument<Room>(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_ROOMS_TABLE_ID,
		roomId,
		data
	);
}

export async function deleteRoom(roomId: string): Promise<void> {
	await ensureSession();
	await databases.deleteDocument(
		PUBLIC_APPWRITE_DATABASE_ID,
		PUBLIC_APPWRITE_ROOMS_TABLE_ID,
		roomId
	);
}
