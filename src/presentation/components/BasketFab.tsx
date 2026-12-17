import { Ionicons } from '@expo/vector-icons';
import {
	ActivityIndicator,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { formatEuros } from '../money';
import { paymentMethodLabel } from '../paymentMethod';
import {
	COLORS,
	FAB_GAP,
	FAB_SIZE,
	FONT,
	MAX_FONT_SCALE,
	SPACE,
} from '../theme';
import { useBottomSpace } from '../useBottomSpace';
import { TapToPayIcon } from './TapToPayIcon';

interface Props {
	count: number;
	totalCents: number;
	onOpenBasket: () => void;
	/** Straight to the payment page. Omit to hide "Payer" (e.g. a read-only seller). */
	onPay?: () => void;
	/** Charges the basket by Tap to Pay at once, skipping the method choice. Omit to hide. */
	onTapToPay?: () => void;
	/** A Tap to Pay charge started here is in flight. */
	tapToPayBusy?: boolean;
}

function articlesLabel(count: number): string {
	return `${count} article${count > 1 ? 's' : ''}`;
}

/**
 * The floating basket control. Empty, it is a round cart button; with items it widens into
 * a bar with the count and total to announce, a Tap to Pay shortcut (how nearly every sale
 * is paid) and "Payer" for the method choice. Same height either way, so the grid's bottom
 * inset holds.
 */
export function BasketFab({
	count,
	totalCents,
	onOpenBasket,
	onPay,
	onTapToPay,
	tapToPayBusy = false,
}: Props) {
	// Sit above the system bar. Its container is a top-only SafeAreaView, so this component
	// is the sole owner of the bottom inset here.
	const bottom = useBottomSpace(FAB_GAP);

	if (count === 0) {
		return (
			<Pressable
				onPress={onOpenBasket}
				accessibilityRole="button"
				accessibilityLabel="Panier, vide"
				style={({ pressed }) => [
					styles.fab,
					styles.shadow,
					{ bottom },
					pressed && styles.pressed,
				]}
			>
				<Ionicons name="cart" size={28} color={COLORS.onBrand} />
			</Pressable>
		);
	}

	const total = formatEuros(totalCents);
	return (
		<View style={[styles.bar, styles.shadow, { bottom }]}>
			<Pressable
				onPress={onOpenBasket}
				accessibilityRole="button"
				accessibilityLabel={`Panier, ${articlesLabel(count)}, ${total}`}
				accessibilityHint="Ouvre le panier"
				style={({ pressed }) => [
					styles.basket,
					pressed && styles.pressed,
				]}
			>
				<Ionicons name="cart" size={26} color={COLORS.onBrand} />
				<View style={styles.summary}>
					<Text
						style={styles.count}
						numberOfLines={1}
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						{articlesLabel(count)}
					</Text>
					<Text
						style={styles.total}
						numberOfLines={1}
						adjustsFontSizeToFit
						minimumFontScale={0.8}
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						{total}
					</Text>
				</View>
				<Ionicons name="chevron-up" size={18} color={COLORS.onBrand} />
			</Pressable>
			{onTapToPay ? (
				<Pressable
					onPress={onTapToPay}
					disabled={tapToPayBusy}
					hitSlop={SPACE.xs}
					accessibilityRole="button"
					// Symbol only on screen; the full name is spoken.
					accessibilityLabel={`${paymentMethodLabel('tapToPay')}, ${total}`}
					accessibilityState={{ busy: tapToPayBusy }}
					style={({ pressed }) => [
						styles.tapToPay,
						pressed && styles.pressed,
					]}
				>
					{tapToPayBusy ? (
						<ActivityIndicator color={COLORS.onBrand} />
					) : (
						<TapToPayIcon color={COLORS.onBrand} size={30} />
					)}
				</Pressable>
			) : null}
			{onPay ? (
				<Pressable
					onPress={onPay}
					disabled={tapToPayBusy}
					accessibilityRole="button"
					accessibilityLabel={`Payer ${total}`}
					accessibilityHint="Choisir le moyen de paiement"
					accessibilityState={{ disabled: tapToPayBusy }}
					style={({ pressed }) => [
						styles.pay,
						tapToPayBusy && styles.disabled,
						pressed && styles.pressed,
					]}
				>
					<Text
						style={styles.payLabel}
						numberOfLines={1}
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						Payer
					</Text>
					<Ionicons
						name="arrow-forward"
						size={18}
						color={COLORS.brand}
					/>
				</Pressable>
			) : null}
		</View>
	);
}

const PAY_HEIGHT = FAB_SIZE - 2 * SPACE.sm;

const styles = StyleSheet.create({
	fab: {
		position: 'absolute',
		right: 24,
		width: FAB_SIZE,
		height: FAB_SIZE,
		borderRadius: FAB_SIZE / 2,
		backgroundColor: COLORS.brand,
		alignItems: 'center',
		justifyContent: 'center',
	},
	bar: {
		position: 'absolute',
		left: SPACE.lg,
		right: SPACE.lg,
		height: FAB_SIZE,
		borderRadius: FAB_SIZE / 2,
		backgroundColor: COLORS.brand,
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.xs,
		paddingRight: SPACE.sm,
	},
	shadow: {
		elevation: 6,
		shadowColor: COLORS.shadow,
		shadowOpacity: 0.25,
		shadowRadius: 6,
		shadowOffset: { width: 0, height: 3 },
	},
	basket: {
		flex: 1,
		alignSelf: 'stretch',
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.md,
		paddingLeft: SPACE.xl,
		paddingRight: SPACE.md,
		borderTopLeftRadius: FAB_SIZE / 2,
		borderBottomLeftRadius: FAB_SIZE / 2,
	},
	summary: { flex: 1 },
	count: {
		fontSize: 13,
		fontFamily: FONT.regular,
		color: COLORS.onBrand,
	},
	total: { fontSize: 18, fontFamily: FONT.bold, color: COLORS.onBrand },
	// A soft disc rather than a bigger glyph: it reads as a button beside "Payer" without
	// becoming a second white logo.
	tapToPay: {
		width: PAY_HEIGHT,
		height: PAY_HEIGHT,
		borderRadius: PAY_HEIGHT / 2,
		backgroundColor: COLORS.onBrandSoft,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pay: {
		height: PAY_HEIGHT,
		borderRadius: PAY_HEIGHT / 2,
		paddingHorizontal: SPACE.xl,
		backgroundColor: COLORS.surface,
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.sm,
	},
	payLabel: { fontSize: 16, fontFamily: FONT.bold, color: COLORS.brand },
	disabled: { opacity: 0.5 },
	pressed: { opacity: 0.85 },
});
