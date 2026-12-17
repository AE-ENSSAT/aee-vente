import { useCallback, useRef, useState } from 'react';
import type { SaleResponseDto } from '@/src/api';
import { ApiError } from '@/src/api/errors';
import {
	type TransactionLine,
	type TransactionStatus,
	transactionStore,
} from '@/src/data/transactionStore';
import type { BasketItem } from '@/src/domain/models';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { linePrice, useBasket } from '@/src/presentation/basket/BasketContext';
import {
	isTapToPayIosTooOld,
	TAP_TO_PAY_UPDATE_IOS_MESSAGE,
} from '@/src/presentation/checkout/tapToPaySupport';
import { hapticError, hapticWarning } from '@/src/presentation/haptics';
import { useSumUp } from '@/src/presentation/sumup/SumUpContext';
import { orderService } from '@/src/services/orders';
import {
	type CheckoutMethod,
	PaymentSetupError,
} from '@/src/services/PaymentService';

/**
 * `preparing`: the order is being opened server-side. `connecting` / `paying`: the card
 * step (SumUp login, then the SDK). `confirming`: reporting the card result to the server.
 */
export type CheckoutStage =
	'preparing' | 'connecting' | 'paying' | 'confirming';

/** What a successful checkout tells the caller — the overlay shows the server's numbers. */
export interface CheckoutSuccess {
	orderId: string;
	method: CheckoutMethod;
	/** The amount actually taken: the server's price, not the basket's. */
	totalCents: number;
	basketTotalCents: number;
	/** The server priced differently (member rate, options, catalogue edit since load). */
	totalDiffers: boolean;
	/** False when the card was charged but the server's confirm didn't land (reconciled later). */
	confirmed: boolean;
	/** Id of the stored local record, or null when it could not be stored. */
	transactionId: string | null;
}

const DECLINED_MESSAGE = 'Paiement non abouti (refusé ou annulé)';

/** One message per rail for what the SDK or native side threw: the raw text is for logs. */
const CARD_FAILURE_MESSAGES: Record<CheckoutMethod, string> = {
	tapToPay:
		'Tap to Pay n’a pas pu démarrer. Réessayez ou encaissez en espèces.',
	bluetoothCardReader:
		'Terminal injoignable. Vérifiez qu’il est allumé et que le Bluetooth est activé, ou encaissez en espèces.',
	cash: 'La vente n’a pas pu être enregistrée. Réessayez.',
};

function orderFailureMessage(error: ApiError): string {
	if (error.isForbidden) {
		return 'Vous n’avez pas les droits de vente dans cette association.';
	}
	if (error.status !== null && error.status >= 500) {
		return 'Vente non enregistrée : le serveur a rencontré une erreur. Réessayez.';
	}
	return `Vente non enregistrée : ${error.message}`;
}

/**
 * A fresh key per attempt: a refused card order is already cancelled server-side, and the
 * API expects the retry under a new one.
 */
