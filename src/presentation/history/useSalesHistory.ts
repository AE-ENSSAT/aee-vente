import { useCallback, useEffect, useRef, useState } from 'react';
import type { SaleResponseDto } from '@/src/api';
import { ApiError } from '@/src/api/errors';
import {
	type Transaction,
	type TransactionLine,
	type TransactionStatus,
	transactionStore,
} from '@/src/data/transactionStore';
import type { SellGrid } from '@/src/domain/models';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { orderService } from '@/src/services/orders';
import { checkoutMethodOf } from '@/src/services/paymentConfig';

/** Catalogue id → display names, for server sales this device has no record of. */
export type ProductNames = ReadonlyMap<
	string,
	{ productName: string; variantName: string | null }
>;

const UNKNOWN_PRODUCT = 'Article';

/** Index every product and variant of the loaded grids by the id the server prices. */
export function productNamesFromGrids(grids: SellGrid[]): ProductNames {
	const names = new Map<
		string,
		{ productName: string; variantName: string | null }
	>();
	for (const grid of grids) {
		for (const { product } of grid.items) {
			names.set(product.id, {
				productName: product.name,
				variantName: null,
			});
			for (const variant of product.variants ?? []) {
				names.set(variant.id, {
					productName: product.name,
					variantName: variant.name,
				});
			}
		}
	}
	return names;
}

/** Sales the server returned before the catalogue loaded carry the fallback name. */
export function withNames(tx: Transaction, names: ProductNames): Transaction {
	if (
		names.size === 0 ||
		!tx.lines.some((l) => l.productId && names.has(l.productId))
	) {
		return tx;
	}
	return {
		...tx,
		lines: tx.lines.map((line) => {
			const known = line.productId
				? names.get(line.productId)
				: undefined;
			return known && line.productName === UNKNOWN_PRODUCT
				? { ...line, ...known }
				: line;
		}),
	};
}

/**
 * The server's status read with what only the device knows. `cancelled` covers both a card
 * that didn't go through and a refunded sale; only cash can be refunded from the app.
 */
function statusOf(
	sale: SaleResponseDto,
	local: Transaction | undefined,
): TransactionStatus {
	switch (sale.status) {
		case 'completed':
			return 'approved';
		case 'pending':
			// Only this device's record proves the card was charged.
			if (!local || local.status === 'pending') {
				return 'pending';
			}
			return local.status === 'declined' ? 'declined' : 'unconfirmed';
		case 'cancelled':
			if (local) {
				return local.status === 'declined' ? 'declined' : 'refunded';
			}
			return sale.paymentMean === 'CASH' ? 'refunded' : 'declined';
	}
}

function linesOf(
	sale: SaleResponseDto,
	local: Transaction | undefined,
	names: ProductNames | undefined,
): TransactionLine[] {
	if (local?.lines.length) {
		return local.lines;
	}
	return sale.items.map((item) => {
		const known = names?.get(item.productId);
		return {
			productId: item.productId,
			productName: known?.productName ?? UNKNOWN_PRODUCT,
			variantName: known?.variantName ?? null,
			quantity: item.qty,
			unitCents: item.unitPriceCents,
		};
	});
}

/** One server sale with the local record's extras (names, SumUp code) laid over it. */
export function mergeSale(
	sale: SaleResponseDto,
	local: Transaction | undefined,
	tenantId: string | null,
	names?: ProductNames,
): Transaction {
	return {
		id: sale.id,
		timestamp: local?.timestamp ?? Date.parse(sale.createdAt),
		amountCents: sale.totalCents,
		method: checkoutMethodOf(sale.paymentMean),
		status: statusOf(sale, local),
		lines: linesOf(sale, local, names),
		tenantId,
		sumupTransactionId: local?.sumupTransactionId ?? null,
	};
}

/** Keep the local copy in step once the server has settled an unconfirmed sale. Best-effort. */
function syncLocalStatus(
	local: Transaction | undefined,
	merged: Transaction,
): void {
	if (local && local.status !== merged.status) {
		transactionStore
			.update(local.id, { status: merged.status })
			.catch(() => undefined);
	}
}

