import { Ionicons } from '@expo/vector-icons';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import { useCallback, useEffect, useRef } from 'react';
import {
	Alert,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import type { BasketItem, Product } from '@/src/domain/models';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import {
	basketLineKey,
	linePrice,
	useBasket,
	useBasketActions,
} from '@/src/presentation/basket/BasketContext';
import { hapticWarning } from '@/src/presentation/haptics';
import { formatEuros } from '@/src/presentation/money';
import {
	BOTTOM_GAP,
	COLORS,
	FONT,
	HEADER_BUTTON,
	MAX_FONT_SCALE,
	SPACE,
	TYPE,
} from '../theme';
import { useBottomSpace } from '../useBottomSpace';
import { CloseButton, IconButton } from './IconButton';
import { PrimaryButton } from './PrimaryButton';
import { QuantityControls } from './QuantityControls';
import { SheetHeader } from './SheetHeader';

interface Props {
	visible: boolean;
	onClose: () => void;
	/** Tap a line to open that product's detail sheet. */
	onOpenProduct: (product: Product) => void;
	/** The "Paiement" button; only reachable with a non-empty basket. */
	onCheckout: () => void;
}

const PAD = 20;

/**
 * Basket sheet on the native OS sheet (react-native-true-sheet), detents 0.7 and full.
 * Header and footer are pinned; only the list scrolls, under the footer.
 */
export function BasketSheet({
	visible,
	onClose,
	onOpenProduct,
	onCheckout,
}: Props) {
	const sheet = useRef<TrueSheet>(null);
	const list = useRef<ScrollViewInstance>(null);
	const presented = useRef(false);
	const { items, totalCents, itemCount, clear } = useBasket();
	const { canSell } = useAuth();
	// The sheet opts out of true-sheet's auto safe-area, so the footer clears the system bar
	// itself. Read in the host, which is under the app-root SafeAreaProvider — on Android the
	// sheet itself renders in a separate window.
	const footerBottom = useBottomSpace(BOTTOM_GAP);

	const confirmClear = useCallback(() => {
		hapticWarning();
		Alert.alert(
			'Vider le panier',
			'Voulez-vous vraiment vider le panier ?',
			[
				{ text: 'Annuler', style: 'cancel' },
				{ text: 'Vider', style: 'destructive', onPress: clear },
			],
		);
	}, [clear]);

	// Skipping the initial false avoids dismiss()-ing before the native view registers
	// ("No sheet found with tag").
	useEffect(() => {
		if (visible && !presented.current) {
			presented.current = true;
			sheet.current?.present();
		} else if (!visible && presented.current) {
			presented.current = false;
			sheet.current?.dismiss();
		}
	}, [visible]);

	// Dragged closed natively: clear the flag so we don't re-dismiss.
	const handleDidDismiss = useCallback(() => {
		presented.current = false;
		onClose();
	}, [onClose]);

	const count = `${itemCount} article${itemCount > 1 ? 's' : ''}`;

	return (
		<TrueSheet
			ref={sheet}
			detents={[0.7, 1]}
			insetAdjustment="never"
			grabber
			scrollableRef={list}
			// A relative footer (the default) is pushed off-screen by a long basket. The sheet
			// measures how much of the list the absolute one covers and insets for exactly that.
			footerOptions={{ position: 'absolute' }}
			scrollableOptions={{ contentInsetAdjustment: 'footer' }}
			backgroundColor={COLORS.surface}
			onDidDismiss={handleDidDismiss}
			header={
				<SheetHeader
					title="Panier"
					// Opposite "close", so emptying the basket is never a slip of the thumb.
					left={
						itemCount > 0 ? (
							<IconButton
								icon="trash-outline"
								accessibilityLabel="Vider le panier"
								onPress={confirmClear}
								size={HEADER_BUTTON}
								iconSize={20}
							/>
						) : undefined
					}
					right={
						<CloseButton
							accessibilityLabel="Fermer le panier"
							onPress={onClose}
						/>
					}
				/>
			}
			footer={
				<View style={[styles.footer, { paddingBottom: footerBottom }]}>
					<View
						style={styles.totalRow}
						accessible
						accessibilityLabel={`Total ${formatEuros(totalCents)}, ${count}`}
					>
						<View>
							<Text style={styles.totalLabel}>Total</Text>
							<Text style={styles.count}>{count}</Text>
						</View>
						<Text
							style={styles.totalValue}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
						>
							{formatEuros(totalCents)}
						</Text>
					</View>
					{canSell ? null : (
						<Text style={styles.readOnly}>
							Consultation seule : vous n'avez pas les droits de
							vente dans cette association.
						</Text>
					)}
					{/* Disabled on an empty basket: there's no sale to start, so the Tap to Pay
					    button (never shown disabled, Apple req 5.3) isn't presented yet. */}
					<PrimaryButton
						label="Paiement"
						variant="primary"
						disabled={itemCount === 0 || !canSell}
						onPress={onCheckout}
						icon={
							<Ionicons
								name="card-outline"
								size={20}
								color={COLORS.onBrand}
							/>
						}
					/>
				</View>
			}
		>
			<ScrollView
				ref={list}
				contentContainerStyle={styles.listContent}
				contentInsetAdjustmentBehavior="never"
				// No contentInset prop: re-rendering it would wipe the footer inset the sheet sets.
				showsVerticalScrollIndicator={false}
			>
				{items.length === 0 ? (
					<View style={styles.empty}>
						<Ionicons
							name="cart-outline"
							size={36}
							color={COLORS.inkFaint}
						/>
						<Text style={styles.emptyText}>
							Votre panier est vide.
						</Text>
					</View>
				) : (
					items.map((item, i) => (
						<BasketRow
							key={basketLineKey(
								item.product.id,
								item.variant?.id ?? null,
							)}
							item={item}
							first={i === 0}
							onOpen={onOpenProduct}
						/>
					))
				)}
			</ScrollView>
		</TrueSheet>
	);
}

interface BasketRowProps {
	item: BasketItem;
	first: boolean;
	onOpen: (product: Product) => void;
}

/**
 * One basket line: name and unit price, a compact stepper ("−" at 1 removes the line), and
 * the line total. Tapping the text opens the product's detail sheet.
 */
function BasketRow({ item, first, onOpen }: BasketRowProps) {
	const { increment, decrement, remove } = useBasketActions();
	const key = basketLineKey(item.product.id, item.variant?.id ?? null);
	const unit = linePrice(item);
	const lineTotal = formatEuros(unit * item.quantity);
	const fullName = item.variant
		? `${item.product.name} ${item.variant.name}`
		: item.product.name;

	return (
		<View style={[styles.row, first && styles.rowFirst]}>
			{/* A sibling of the stepper, not its parent, so screen readers reach both. */}
			<Pressable
				onPress={() => onOpen(item.product)}
				style={({ pressed }) => [
					styles.info,
					pressed && styles.pressed,
				]}
				accessibilityRole="button"
				accessibilityLabel={`${item.quantity} ${fullName}, ${lineTotal}`}
				accessibilityHint="Ouvre le détail du produit"
			>
				<Text style={styles.name} numberOfLines={2}>
					{item.product.name}
				</Text>
				<Text style={styles.detail} numberOfLines={1}>
					{item.variant
						? `${item.variant.name} · ${formatEuros(unit)}`
						: formatEuros(unit)}
				</Text>
			</Pressable>

			<QuantityControls
				quantity={item.quantity}
				itemName={fullName}
				onIncrement={() => increment(key)}
				onDecrement={() => decrement(key)}
				onRemove={() => remove(key)}
			/>

			<Text
				style={styles.lineTotal}
				maxFontSizeMultiplier={MAX_FONT_SCALE}
				numberOfLines={1}
			>
				{lineTotal}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	listContent: { paddingHorizontal: PAD, paddingBottom: SPACE.sm },
	empty: { alignItems: 'center', gap: SPACE.md, paddingVertical: 48 },
	emptyText: { ...TYPE.body, color: COLORS.inkMuted },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.md,
		minHeight: 68,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: COLORS.border,
	},
	rowFirst: { borderTopWidth: 0 },
	pressed: { opacity: 0.55 },
	// Padded here rather than on the row, so the whole text block is the tap target.
	info: { flex: 1, gap: 2, paddingVertical: SPACE.md },
	name: TYPE.bodyBold,
	detail: TYPE.caption,
	lineTotal: {
		...TYPE.bodyBold,
		minWidth: 64,
		textAlign: 'right',
	},
	readOnly: { ...TYPE.caption, textAlign: 'center' },
	footer: {
		gap: SPACE.lg,
		paddingHorizontal: PAD,
		paddingTop: SPACE.lg,
		// paddingBottom is dynamic, clearing the Android nav bar / iOS home indicator.
		backgroundColor: COLORS.surface,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: COLORS.border,
	},
	totalRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	totalLabel: { ...TYPE.headline, fontFamily: FONT.bold },
	count: TYPE.caption,
	totalValue: TYPE.total,
});
