import { Ionicons } from '@expo/vector-icons';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
	Platform,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import Animated, {
	LayoutAnimationConfig,
	SlideInLeft,
	SlideInRight,
	SlideOutLeft,
	SlideOutRight,
} from 'react-native-reanimated';
import { useBasket } from '@/src/presentation/basket/BasketContext';
import {
	type CheckoutStage,
	type CheckoutSuccess,
	useCheckout,
} from '@/src/presentation/checkout/useCheckout';
import { usePaymentMethodsState } from '@/src/presentation/checkout/usePaymentMethods';
import { formatEuros } from '@/src/presentation/money';
import { useSumUp } from '@/src/presentation/sumup/SumUpContext';
import type {
	CheckoutMethod,
	PaymentMethod,
} from '@/src/services/PaymentService';
import {
	BOTTOM_GAP,
	COLORS,
	FONT,
	MAX_FONT_SCALE,
	MIN_TOUCH,
	TYPE,
} from '../theme';
import { useBottomSpace } from '../useBottomSpace';
import { BackButton, CloseButton } from './IconButton';
import { PayButtons, stageLabel } from './PayButtons';
import { PrimaryButton } from './PrimaryButton';
import { SheetHeader } from './SheetHeader';
import { TapToPayIcon } from './TapToPayIcon';
import { Toast } from './Toast';

/** A finished sale, plus the cash the seller said they received (null: the exact amount). */
export type PaidSale = CheckoutSuccess & { tenderedCents: number | null };

interface Props {
	visible: boolean;
	onClose: () => void;
	onPaid?: (sale: PaidSale) => void;
	/** Leave the sheets for the Tap to Pay activation screen (iOS). */
	onOpenTapToPay?: () => void;
}

/** Slightly tighter than the app margin, so full-width buttons don't feel boxed in. */
const PAGE_PADDING = 24;

/** The page's two views: pick a method, or confirm a cash sale. */
type Mode = 'methods' | 'cash';

const SLIDE_MS = 220;

const NOTES_CENTS = [500, 1000, 2000, 5000, 10000];
const TENDER_CHIPS = 3;

// Once per app run: the seller who said "plus tard" isn't asked again at every sale.
let activationPromptDismissed = false;

/**
 * The "Paiement" page: a full-screen native sheet whose body is either the method chooser
 * ({@link PayButtons}) or the cash step. It opens from the basket sheet or straight from the
 * FAB's "Payer", so it assumes nothing underneath; SumUp's native UI still lands on top, as
 * it targets the top-most presented view controller.
 *
 * Card methods confirm through SumUp's own UI, so they charge immediately; cash has none,
 * hence the explicit confirm step. Errors from either sit in the pinned header until the
 * next attempt, a dismiss, or the sheet closing.
 */
