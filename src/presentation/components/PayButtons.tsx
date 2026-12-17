import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
	ActivityIndicator,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import type { CheckoutStage } from '@/src/presentation/checkout/useCheckout';
import { paymentMethodLabel } from '@/src/presentation/paymentMethod';
import { useSumUp } from '@/src/presentation/sumup/SumUpContext';
import type {
	CheckoutMethod,
	PaymentMethod,
} from '@/src/services/PaymentService';
import { COLORS, FONT, MAX_FONT_SCALE, MIN_TOUCH, TYPE } from '../theme';
import { PrimaryButton } from './PrimaryButton';
import { TapToPayIcon } from './TapToPayIcon';
import { Toast } from './Toast';

/** After this long on a card attempt, suggest what to check. */
const SLOW_HINT_MS = 8000;

/** What the pressed card button says while it works, instead of a bare spinner. */
export function stageLabel(
	method: CheckoutMethod,
	stage: CheckoutStage | null,
): string | undefined {
	switch (stage) {
		case 'preparing':
			return 'Enregistrement de la vente…';
		case 'connecting':
			return method === 'tapToPay'
				? 'Préparation de Tap to Pay…'
				: 'Connexion au terminal…';
		case 'paying':
			return 'Paiement en cours…';
		case 'confirming':
			return 'Validation…';
		default:
			return undefined;
	}
}

const SLOW_HINTS: Record<PaymentMethod, string> = {
	tapToPay:
		'La première préparation de Tap to Pay peut prendre quelques secondes.',
	bluetoothCardReader:
		'Vérifiez que le terminal est allumé, chargé et à proximité.',
};

interface Props {
	/** Null while the tenant's rails are first loading: placeholders hold their place. */
	enabledMethods: CheckoutMethod[] | null;
	/** Only that button spins, so the others never look disabled (Apple req 5.3). */
	pendingMethod: CheckoutMethod | null;
	stage: CheckoutStage | null;
	/** Charge a card method now — the SumUp native UI is its own confirmation. */
	onPayCard: (method: PaymentMethod) => void;
	/** Choose cash — hands off to the confirmation step (cash has no card UI to confirm it). */
	onSelectCash: () => void;
}

/**
 * The method chooser on the {@link PaymentSheet}: card methods and cash as equal full-width
 * choices, the SumUp session's state when it isn't ready, then the card-reader settings
 * demoted to a link, since it isn't a way to pay.
 */
export function PayButtons({
	enabledMethods,
	pendingMethod,
	stage,
	onPayCard,
	onSelectCash,
}: Props) {
	const busy = pendingMethod !== null;
	const { openReaderSettings, status, statusMessage, retry } = useSumUp();
	const [settingsError, setSettingsError] = useState<string | null>(null);
	const [slow, setSlow] = useState(false);

	useEffect(() => {
		setSlow(false);
		if (pendingMethod === null || pendingMethod === 'cash') {
			return;
		}
		const timer = setTimeout(() => setSlow(true), SLOW_HINT_MS);
		return () => clearTimeout(timer);
	}, [pendingMethod]);

	const openSettings = async () => {
		setSettingsError(null);
		try {
			await openReaderSettings();
		} catch (e) {
			setSettingsError(e instanceof Error ? e.message : String(e));
		}
	};

	if (enabledMethods === null) {
		return (
			<View
				style={styles.methods}
				accessible
				accessibilityLabel="Chargement des moyens de paiement"
			>
				<View style={styles.skeleton} />
				<View style={styles.skeleton} />
			</View>
		);
	}

	const offersCard =
		enabledMethods.includes('tapToPay') ||
		enabledMethods.includes('bluetoothCardReader');
	// No merchant account: a card attempt could only fail, so don't offer one.
	const cardOffered = offersCard && status !== 'unavailable';

	return (
		<View style={styles.container}>
			{offersCard ? (
				<SumUpStatusChip
					status={status}
					message={statusMessage}
					onRetry={retry}
				/>
			) : null}
			<View style={styles.methods}>
				{cardOffered && enabledMethods.includes('tapToPay') && (
					<PrimaryButton
						label={paymentMethodLabel('tapToPay')}
						variant="primary"
						loading={pendingMethod === 'tapToPay'}
						loadingLabel={stageLabel('tapToPay', stage)}
						onPress={() => onPayCard('tapToPay')}
						icon={<TapToPayIcon color={COLORS.onBrand} size={22} />}
					/>
				)}
				{cardOffered &&
					enabledMethods.includes('bluetoothCardReader') && (
						<PrimaryButton
							label={paymentMethodLabel('bluetoothCardReader')}
							variant="secondary"
							loading={pendingMethod === 'bluetoothCardReader'}
							loadingLabel={stageLabel(
								'bluetoothCardReader',
								stage,
							)}
							onPress={() => onPayCard('bluetoothCardReader')}
							icon={
								<Ionicons
									name="bluetooth-outline"
									size={20}
									color={COLORS.onBrand}
								/>
							}
						/>
					)}
				{enabledMethods.includes('cash') && (
					<PrimaryButton
						label={paymentMethodLabel('cash')}
						variant="success"
						disabled={busy}
						onPress={onSelectCash}
						icon={
							<Ionicons
								name="cash-outline"
								size={20}
								color={COLORS.onBrand}
							/>
						}
					/>
				)}
			</View>
			{slow && pendingMethod && pendingMethod !== 'cash' ? (
				<Text
					style={styles.hint}
					accessibilityLiveRegion="polite"
					maxFontSizeMultiplier={MAX_FONT_SCALE}
				>
					{SLOW_HINTS[pendingMethod]}
				</Text>
			) : null}
			<Toast
				message={settingsError}
				onDismiss={() => setSettingsError(null)}
			/>
			{cardOffered && enabledMethods.includes('bluetoothCardReader') && (
				<Pressable
					onPress={openSettings}
					disabled={busy}
					style={({ pressed }) => [
						styles.settingsLink,
						pressed && styles.settingsLinkPressed,
						busy && styles.settingsLinkDisabled,
					]}
					accessibilityRole="button"
					accessibilityLabel="Réglages du terminal de paiement"
					accessibilityState={{ disabled: busy }}
				>
					<Ionicons
						name="settings-outline"
						size={16}
						color={COLORS.inkSubtle}
					/>
					<Text style={styles.settingsLinkLabel}>
						Réglages du terminal de paiement
					</Text>
				</Pressable>
			)}
		</View>
	);
}

