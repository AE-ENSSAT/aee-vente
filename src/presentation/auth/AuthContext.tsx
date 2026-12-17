import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { apiSession, type MeProfileDto, type MyTenantDto } from '@/src/api';
import { ApiError } from '@/src/api/errors';
import { transactionStore } from '@/src/data/transactionStore';
import { accountService } from '@/src/services/account';
import { authService } from '@/src/services/auth';
import type { AuthUser } from '@/src/services/auth/AuthService';
import { paymentService } from '@/src/services/payment';
import { tenantService } from '@/src/services/tenant';

/**
 * `loading` is the start-up resume — never flash the login screen at a signed-in seller.
 * `unreachable`: a token is held (or stored) but the server or Keycloak could not be
 * reached to finish opening the session; {@link AuthContextValue.retryConnection} resumes it.
 */
export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'unreachable';

/** Why the last session ended, so the login screen can say so; null once acknowledged. */
export type SignOutReason = 'expired' | 'manual' | null;

/** The roles the API grants `canSell` to. Its permission matrix isn't exposed per tenant. */
const SELLING_ROLES: MyTenantDto['roles'] = ['admin', 'manager', 'vendeur'];

const UNREACHABLE_MESSAGE =
	'Impossible de joindre le serveur. Vérifiez votre connexion.';