function newIdempotencyKey(): string {
	return `pos-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/**
 * Basket lines priced with the server's unit prices. Server items carry only the priced id
 * (the variant's when one was chosen); a line it doesn't list keeps the catalogue price.
 */
function linesFor(
	items: BasketItem[],
	order: SaleResponseDto,
): TransactionLine[] {
	return items.map((item) => {
		const productId = item.variant?.id ?? item.product.id;
		const priced =
			order.items.find((s) => s.productId === productId) ??
			(item.variant
				? undefined
				: order.items.find((s) => s.productId === item.product.id));
		return {
			productId,
			productName: item.product.name,
			variantName: item.variant?.name ?? null,
			quantity: item.quantity,
			unitCents: priced?.unitPriceCents ?? linePrice(item),
		};
	});
}

/**
 * Use-case: sell the current basket.
 *
 * The sale is opened on the server *before* any money is taken, which is what makes the two
 * sides reconcilable: `POST /orders` (cash comes back `completed`, a card mean `pending`),
 * then the card is charged for the **server's** total — the backend prices the cart — and
 * the outcome reported with `/confirm` (carrying SumUp's transaction id) or `/decline`.
 *
 * Attempts are mirrored into {@link transactionStore}, which holds the product names the
 * API's sale items don't carry — declined ones too, so a receipt stays reachable for them
 * (Apple req 5.10). The error stays set until the next attempt or {@link dismissError}.
 */
export function useCheckout(
	onSuccess?: (transactionId: string | null, sale: CheckoutSuccess) => void,
) {
	const { totalCents, items } = useBasket();
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const { pay, payStage } = useSumUp();
	// Which method is charging, so the UI can spin only the pressed button — the others must
	// not look disabled (Apple Tap to Pay req 5.3).
	const [pendingMethod, setPendingMethod] = useState<CheckoutMethod | null>(
		null,
	);
	const [phase, setPhase] = useState<
		'preparing' | 'charging' | 'confirming' | null
	>(null);
	const [error, setError] = useState<string | null>(null);
	// State lags a render behind; two taps in one frame must not open two orders.
	const inFlight = useRef(false);

	const checkout = useCallback(
		async (method: CheckoutMethod): Promise<CheckoutSuccess | null> => {
			if (inFlight.current || totalCents <= 0) {
				return null;
			}
			inFlight.current = true;
			setPendingMethod(method);
			setPhase('preparing');
			setError(null);

			// Best-effort: never fail a payment over the local copy.
			const persist = async (
				order: SaleResponseDto,
				status: TransactionStatus,
				sumupTransactionId: string | null = null,
			): Promise<string | null> => {
				try {
					await transactionStore.add({
						id: order.id,
						amountCents: order.totalCents,
						method,
						status,
						lines: linesFor(items, order),
						tenantId,
						sumupTransactionId,
					});
					return order.id;
				} catch {
					return null;
				}
			};

			const succeed = (
				order: SaleResponseDto,
				transactionId: string | null,
				confirmed: boolean,
			): CheckoutSuccess => {
				const sale: CheckoutSuccess = {
					orderId: order.id,
					method,
					totalCents: order.totalCents,
					basketTotalCents: totalCents,
					totalDiffers: order.totalCents !== totalCents,
					confirmed,
					transactionId,
				};
				onSuccess?.(transactionId, sale);
				return sale;
			};

			// Req 1.4: on an iPhone too old for Tap to Pay, say "update iOS" rather than
			// surface a generic failure. Only for a failed Tap to Pay attempt on such a device.
			const tooOldForTapToPay =
				method === 'tapToPay' && isTapToPayIosTooOld();
			const fail = (message: string, haptic = hapticError) => {
				haptic();
				setError(
					tooOldForTapToPay ? TAP_TO_PAY_UPDATE_IOS_MESSAGE : message,
				);
				return null;
			};

			const finish = () => {
				inFlight.current = false;
				setPendingMethod(null);
				setPhase(null);
			};

			let order: SaleResponseDto;
			try {
				// 1. Open the sale. Cash is settled by this call alone.
				order = await orderService.createOrder(items, method, {
					idempotencyKey: newIdempotencyKey(),
				});
			} catch (e) {
				finish();
				return fail(
					e instanceof ApiError
						? orderFailureMessage(e)
						: CARD_FAILURE_MESSAGES.cash,
				);
			}

			// Settled outside the try, so an error in the caller's `onSuccess` can't turn a paid
			// sale into a failure message.
			let paid: { stored: string | null; confirmed: boolean };
			try {
				if (method === 'cash') {
					paid = {
						stored: await persist(order, 'approved'),
						confirmed: true,
					};
				} else {
					// 2. Charge the card for what the server priced.
					setPhase('charging');
					const result = await pay(method, order.totalCents);

					if (!result.success) {
						// The SDKs report a refusal and a cancel alike, so the wording stays neutral.
						await orderService
							.declineOrder(order.id)
							.catch(() => undefined);
						await persist(order, 'declined');
						return fail(DECLINED_MESSAGE, hapticWarning);
					}

					// 3. Accepted — settle it against SumUp's own transaction id.
					setPhase('confirming');
					const sumupTxId =
						result.sumupTransactionId ?? result.transactionId;
					let confirmed = true;
					try {
						await orderService.confirmOrder(order.id, sumupTxId);
					} catch {
						// The customer has paid, so the sale succeeds here; the order stays pending
						// until `POST /orders/reconcile` matches it against SumUp.
						confirmed = false;
						orderService.reconcile().catch(() => undefined);
					}
					paid = {
						stored: await persist(
							order,
							confirmed ? 'approved' : 'unconfirmed',
							sumupTxId,
						),
						confirmed,
					};
				}
			} catch (e) {
				// The SDK threw before charging: nothing was taken. Close the order and keep a
				// declined record, so the history never counts it as takings.
				if (__DEV__) {
					console.warn('[checkout]', e);
				}
				await orderService
					.declineOrder(order.id)
					.catch(() => undefined);
				await persist(order, 'declined');
				return fail(
					e instanceof PaymentSetupError
						? e.message
						: e instanceof ApiError && e.isNetworkError
							? e.message
							: CARD_FAILURE_MESSAGES[method],
				);
			} finally {
				finish();
			}
			return succeed(order, paid.stored, paid.confirmed);
		},
		[totalCents, items, tenantId, pay, onSuccess],
	);

	const dismissError = useCallback(() => setError(null), []);

	const stage: CheckoutStage | null =
		phase === 'charging' ? (payStage ?? 'paying') : phase;

	return {
		/** Resolves the sale on success, null on failure (see `error`) or an ignored repeat tap. */
		checkout,
		/** A payment is in flight (any method). */
		busy: pendingMethod !== null,
		/** Which method is being charged, or null — so only its button spins. */
		pendingMethod,
		stage,
		error,
		dismissError,
	};
}
