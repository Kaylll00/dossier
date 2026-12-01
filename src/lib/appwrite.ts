import { Account, Client, Databases, Storage } from 'appwrite';
import { PUBLIC_APPWRITE_ENDPOINT, PUBLIC_APPWRITE_PROJECT_ID } from '$env/static/public';

export const client = new Client()
	.setEndpoint(PUBLIC_APPWRITE_ENDPOINT)
	.setProject(PUBLIC_APPWRITE_PROJECT_ID);

export const account = new Account(client);
export const databases = new Databases(client);
export const storage = new Storage(client);

let sessionReady = false;
let pendingSession: Promise<boolean> | null = null;

async function establishSession(): Promise<boolean> {
	try {
		await account.get();
		return true;
	} catch {
		try {
			await account.createAnonymousSession();
			return true;
		} catch (error) {
			// The database call that follows will surface the real error to the UI.
			console.warn('Could not create an anonymous session.', error);
			return false;
		}
	}
}

/**
 * Ensures the browser has an Appwrite session before any database or storage
 * call. Every request awaits the same in-flight promise, so first paint can
 * never race the anonymous session into a 401.
 */
export function ensureSession(): Promise<boolean> {
	if (sessionReady) return Promise.resolve(true);

	if (!pendingSession) {
		pendingSession = establishSession()
			.then((ready) => {
				sessionReady = ready;
				return ready;
			})
			.finally(() => {
				pendingSession = null;
			});
	}

	return pendingSession;
}
