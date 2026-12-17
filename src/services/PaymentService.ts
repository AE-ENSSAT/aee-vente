import type {
	PaymentMethod,
	PaymentResult,
	TapToPayAvailability,
} from '@/modules/sumup-tap-to-pay-sdk-react-native';

export type { PaymentMethod, PaymentResult, TapToPayAvailability };

/** Card methods plus cash. A cash sale takes no card, so it never reaches this service. */
export type CheckoutMethod = PaymentMethod | 'cash';

/** Where a card payment is before the SDK's own screen shows: logging in, then charging. */
export type PayStage = 'connecting' | 'paying';

/** A failure whose message is already written for the seller (French, says what to do). */
export class PaymentSetupError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'PaymentSetupError';
	}
}

/** Taking a card payment. Screens depend on this, not on the SumUp module. */
export interface PaymentService {
	/** Log in with the tenant's own SumUp key. Idempotent per token; a new one switches account. */
	prepare(accessToken: string): Promise<void>;
	/**
	 * Log out and forget the key, so a cash-only or signed-out tenant can't charge through it.
	 * The logout waits for a charge in flight.
	 */
	release(): Promise<void>;
	/** `onStage` reports `connecting` only when a login is still outstanding. */
	pay(
		method: PaymentMethod,
		amountCents: number,
		onStage?: (stage: PayStage) => void,
	): Promise<PaymentResult>;
	openReaderSettings(): Promise<void>;
	/** Whether this device and account support Tap to Pay, and whether it is activated. */
	checkTapToPayAvailability(): Promise<TapToPayAvailability>;
	/** iOS only: Apple's activation / T&C sheet, outside a sale. */
	activateTapToPay(): Promise<TapToPayAvailability>;
	/** iOS 18+ merchant education; rejects where unavailable so the caller can fall back. */
	presentTapToPayEducation(): Promise<void>;
}
