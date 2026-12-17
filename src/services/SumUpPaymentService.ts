// biome-ignore lint/correctness/useReactNativePlatformComponents: only called behind Platform.OS === 'android' (see requestBluetoothPermissions).
import { PermissionsAndroid, Platform } from 'react-native';
import { SUMUP_AFFILIATE_KEY } from '@/constants/sumup';
import { SumUp } from '@/modules/sumup-tap-to-pay-sdk-react-native';
import {
	type PaymentMethod,
	type PaymentResult,
	type PaymentService,
	PaymentSetupError,
	type PayStage,
	type TapToPayAvailability,
} from './PaymentService';

const BLUETOOTH_DENIED_MESSAGE =
	"Autorisez l'accès Bluetooth à AEE Vente dans les réglages du téléphone pour utiliser le terminal.";

/** Android 12+ requires runtime Bluetooth permissions before using the card reader. */
async function requestBluetoothPermissions(): Promise<boolean> {
	if (Platform.OS !== 'android' || Platform.Version < 31) {
		return true;
	}
	const results = await PermissionsAndroid.requestMultiple([
		PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
		PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
	]);
	return (
		results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] ===
			PermissionsAndroid.RESULTS.GRANTED &&
		results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] ===
			PermissionsAndroid.RESULTS.GRANTED
	);
}

/**
 * {@link PaymentService} over the SumUp module. `prepare()` starts one login that every
 * payment awaits.
 *
 * The access token is the **tenant's** — each association has its own merchant account. The
 * affiliate key still comes from `.env`: it identifies the app, not the merchant.
 */
export class SumUpPaymentService implements PaymentService {
	/** The tenant's key, kept so a login that failed can be retried on the next payment. */
	private token: string | null = null;
	private session: {
		token: string;
		login: Promise<unknown>;
		settled: boolean;
	} | null = null;
	private releasing: Promise<void> | null = null;
	/** SDK charges still running: a logout must never land under one. */
	private charging = new Set<Promise<unknown>>();

	private chargesSettled(): Promise<void> {
		return Promise.all(
			[...this.charging].map((charge) => charge.catch(() => undefined)),
		).then(() => undefined);
	}

	private ensureLoggedIn(): Promise<unknown> {
		if (this.session) {
			return this.session.login;
		}
		if (this.token) {
			// Retry a pre-login that failed (offline at start-up) rather than fail the sale.
			return this.login(this.token);
		}
		// Refusing beats charging through whichever account happened to be logged in last.
		throw new PaymentSetupError(
			'Aucun compte SumUp pour cette association. Vérifiez sa configuration de paiement.',
		);
	}

	private get loginOutstanding(): boolean {
		return !this.session?.settled;
	}

	/** One login per token, shared by every caller; a new token switches account. */
	private login(accessToken: string): Promise<unknown> {
		if (this.session?.token === accessToken) {
			return this.session.login;
		}
		// A different key is a different merchant account, so end the previous session first
		// or the SDK keeps taking money into the association we just left. Best-effort.
		const previous = this.session;
		this.token = accessToken;
		// A logout still running from release() would otherwise end this new session.
		const login = (
			previous
				? this.chargesSettled()
						.then(() => SumUp.logout())
						.catch(() => undefined)
				: (this.releasing ?? Promise.resolve())
		)
			.then(() => SumUp.login(accessToken, SUMUP_AFFILIATE_KEY))
			.then((status) => {
				if (this.session?.login === login) {
					this.session.settled = true;
				}
				return status;
			})
			.catch((error) => {
				if (this.session?.login === login) {
					this.session = null; // let the next call retry
				}
				throw error;
			});
		this.session = { token: accessToken, login, settled: false };
		return login;
	}

	async prepare(accessToken: string): Promise<void> {
		await this.login(accessToken);
	}

	release(): Promise<void> {
		const previous = this.session;
		this.token = null;
		this.session = null;
		if (!previous) {
			return this.releasing ?? Promise.resolve();
		}
		const releasing = previous.login
			.catch(() => undefined)
			.then(() => this.chargesSettled())
			.then(() => SumUp.logout())
			.catch(() => undefined)
			.finally(() => {
				if (this.releasing === releasing) {
					this.releasing = null;
				}
			});
		this.releasing = releasing;
		return releasing;
	}

	async pay(
		method: PaymentMethod,
		amountCents: number,
		onStage?: (stage: PayStage) => void,
	): Promise<PaymentResult> {
		if (this.loginOutstanding) {
			onStage?.('connecting');
		}
		await this.ensureLoggedIn();
		if (
			method === 'bluetoothCardReader' &&
			!(await requestBluetoothPermissions())
		) {
			throw new PaymentSetupError(BLUETOOTH_DENIED_MESSAGE);
		}
		onStage?.('paying');
		const charge = SumUp.pay({
			method,
			amount: amountCents,
			currency: 'EUR',
		});
		this.charging.add(charge);
		try {
			return await charge;
		} finally {
			this.charging.delete(charge);
		}
	}

	async openReaderSettings(): Promise<void> {
		await this.ensureLoggedIn();
		if (!(await requestBluetoothPermissions())) {
			throw new PaymentSetupError(BLUETOOTH_DENIED_MESSAGE);
		}
		await SumUp.openCardReaderSettings();
	}

	async checkTapToPayAvailability(): Promise<TapToPayAvailability> {
		await this.ensureLoggedIn();
		return SumUp.checkTapToPayAvailability();
	}

	async activateTapToPay(): Promise<TapToPayAvailability> {
		if (Platform.OS !== 'ios') {
			throw new PaymentSetupError(
				'Tap to Pay sur iPhone est disponible uniquement sur iOS.',
			);
		}
		await this.ensureLoggedIn();
		return SumUp.activateTapToPay();
	}

	async presentTapToPayEducation(): Promise<void> {
		if (Platform.OS !== 'ios') {
			throw new PaymentSetupError(
				'Tap to Pay sur iPhone est disponible uniquement sur iOS.',
			);
		}
		// Apple's education UI needs only the entitlement, not a SumUp session — so no login.
		await SumUp.presentTapToPayEducation();
	}
}