export function PaymentSheet({
	visible,
	onClose,
	onPaid,
	onOpenTapToPay,
}: Props) {
	const sheet = useRef<TrueSheet>(null);
	const content = useRef<ScrollViewInstance>(null);
	const presented = useRef(false);
	const { totalCents } = useBasket();
	const [tendered, setTendered] = useState<number | null>(null);
	const handleSuccess = useCallback(
		(_id: string | null, sale: CheckoutSuccess) =>
			onPaid?.({
				...sale,
				tenderedCents: sale.method === 'cash' ? tendered : null,
			}),
		[onPaid, tendered],
	);
	const { checkout, busy, pendingMethod, stage, error, dismissError } =
		useCheckout(handleSuccess);
	const {
		methods,
		failed: methodsFailed,
		retry: retryMethods,
	} = usePaymentMethodsState();
	const [mode, setMode] = useState<Mode>('methods');
	const needsActivation = useTapToPayActivationPrompt(
		visible && !!methods?.includes('tapToPay'),
	);
	const [activationHidden, setActivationHidden] = useState(
		activationPromptDismissed,
	);
	// Opts out of true-sheet's auto safe-area, so the last button clears the system bar.
	const bottomPad = useBottomSpace(BOTTOM_GAP);

	// A failed config fetch offers every rail; each opening tries again for the real list.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only on opening
	useEffect(() => {
		if (visible && methodsFailed) {
			retryMethods();
		}
	}, [visible]);

	// Skipping the initial false avoids dismiss()-ing before the native view registers.
	// Mirrors BasketSheet.
	useEffect(() => {
		if (visible && !presented.current) {
			presented.current = true;
			sheet.current?.present();
		} else if (!visible && presented.current) {
			presented.current = false;
			sheet.current?.dismiss();
		}
	}, [visible]);

	// Closed (dragged, ✕, or after a sale): reset off-screen, so reopening never animates.
	const handleDidDismiss = useCallback(() => {
		presented.current = false;
		dismissError();
		setMode('methods');
		setTendered(null);
		onClose();
	}, [onClose, dismissError]);

	const pay = useCallback(
		(method: CheckoutMethod) => {
			checkout(method);
		},
		[checkout],
	);

	const showCash = useCallback(() => {
		dismissError();
		setTendered(null);
		setMode('cash');
	}, [dismissError]);

	const showMethods = useCallback(() => {
		dismissError();
		setMode('methods');
	}, [dismissError]);

	const hideActivation = useCallback(() => {
		activationPromptDismissed = true;
		setActivationHidden(true);
	}, []);

	const inCash = mode === 'cash';

	return (
		<TrueSheet
			ref={sheet}
			detents={[1]}
			insetAdjustment="never"
			grabber
			scrollableRef={content}
			backgroundColor={COLORS.canvas}
			onDidDismiss={handleDidDismiss}
			header={
				<SheetHeader
					title={inCash ? 'Espèces' : 'Paiement'}
					style={styles.header}
					left={
						inCash ? (
							<BackButton
								accessibilityLabel="Retour aux moyens de paiement"
								onPress={showMethods}
								disabled={busy}
							/>
						) : undefined
					}
					right={
						<CloseButton
							accessibilityLabel="Fermer le paiement"
							onPress={onClose}
							disabled={busy}
						/>
					}
				>
					<View style={styles.totalBlock}>
						<Text
							style={styles.totalLabel}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
						>
							Total
						</Text>
						<Text
							style={styles.totalValue}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
							accessibilityLabel={`Total ${formatEuros(totalCents)}`}
						>
							{formatEuros(totalCents)}
						</Text>
					</View>
					<Toast
						message={error}
						onDismiss={dismissError}
						style={styles.error}
					/>
				</SheetHeader>
			}
		>
			<ScrollView
				ref={content}
				contentContainerStyle={[
					styles.content,
					{ paddingBottom: bottomPad },
				]}
				showsVerticalScrollIndicator={false}
			>
				{/* Push/pop the two views horizontally: the cash page slides in from the right
				    (forward), the method list slides back in from the left. Wrapped in
				    LayoutAnimationConfig so the very first render doesn't animate. */}
				<LayoutAnimationConfig skipEntering>
					{inCash ? (
						<Animated.View
							key="cash"
							entering={SlideInRight.duration(SLIDE_MS)}
							exiting={SlideOutRight.duration(SLIDE_MS)}
						>
							<CashConfirm
								total={totalCents}
								tendered={tendered}
								onTender={setTendered}
								busy={busy}
								stage={stage}
								onConfirm={() => pay('cash')}
								onCancel={showMethods}
							/>
						</Animated.View>
					) : (
						<Animated.View
							key="methods"
							entering={SlideInLeft.duration(SLIDE_MS)}
							exiting={SlideOutLeft.duration(SLIDE_MS)}
							style={styles.methods}
						>
							{needsActivation &&
							!activationHidden &&
							onOpenTapToPay ? (
								<ActivationPrompt
									onActivate={onOpenTapToPay}
									onLater={hideActivation}
									disabled={busy}
								/>
							) : null}
							<PayButtons
								enabledMethods={methods}
								pendingMethod={pendingMethod}
								stage={stage}
								onPayCard={(method: PaymentMethod) =>
									pay(method)
								}
								onSelectCash={showCash}
							/>
						</Animated.View>
					)}
				</LayoutAnimationConfig>
			</ScrollView>
		</TrueSheet>
	);
}

