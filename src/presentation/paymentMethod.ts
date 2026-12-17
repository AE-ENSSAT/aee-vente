import { Platform } from 'react-native';
import type { CheckoutMethod } from '@/src/services/PaymentService';

/**
 * Human label for a settlement method, shared by the pay buttons, the history and the
 * receipt so they never drift. Tap to Pay takes Apple's exact per-platform wordmark
 * (req 5.4).
 */
export function paymentMethodLabel(method: CheckoutMethod): string {
	switch (method) {
		case 'tapToPay':
			return Platform.OS === 'ios'
				? 'Tap to Pay sur iPhone'
				: 'Tap to Pay sur Android';
		case 'cash':
			return 'Espèces';
		default:
			return 'Terminal de paiement';
	}
}
