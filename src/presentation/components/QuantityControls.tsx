import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hapticAdd } from '../haptics';
import { COLORS, MAX_FONT_SCALE, MIN_TOUCH, TYPE } from '../theme';

interface Props {
	quantity: number;
	onIncrement: () => void;
	onDecrement: () => void;
	/** Takes the whole line out, whatever its quantity. */
	onRemove: () => void;
	/** Names the line for screen readers: "Ajouter 1 Café". */
	itemName?: string;
}

const STEP = 38;
const SLOP = Math.ceil((MIN_TOUCH - STEP) / 2);

/**
 * The "🗑 | − n +" pill used wherever a basket line's quantity is edited. The trash is a
 * segment of its own, so clearing a line of 10 is one tap, and the pill never changes width.
 */
export function QuantityControls({
	quantity,
	onIncrement,
	onDecrement,
	onRemove,
	itemName,
}: Props) {
	const empty = quantity === 0;
	const subject = itemName ? ` ${itemName}` : '';

	return (
		<View style={styles.pill}>
			<Pressable
				onPress={onRemove}
				disabled={empty}
				hitSlop={{ top: SLOP, bottom: SLOP, left: SLOP }}
				style={({ pressed }) => [
					styles.btn,
					empty && styles.disabled,
					pressed && styles.pressed,
				]}
				accessibilityRole="button"
				accessibilityLabel={`Supprimer${subject} du panier`}
				accessibilityState={{ disabled: empty }}
			>
				<Ionicons
					name="trash-outline"
					size={18}
					color={empty ? COLORS.inkSubtle : COLORS.danger}
				/>
			</Pressable>
			<View style={styles.divider} />
			<Pressable
				onPress={() => {
					hapticAdd();
					onDecrement();
				}}
				disabled={empty}
				hitSlop={{ top: SLOP, bottom: SLOP }}
				style={({ pressed }) => [
					styles.btn,
					empty && styles.disabled,
					pressed && styles.pressed,
				]}
				accessibilityRole="button"
				accessibilityLabel={`Retirer 1${subject}`}
				accessibilityState={{ disabled: empty }}
			>
				<Ionicons name="remove" size={22} color={COLORS.ink} />
			</Pressable>
			<Text
				style={styles.qty}
				maxFontSizeMultiplier={MAX_FONT_SCALE}
				accessibilityLabel={`Quantité ${quantity}`}
			>
				{quantity}
			</Text>
			<Pressable
				onPress={() => {
					hapticAdd();
					onIncrement();
				}}
				hitSlop={{ top: SLOP, bottom: SLOP, right: SLOP }}
				style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
				accessibilityRole="button"
				accessibilityLabel={`Ajouter 1${subject}`}
			>
				<Ionicons name="add" size={22} color={COLORS.ink} />
			</Pressable>
		</View>
	);
}

const styles = StyleSheet.create({
	pill: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: STEP / 2,
		backgroundColor: COLORS.canvas,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: COLORS.border,
	},
	btn: {
		width: STEP,
		height: STEP,
		alignItems: 'center',
		justifyContent: 'center',
	},
	divider: {
		width: StyleSheet.hairlineWidth,
		height: STEP - 16,
		backgroundColor: COLORS.border,
	},
	disabled: { opacity: 0.35 },
	pressed: { opacity: 0.55 },
	qty: { ...TYPE.bodyBold, fontSize: 16, minWidth: 24, textAlign: 'center' },
});
