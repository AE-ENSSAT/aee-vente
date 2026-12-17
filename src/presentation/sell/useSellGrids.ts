import {
	useCallback,
	useEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { isUnreachableError } from '@/src/api/errors';
import { sellGridRepository } from '@/src/data/repositories';
import type { SellGrid } from '@/src/domain/models';
import { useAuth } from '@/src/presentation/auth/AuthContext';

export interface SellGridsState {
	grids: SellGrid[];
	/** A load with nothing to show yet — first render, or a tenant switch. */
	loading: boolean;
	/**
	 * The last load's failure. With grids on screen it came from a pull-to-refresh, and the
	 * till keeps selling on what it has.
	 */
	error: string | null;
	/** The failure was the network or a 5xx: retrying is the fix, not a support call. */
	unreachable: boolean;
	/** True while a pull-to-refresh or a retry runs; the current grids stay on screen. */
	refreshing: boolean;
	/** Re-read the catalogue — pull down, or "Réessayer" after a failed load. */
	refresh: () => void;
	/** Acknowledge a failed refresh without retrying it. */
	dismissError: () => void;
}

type LoadState = Omit<SellGridsState, 'refresh' | 'dismissError'>;

const LOADING: LoadState = {
	grids: [],
	loading: true,
	error: null,
	unreachable: false,
	refreshing: false,
};

// The sell screen's last successful load, so other screens can name products without a
// catalogue fetch of their own.
let loaded: { tenantId: string | null; grids: SellGrid[] } | null = null;
const listeners = new Set<() => void>();
const NO_GRIDS: SellGrid[] = [];

function publishLoaded(tenantId: string | null, grids: SellGrid[]): void {
	loaded = { tenantId, grids };
	for (const listener of listeners) {
		listener();
	}
}

function subscribeLoaded(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The grids {@link useSellGrids} last loaded for the selected tenant; empty until then. */
export function useLoadedSellGrids(): SellGrid[] {
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const snapshot = useSyncExternalStore(subscribeLoaded, () => loaded);
	return snapshot?.tenantId === tenantId ? snapshot.grids : NO_GRIDS;
}

/**
 * Loads sell grids from the {@link sellGridRepository}, which the component never sees past.
 * Keyed on the tenant: each association has its own catalogue.
 */
export function useSellGrids(): SellGridsState {
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const [state, setState] = useState<LoadState>(LOADING);
	const tenantRef = useRef(tenantId);
	tenantRef.current = tenantId;
	// Stamps each request so only the newest may write: a tenant switch landing mid-refresh
	// must not be overwritten by the older answer.
	const latest = useRef(0);

	const load = useCallback((mode: 'initial' | 'refresh') => {
		const id = ++latest.current;
		// Back to a loading state on a tenant switch, so the outgoing catalogue can't be
		// tapped while the new one is on its way.
		setState((prev) =>
			mode === 'refresh' ? { ...prev, refreshing: true } : LOADING,
		);
		sellGridRepository
			.getSellGrids()
			.then((grids) => {
				if (id === latest.current) {
					publishLoaded(tenantRef.current, grids);
					setState({
						grids,
						loading: false,
						error: null,
						unreachable: false,
						refreshing: false,
					});
				}
			})
			.catch((error) => {
				if (id !== latest.current) {
					return;
				}
				const message =
					error instanceof Error ? error.message : String(error);
				setState((prev) => ({
					grids: mode === 'refresh' ? prev.grids : [],
					loading: false,
					error: message,
					unreachable: isUnreachableError(error),
					refreshing: false,
				}));
			});
	}, []);

	// `tenantId` is a refetch key, not a value the effect reads: the repository takes the
	// tenant from the API session.
	// biome-ignore lint/correctness/useExhaustiveDependencies: deliberate refetch key
	useEffect(() => {
		load('initial');
	}, [load, tenantId]);

	const refresh = useCallback(() => load('refresh'), [load]);
	const dismissError = useCallback(
		() => setState((prev) => ({ ...prev, error: null })),
		[],
	);

	return { ...state, refresh, dismissError };
}