interface ChipProps {
	status: ReturnType<typeof useSumUp>['status'];
	message: string | null;
	onRetry: () => void;
}

/** Card payments' readiness, shown only when it is not simply "ready". */
function SumUpStatusChip({ status, message, onRetry }: ChipProps) {
	if (status === 'ready' || status === 'idle') {
		return null;
	}
	const connecting = status === 'connecting';
	const text = connecting
		? 'Paiement par carte : connexion…'
		: status === 'unavailable'
			? 'Paiement par carte non configuré pour cette association.'
			: (message ?? 'Paiement par carte indisponible.');
	return (
		<View
			style={[styles.chip, !connecting && styles.chipWarn]}
			accessibilityLiveRegion="polite"
		>
			{connecting ? (
				<ActivityIndicator size="small" color={COLORS.inkMuted} />
			) : (
				<Ionicons
					name="alert-circle-outline"
					size={18}
					color={COLORS.danger}
				/>
			)}
			<Text
				style={[styles.chipText, !connecting && styles.chipTextWarn]}
				maxFontSizeMultiplier={MAX_FONT_SCALE}
			>
				{text}
			</Text>
			{connecting ? null : (
				<Pressable
					onPress={onRetry}
					hitSlop={8}
					style={({ pressed }) => [
						styles.chipRetry,
						pressed && styles.settingsLinkPressed,
					]}
					accessibilityRole="button"
					accessibilityLabel="Réessayer la connexion SumUp"
				>
					<Text
						style={styles.chipRetryLabel}
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						Réessayer
					</Text>
				</Pressable>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: { gap: 16 },
	methods: { gap: 10 },
	skeleton: {
		minHeight: 56,
		borderRadius: 14,
		backgroundColor: COLORS.border,
	},
	hint: { ...TYPE.secondary, textAlign: 'center' },
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		minHeight: MIN_TOUCH,
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderRadius: 12,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
	},
	chipWarn: {
		backgroundColor: COLORS.dangerSoft,
		borderColor: COLORS.dangerSoft,
	},
	chipText: { ...TYPE.secondary, flex: 1 },
	chipTextWarn: { color: COLORS.danger, fontFamily: FONT.bold },
	chipRetry: {
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
		borderWidth: 1,
		borderColor: COLORS.danger,
	},
	chipRetryLabel: {
		...TYPE.secondary,
		color: COLORS.danger,
		fontFamily: FONT.bold,
	},
	settingsLink: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 6,
		minHeight: MIN_TOUCH,
	},
	settingsLinkPressed: { opacity: 0.6 },
	settingsLinkDisabled: { opacity: 0.4 },
	settingsLinkLabel: {
		...TYPE.caption,
		textDecorationLine: 'underline',
	},
});
