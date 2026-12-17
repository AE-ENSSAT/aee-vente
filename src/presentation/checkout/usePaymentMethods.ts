import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import type { CheckoutMethod } from '@/src/services/PaymentService';
import { paymentConfigService } from '@/src/services/paymentConfig';

/** Every method the app can offer, used as the fail-open default (see below). */
const ALL_METHODS: CheckoutMethod[] = [
	'tapToPay',
	'bluetoothCardReader',
	'cash',
];

/** An empty list means nothing is configured yet — keep the defaults. */
const orAll = (enabled: CheckoutMethod[]) =>
	enabled.length ? enabled : ALL_METHODS;

export interface PaymentMethodsState {
	/** Null only while the very first fetch for this tenant is in flight: show a placeholder. */
	methods: CheckoutMethod[] | null;
	/** The last fetch failed, so `methods` is the fail-open default rather than the tenant's. */
	failed: boolean;
	retry: () => void;
}

/**
 * The rails this tenant has enabled, so a cash-only association shows no card buttons.
 *
 * Starts from the copy `SumUpProvider` already fetched, so the buttons don't reshuffle under
 * the seller's finger. **Fails open**: if the call fails, every method is offered — an order
 * on a disabled rail is refused server-side anyway.
 */
export function usePaymentMethodsState(): PaymentMethodsState {
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const [methods, setMethods] = useState<CheckoutMethod[] | null>(() => {
		const known = paymentConfigService.peekEnabledMethods();
		return known ? orAll(known) : null;
	});
	const [failed, setFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const retry = useCallback(() => setAttempt((n) => n + 1), []);

	// Keyed on the tenant: a switch must not leave the previous association's buttons on the
	// sheet. `paymentConfigService` caches per tenant, so this shares the SumUp session's fetch.
	// biome-ignore lint/correctness/useExhaustiveDependencies: deliberate refetch keys
	useEffect(() => {
		let active = true;
		const known = paymentConfigService.peekEnabledMethods();
		setMethods(known ? orAll(known) : null);
		paymentConfigService
			.enabledMethods()
			.then((enabled) => {
				if (active) {
					setMethods(orAll(enabled));
					setFailed(false);
				}
			})
			.catch(() => {
				if (active) {
					setMethods(ALL_METHODS);
					setFailed(true);
				}
			});
		return () => {
			active = false;
		};
	}, [tenantId, attempt]);

	return { methods, failed, retry };
}

/** {@link usePaymentMethodsState} without the loading state: every method until it is known. */
export function usePaymentMethods(): CheckoutMethod[] {
	return usePaymentMethodsState().methods ?? ALL_METHODS;
}