export interface SalesHistoryState {
	/** Null until the first load ends. Newest first. */
	sales: Transaction[] | null;
	/** French; set when the server couldn't be read (local records are still shown). */
	error: string | null;
	refreshing: boolean;
	refresh: () => void;
	/** Refetch without the pull-to-refresh spinner, e.g. on coming back to the screen. */
	reload: () => void;
}

/**
 * The seller's sales in the selected association: `GET /me/sales` merged by order id with
 * the device's records, so the history survives a reinstall or a change of phone. Declined
 * attempts the server never saw stay listed from the local store.
 */
export function useSalesHistory(names?: ProductNames): SalesHistoryState {
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const [sales, setSales] = useState<Transaction[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [refreshing, setRefreshing] = useState(false);
	const latest = useRef(0);
	const namesRef = useRef(names);
	namesRef.current = names;

	const load = useCallback(async () => {
		const id = ++latest.current;
		const localList = await transactionStore
			.list(tenantId)
			.catch(() => [] as Transaction[]);
		let merged: Transaction[] = localList;
		let failure: string | null = null;
		try {
			const remote = await orderService.mySales();
			const byId = new Map(localList.map((t) => [t.id, t]));
			const fromServer = remote.map((sale) => {
				const local = byId.get(sale.id);
				byId.delete(sale.id);
				const view = mergeSale(sale, local, tenantId, namesRef.current);
				syncLocalStatus(local, view);
				return view;
			});
			merged = [...fromServer, ...byId.values()].sort(
				(a, b) => b.timestamp - a.timestamp,
			);
		} catch (e) {
			failure =
				e instanceof ApiError
					? e.message
					: 'L’historique n’a pas pu être chargé.';
		}
		if (id === latest.current) {
			setSales(merged);
			setError(failure);
			setRefreshing(false);
		}
	}, [tenantId]);

	useEffect(() => {
		setSales(null);
		load();
	}, [load]);

	const refresh = useCallback(() => {
		setRefreshing(true);
		load();
	}, [load]);

	const reload = useCallback(() => {
		load();
	}, [load]);

	return { sales, error, refreshing, refresh, reload };
}

export interface SaleState {
	/** Null while loading, or when the sale is found nowhere (see `error`). */
	sale: Transaction | null;
	loading: boolean;
	error: string | null;
	reload: () => void;
}

/**
 * One sale for the detail / receipt screen: the local record at once, then the server's
 * view over it. A sale only the server knows is still shown, with catalogue names.
 */
export function useSale(id: string, names?: ProductNames): SaleState {
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const [sale, setSale] = useState<Transaction | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const namesRef = useRef(names);
	namesRef.current = names;
	const latest = useRef(0);

	const load = useCallback(async () => {
		const run = ++latest.current;
		const current = () => run === latest.current;
		setLoading(true);
		setError(null);
		const local =
			(await transactionStore.get(id).catch(() => null)) ?? undefined;
		if (local && current()) {
			setSale(local);
		}
		try {
			const remote = await orderService.getSale(id);
			const merged = mergeSale(
				remote,
				local,
				local?.tenantId ?? tenantId,
				namesRef.current,
			);
			syncLocalStatus(local, merged);
			if (current()) {
				setSale(merged);
			}
		} catch (e) {
			// A declined attempt may never have reached the server: the local copy is enough.
			if (current() && !local) {
				setError(
					e instanceof ApiError
						? e.message
						: 'Cette vente n’a pas pu être chargée.',
				);
			}
		} finally {
			if (current()) {
				setLoading(false);
			}
		}
	}, [id, tenantId]);

	useEffect(() => {
		setSale(null);
		load();
	}, [load]);

	return { sale, loading, error, reload: load };
}

/** Only cash comes back to the till: the SDKs can't refund a card. */
export function isRefundable(sale: Transaction): boolean {
	return sale.method === 'cash' && sale.status === 'approved';
}

/**
 * Cancel a cash sale server-side, then mark the local copy. Rejects with an {@link ApiError}
 * — a 403 when the seller lacks `canCancelSale` — for the caller to show.
 */
export async function refundSale(
	sale: Transaction,
	reason?: string,
): Promise<void> {
	if (!isRefundable(sale)) {
		throw new ApiError(
			'Seules les ventes en espèces peuvent être annulées depuis l’application.',
			null,
		);
	}
	await orderService.refund(sale.id, reason);
	await transactionStore.markRefunded(sale.id).catch(() => false);
}