interface AuthContextValue {
	status: AuthStatus;
	/** What went wrong while `status === 'unreachable'`, in French; null otherwise. */
	connectionError: string | null;
	signOutReason: SignOutReason;
	clearSignOutReason: () => void;
	/** Tenants the user belongs to, with their roles in each. */
	tenants: MyTenantDto[];
	/** The tenant every API call is scoped to, or null while one is being chosen. */
	tenant: MyTenantDto | null;
	/** Roles + permissions on {@link tenant}; null until one is selected. */
	profile: MeProfileDto | null;
	/** Real name and email from Keycloak, which the API's profile does not carry. */
	user: AuthUser | null;
	/** Keycloak subject of the signed-in seller. */
	userId: string | null;
	/** True when the API says this user may take payments here (`permissions.canSell`). */
	canSell: boolean;
	/** `permissions.canCancelSale` on the selected tenant — gates refunds. */
	canCancelSale: boolean;
	/**
	 * Whether the membership's roles allow selling, before it is selected (the picker's
	 * "Consultation seule"). Inferred from roles; {@link canSell} is authoritative once chosen.
	 */
	canSellIn: (tenantId: string) => boolean;
	/** Always true after a sign-in; after a restored session, only when nothing was remembered. */
	needsTenantChoice: boolean;
	/**
	 * Resolves false when the user dismissed the IdP page. Rejects with an {@link ApiError}
	 * when Keycloak refused (status stays `signedOut`) or when the session could not be
	 * loaded afterwards (status becomes `unreachable`).
	 */
	signIn: () => Promise<boolean>;
	/**
	 * From `unreachable`: finish opening the session without a new SSO round. Never rejects:
	 * the outcome is the new status.
	 */
	retryConnection: () => Promise<void>;
	signOut: () => Promise<void>;
	selectTenant: (tenantId: string) => Promise<void>;
	/** Join a new association with an invite code, then switch to it. */
	joinTenant: (code: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Owns the signed-in session: the Keycloak token, the tenant being sold for, and what the
 * API says this user may do there. Screens read this instead of touching `apiSession`.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
	const [status, setStatus] = useState<AuthStatus>('loading');
	const [connectionError, setConnectionError] = useState<string | null>(null);
	const [signOutReason, setSignOutReason] = useState<SignOutReason>(null);
	const [tenants, setTenants] = useState<MyTenantDto[]>([]);
	const [tenantId, setTenantId] = useState<string | null>(null);
	const [profile, setProfile] = useState<MeProfileDto | null>(null);
	const [user, setUser] = useState<AuthUser | null>(null);
	const [userId, setUserId] = useState<string | null>(null);
	// Which way in `retryConnection` must finish: a resume keeps the remembered tenant, a
	// fresh sign-in must not.
	const pending = useRef<'resume' | 'signIn' | null>(null);

	const resetSession = useCallback(() => {
		setTenants([]);
		setTenantId(null);
		setProfile(null);
		setUser(null);
		setUserId(null);
		setConnectionError(null);
		pending.current = null;
	}, []);

	/**
	 * Load what depends on the token: the user's tenants, then the profile for whichever
	 * tenant applies. A remembered tenant counts only while the user still belongs to it.
	 *
	 * `preselect` splits the two ways in. A session resumed at start-up settles on the
	 * remembered tenant (or a lone membership), so a seller mid-shift is not interrupted; a
	 * fresh sign-in passes false and always asks, because the POS changes hands.
	 */
	const loadSession = useCallback(async (preselect: boolean) => {
		// Independent lookups — the realm knows the person, the API knows where they sell.
		const [list, who] = await Promise.all([
			accountService.myTenants(),
			authService.fetchUser(),
		]);
		const sub = authService.userId();
		if (sub) {
			// A resumed session is the same seller as the unowned history from before owners
			// were recorded; a fresh sign-in may not be.
			await transactionStore
				.claimForUser(sub, { adoptUnowned: preselect })
				.catch(() => undefined);
		}

		let chosen: string | null = null;
		let chosenProfile: MeProfileDto | null = null;
		if (preselect) {
			const remembered = await tenantService.restore();
			const valid = list.some((t) => t.tenantId === remembered);
			chosen = valid
				? remembered
				: list.length === 1
					? list[0].tenantId
					: null;
			if (chosen !== remembered) {
				await tenantService.select(chosen);
			}
			// The profile is tenant-scoped, so it can only be fetched once one is settled.
			chosenProfile = chosen ? await accountService.profile() : null;
		} else {
			// Drop the stored tenant too: nothing may go out under the previous seller's id.
			await tenantService.select(null);
		}

		setTenants(list);
		setUser(who);
		setUserId(sub);
		setTenantId(chosen);
		setProfile(chosenProfile);
		setConnectionError(null);
		setSignOutReason(null);
		pending.current = null;
		setStatus('signedIn');
	}, []);

	/** Run {@link loadSession}; a failure with the token still alive parks on `unreachable`. */
	const openSession = useCallback(
		async (mode: 'resume' | 'signIn') => {
			try {
				await loadSession(mode === 'resume');
			} catch (error) {
				// A refresh rejected mid-load already ended the session (expiry handler).
				if (!authService.isAuthenticated()) {
					setStatus('signedOut');
					throw error;
				}
				pending.current = mode;
				setConnectionError(
					error instanceof ApiError && error.isUnreachable
						? error.message
						: UNREACHABLE_MESSAGE,
				);
				setStatus('unreachable');
				throw error;
			}
		},
		[loadSession],
	);

	// Resume at start-up; an unrecoverable 401 anywhere falls back to the login screen.
	useEffect(() => {
		let active = true;

		apiSession.setOnSessionExpired(() => {
			if (active) {
				resetSession();
				setSignOutReason('expired');
				setStatus('signedOut');
			}
		});

		(async () => {
			const outcome = await authService.restore();
			if (!active) {
				return;
			}
			if (outcome === 'rejected') {
				setStatus('signedOut');
				return;
			}
			if (outcome === 'unreachable') {
				pending.current = 'resume';
				setConnectionError(UNREACHABLE_MESSAGE);
				setStatus('unreachable');
				return;
			}
			await openSession('resume').catch(() => undefined);
		})();

		return () => {
			active = false;
			apiSession.setOnSessionExpired(null);
		};
	}, [openSession, resetSession]);

	const retryConnection = useCallback(async () => {
		const mode = pending.current;
		if (!mode) {
			return;
		}
		if (!authService.isAuthenticated()) {
			// Keycloak was unreachable at start-up: there is no access token yet.
			const outcome = await authService.restore({ retry: false });
			if (outcome === 'rejected') {
				resetSession();
				setSignOutReason('expired');
				setStatus('signedOut');
				return;
			}
			if (outcome === 'unreachable') {
				setConnectionError(UNREACHABLE_MESSAGE);
				return;
			}
		}
		await openSession(mode).catch(() => undefined);
	}, [openSession, resetSession]);

	const signIn = useCallback(async () => {
		const signedIn = await authService.signIn();
		if (signedIn) {
			// `false`: never inherit an association across a sign-in — always ask.
			await openSession('signIn');
		}
		return signedIn;
	}, [openSession]);

	const signOut = useCallback(async () => {
		paymentService.release().catch(() => undefined);
		await authService.signOut();
		resetSession();
		setSignOutReason('manual');
		setStatus('signedOut');
	}, [resetSession]);

	const clearSignOutReason = useCallback(() => setSignOutReason(null), []);

	const selectTenant = useCallback(async (id: string) => {
		await tenantService.select(id);
		setTenantId(id);
		setProfile(await accountService.profile());
	}, []);

	const joinTenant = useCallback(
		async (code: string) => {
			const { tenantId: joined } = await accountService.joinTenant(code);
			setTenants(await accountService.myTenants());
			await selectTenant(joined);
		},
		[selectTenant],
	);

	const value = useMemo<AuthContextValue>(() => {
		const tenant = tenants.find((t) => t.tenantId === tenantId) ?? null;
		return {
			status,
			connectionError,
			signOutReason,
			clearSignOutReason,
			tenants,
			tenant,
			profile,
			user,
			userId,
			canSell: profile?.permissions.canSell ?? false,
			canCancelSale: profile?.permissions.canCancelSale ?? false,
			canSellIn: (id) =>
				tenants
					.find((t) => t.tenantId === id)
					?.roles.some((role) => SELLING_ROLES.includes(role)) ??
				false,
			needsTenantChoice: status === 'signedIn' && tenantId === null,
			signIn,
			retryConnection,
			signOut,
			selectTenant,
			joinTenant,
		};
	}, [
		status,
		connectionError,
		signOutReason,
		clearSignOutReason,
		tenants,
		tenantId,
		profile,
		user,
		userId,
		signIn,
		retryConnection,
		signOut,
		selectTenant,
		joinTenant,
	]);

	return (
		<AuthContext.Provider value={value}>{children}</AuthContext.Provider>
	);
}

export function useAuth(): AuthContextValue {
	const ctx = useContext(AuthContext);
	if (!ctx) {
		throw new Error('useAuth must be used within an AuthProvider');
	}
	return ctx;
}
