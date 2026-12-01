/** Turns anything thrown by the Appwrite SDK into a sentence safe to show. */
export function errorMessage(error: unknown, fallback = 'Something went wrong.'): string {
	if (typeof error === 'string' && error.trim()) return error;
	if (error && typeof error === 'object') {
		const maybe = error as { message?: unknown; response?: { message?: unknown } };
		if (typeof maybe.message === 'string' && maybe.message.trim()) return maybe.message;
		if (typeof maybe.response?.message === 'string' && maybe.response.message.trim()) {
			return maybe.response.message;
		}
	}
	return fallback;
}
