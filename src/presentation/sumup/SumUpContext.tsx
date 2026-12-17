import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from 'react';
import { ApiError } from '@/src/api/errors';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import type {
	PaymentMethod,
	PaymentResult,
	PayStage,
	TapToPayAvailability,
} from '@/src/services/PaymentService';
import { paymentService } from '@/src/services/payment';
import {
	paymentConfigService,
	sumupApiKeyOf,
} from '@/src/services/paymentConfig';

/**
 * - `idle`: no association selected.
 * - `connecting`: fetching the tenant's key and logging in to SumUp.
 * - `ready`: card payments can start.
 * - `unavailable`: the association has no SumUp account — cash only.
 * - `error`: the login failed; {@link SumUpContextValue.statusMessage} says why.
 */
export type SumUpStatus =
	'idle' | 'connecting' | 'ready' | 'unavailable' | 'error';

export type { PayStage };

const LOGIN_FAILED_MESSAGE =
	'Connexion SumUp impossible. Réessayez ou encaissez en espèces.';

interface SumUpContextValue {
	status: SumUpStatus;
	/** French, set only when `status === 'error'`. */
	statusMessage: string | null;
	/** True once the login attempt has settled, whatever its outcome. */
	ready: boolean;
	/** Re-run the tenant's SumUp login (after `error`). */
	retry: () => void;
	/** Stage of the card payment in flight, or null — for "Connexion au terminal…". */
	payStage: PayStage | null;
	pay: (method: PaymentMethod, amountCents: number) => Promise<PaymentResult>;
	openReaderSettings: () => Promise<void>;
	/** Read whether Tap to Pay is supported here and already activated, without any UI. */
	checkTapToPayAvailability: () => Promise<TapToPayAvailability>;
	/** Enable Tap to Pay outside a sale (Apple activation / T&C sheet). iOS only. */
	activateTapToPay: () => Promise<TapToPayAvailability>;
	/** Present Apple's Tap to Pay merchant education (iOS 18+). iOS only. */
	presentTapToPayEducation: () => Promise<void>;
}

const SumUpContext = createContext<SumUpContextValue | null>(null);

/**
 * Owns the SumUp session: logs in once an association is selected, and exposes the payment
 * actions. Keyed on the tenant, because the merchant account is the tenant's — switching
 * association logs the device into the other account.
 */
export function SumUpProvider({ children }: { children: ReactNode }) {
	const { tenant } = useAuth();
	const tenantId = tenant?.tenantId ?? null;
	const [status, setStatus] = useState<SumUpStatus>('idle');
	const [statusMessage, setStatusMessage] = useState<string | null>(null);
	const [attempt, setAttempt] = useState(0);
	const [payStage, setPayStage] = useState<PayStage | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is the retry trigger
	useEffect(() => {
		setStatusMessage(null);
		// No release here: the tenant is also null for a moment on every sign-in, and a
		// logout would force a full SumUp login again (Android's card-reader flash). Sign-out
		// releases; a different association's key switches account in `prepare`.
		if (!tenantId) {
			setStatus('idle');
			return;
		}
		setStatus('connecting');
		let active = true;
		paymentConfigService
			.list()
			.then(async (config) => {
				const key = sumupApiKeyOf(config);
				if (!key) {
					await paymentService.release();
					return 'unavailable' as const;
				}
				await paymentService.prepare(key);
				return 'ready' as const;
			})
			.then((next) => {
				if (active) {
					setStatus(next);
				}
			})
			.catch((error) => {
				if (!active) {
					return;
				}
				setStatus('error');
				setStatusMessage(
					error instanceof ApiError && error.isUnreachable
						? error.message
						: LOGIN_FAILED_MESSAGE,
				);
			});
		return () => {
			active = false;
		};
	}, [tenantId, attempt]);

	const retry = useCallback(() => setAttempt((n) => n + 1), []);

	const pay = useCallback(
		async (method: PaymentMethod, amountCents: number) => {
			try {
				const result = await paymentService.pay(
					method,
					amountCents,
					setPayStage,
				);
				// pay() logs in again on its own; a sale that got through proves it worked.
				setStatus((s) => (s === 'error' ? 'ready' : s));
				setStatusMessage(null);
				return result;
			} finally {
				setPayStage(null);
			}
		},
		[],
	);

	const value = useMemo<SumUpContextValue>(
		() => ({
			status,
			statusMessage,
			ready: status !== 'idle' && status !== 'connecting',
			retry,
			payStage,
			pay,
			openReaderSettings: () => paymentService.openReaderSettings(),
			checkTapToPayAvailability: () =>
				paymentService.checkTapToPayAvailability(),
			activateTapToPay: () => paymentService.activateTapToPay(),
			presentTapToPayEducation: () =>
				paymentService.presentTapToPayEducation(),
		}),
		[status, statusMessage, retry, payStage, pay],
	);

	return (
		<SumUpContext.Provider value={value}>{children}</SumUpContext.Provider>
	);
}

export function useSumUp(): SumUpContextValue {
	const ctx = useContext(SumUpContext);
	if (!ctx) {
		throw new Error('useSumUp must be used within a SumUpProvider');
	}
	return ctx;
}
