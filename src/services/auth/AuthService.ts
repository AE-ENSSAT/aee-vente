/** The signed-in person as Keycloak describes them — the API carries only a `username`. */
export interface AuthUser {
	name: string | null;
	givenName: string | null;
	familyName: string | null;
	email: string | null;
	username: string | null;
}

/**
 * How a start-up resume ended. `rejected` also covers "nothing stored"; `unreachable` keeps
 * the stored refresh token, so a later retry can still resume.
 */
export type RestoreOutcome = 'ok' | 'rejected' | 'unreachable';

/** Establishes the identity the API trusts: it has no login of its own, only Keycloak JWTs. */
export interface AuthService {
	/**
	 * Resume the session persisted on the last run. `retry: false` makes a single attempt,
	 * for a seller pressing "Réessayer" who is waiting on the answer.
	 */
	restore(options?: { retry?: boolean }): Promise<RestoreOutcome>;

	/** `false` when the user dismissed the IdP page; rejects if the exchange failed. */
	signIn(): Promise<boolean>;

	/** End the session locally and at the identity provider. Always resolves. */
	signOut(): Promise<void>;

	isAuthenticated(): boolean;

	/** The Keycloak subject of the current token, or null when signed out. */
	userId(): string | null;

	/** Display-only: null when unavailable, so callers fall back to the username. */
	fetchUser(): Promise<AuthUser | null>;
}