/**
 * iOS: whether this iPhone could take Tap to Pay but hasn't been activated, so the first sale
 * at the counter would open Apple's terms flow. Checked each time the sheet opens until known.
 */
function useTapToPayActivationPrompt(active: boolean): boolean {
	const { status, checkTapToPayAvailability } = useSumUp();
	const [needed, setNeeded] = useState(false);
	const checking = active && Platform.OS === 'ios' && status === 'ready';
	// The context hands out a new function on every pay stage; re-checking mid-payment
	// would query the SDK while it is charging.
	const check = useRef(checkTapToPayAvailability);
	check.current = checkTapToPayAvailability;

	useEffect(() => {
		if (!checking) {
			return;
		}
		let live = true;
		check
			.current()
			.then((a) => {
				if (live) {
					setNeeded(a.available && !a.activated);
				}
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	}, [checking]);

	return needed;
}

function ActivationPrompt({
	onActivate,
	onLater,
	disabled,
}: {
	onActivate: () => void;
	onLater: () => void;
	disabled: boolean;
}) {
	return (
		<View style={styles.activation}>
			<View style={styles.activationRow}>
				<TapToPayIcon color={COLORS.brand} size={26} />
				<Text style={styles.activationText}>
					Activez Tap to Pay sur iPhone avant votre première vente :
					les conditions d’Apple s’afficheront sinon au comptoir.
				</Text>
			</View>
			<View style={styles.activationActions}>
				<Pressable
					onPress={onLater}
					style={styles.activationBtn}
					accessibilityRole="button"
					accessibilityLabel="Plus tard"
				>
					<Text style={styles.activationLater}>Plus tard</Text>
				</Pressable>
				<Pressable
					onPress={onActivate}
					disabled={disabled}
					style={[styles.activationBtn, styles.activationGo]}
					accessibilityRole="button"
					accessibilityLabel="Activer Tap to Pay sur iPhone"
					accessibilityState={{ disabled }}
				>
					<Text style={styles.activationGoLabel}>Activer</Text>
				</Pressable>
			</View>
		</View>
	);
}

/** Exact amount, then the next few notes above the total. */
function tenderOptions(total: number): number[] {
	return NOTES_CENTS.filter((note) => note > total).slice(0, TENDER_CHIPS);
}

interface CashConfirmProps {
	total: number;
	/** Null: the customer gave the exact amount. */
	tendered: number | null;
	onTender: (cents: number | null) => void;
	busy: boolean;
	stage: CheckoutStage | null;
	onConfirm: () => void;
	onCancel: () => void;
}

/** No card UI stands in for the seller taking notes, so make them confirm the amount. */
function CashConfirm({
	total,
	tendered,
	onTender,
	busy,
	stage,
	onConfirm,
	onCancel,
}: CashConfirmProps) {
	const change = tendered === null ? 0 : tendered - total;
	const chips: { label: string; value: number | null }[] = [
		{ label: 'Montant exact', value: null },
		...tenderOptions(total).map((note) => ({
			label: formatEuros(note),
			value: note,
		})),
	];

	return (
		<View style={styles.confirm}>
			<Text style={styles.sectionLabel}>Somme reçue</Text>
			<View style={styles.chips} accessibilityRole="radiogroup">
				{chips.map((chip) => {
					const selected = chip.value === tendered;
					return (
						<Pressable
							key={chip.label}
							onPress={() => onTender(chip.value)}
							disabled={busy}
							style={({ pressed }) => [
								styles.chip,
								selected && styles.chipSelected,
								pressed && styles.pressed,
							]}
							accessibilityRole="radio"
							accessibilityLabel={
								chip.value === null
									? `Montant exact, ${formatEuros(total)}`
									: `Reçu ${chip.label}`
							}
							accessibilityState={{ selected, disabled: busy }}
						>
							<Text
								style={[
									styles.chipLabel,
									selected && styles.chipLabelSelected,
								]}
								maxFontSizeMultiplier={MAX_FONT_SCALE}
							>
								{chip.label}
							</Text>
						</Pressable>
					);
				})}
			</View>

			<View
				style={styles.changeCard}
				accessible
				accessibilityLabel={
					change > 0
						? `À rendre : ${formatEuros(change)}`
						: 'Rien à rendre'
				}
				accessibilityLiveRegion="polite"
			>
				<Text style={styles.changeLabel}>À rendre</Text>
				<Text style={styles.changeValue}>{formatEuros(change)}</Text>
			</View>

			<View style={styles.confirmActions}>
				<PrimaryButton
					label={`Confirmer ${formatEuros(total)} en espèces`}
					variant="success"
					loading={busy}
					loadingLabel={stageLabel('cash', stage)}
					onPress={onConfirm}
					icon={
						<Ionicons
							name="checkmark"
							size={20}
							color={COLORS.onBrand}
						/>
					}
				/>
				<PrimaryButton
					label="Annuler"
					variant="tertiary"
					disabled={busy}
					onPress={onCancel}
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	header: { backgroundColor: COLORS.canvas, paddingBottom: 22 },
	totalBlock: { alignItems: 'center', gap: 6, paddingTop: 20 },
	totalLabel: {
		...TYPE.bodyBold,
		color: COLORS.inkSubtle,
		textTransform: 'uppercase',
		letterSpacing: 0.6,
	},
	totalValue: TYPE.amountLarge,
	error: { marginTop: 16 },
	content: {
		paddingHorizontal: PAGE_PADDING,
		paddingTop: 28,
	},
	methods: { gap: 16 },
	activation: {
		gap: 12,
		padding: 14,
		borderRadius: 14,
		backgroundColor: COLORS.brandSoft,
	},
	activationRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
	activationText: { ...TYPE.secondary, flex: 1, color: COLORS.ink },
	activationActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		gap: 8,
	},
	activationBtn: {
		minHeight: MIN_TOUCH,
		minWidth: 64,
		paddingHorizontal: 16,
		borderRadius: 10,
		alignItems: 'center',
		justifyContent: 'center',
	},
	activationLater: { ...TYPE.bodyBold, color: COLORS.brand },
	activationGo: { backgroundColor: COLORS.brand },
	activationGoLabel: { ...TYPE.bodyBold, color: COLORS.onBrand },
	confirm: { gap: 16 },
	sectionLabel: {
		...TYPE.caption,
		fontFamily: FONT.bold,
		textTransform: 'uppercase',
		letterSpacing: 0.6,
	},
	chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	chip: {
		minHeight: MIN_TOUCH,
		paddingHorizontal: 16,
		borderRadius: 22,
		borderWidth: 1,
		borderColor: COLORS.border,
		backgroundColor: COLORS.surface,
		alignItems: 'center',
		justifyContent: 'center',
	},
	chipSelected: {
		backgroundColor: COLORS.successSoft,
		borderColor: COLORS.success,
	},
	chipLabel: TYPE.bodyBold,
	chipLabelSelected: { color: COLORS.successInk },
	pressed: { opacity: 0.85 },
	changeCard: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: 12,
		paddingHorizontal: 18,
		paddingVertical: 16,
		borderRadius: 14,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
	},
	changeLabel: TYPE.headline,
	changeValue: { ...TYPE.amountLarge, fontSize: 34 },
	confirmActions: { gap: 10, paddingTop: 4 },
});
