import { memo } from 'react';
import {
	type AccessibilityActionEvent,
	Image,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import type { Product } from '@/src/domain/models';
import { formatEuros } from '@/src/presentation/money';
import { COLORS, FONT, MAX_FONT_SCALE, readableOn, SPACE } from '../theme';
import { CountBadge } from './CountBadge';

interface Props {
	product: Product;
	/** Units of this product in the basket, every variant summed. */
	quantity: number;
	onPress: (product: Product) => void;
	/** Long-press opens the product detail sheet. */
	onLongPress?: (product: Product) => void;
}

const A11Y_ACTIONS = [{ name: 'longpress', label: 'Voir le détail' }];

/** A single price, or the cheapest variant's as "dès …" when the variants differ. */
function priceLabel(product: Product): string {
	const variants = product.variants;
	if (!variants?.length) {
		return formatEuros(product.price ?? 0);
	}
	const prices = variants.map((v) => v.price);
	const min = Math.min(...prices);
	return prices.every((p) => p === min)
		? formatEuros(min)
		: `dès ${formatEuros(min)}`;
}

/**
 * A square, tappable product tile filling SellGrid's cell. Memoized on `quantity` so an add
 * re-renders only the tile whose count changed.
 */
export const ProductTile = memo(function ProductTile({
	product,
	quantity,
	onPress,
	onLongPress,
}: Props) {
	const background = product.color ?? COLORS.brand;
	// Over a photo the text sits on a dark strip, so white is always readable there.
	const fg = product.image ? COLORS.onBrand : readableOn(background);
	const price = priceLabel(product);
	const hasVariants = !!product.variants?.length;
	const label = [
		product.name,
		price,
		quantity > 0 ? `${quantity} dans le panier` : null,
	]
		.filter(Boolean)
		.join(', ');

	const onAccessibilityAction = (e: AccessibilityActionEvent) => {
		if (e.nativeEvent.actionName === 'longpress') {
			onLongPress?.(product);
		}
	};

	return (
		<Pressable
			onPress={() => onPress(product)}
			onLongPress={onLongPress ? () => onLongPress(product) : undefined}
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityHint={
				hasVariants ? 'Choisir une variante' : 'Ajoute au panier'
			}
			accessibilityActions={onLongPress ? A11Y_ACTIONS : undefined}
			onAccessibilityAction={onAccessibilityAction}
			style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
		>
			{/* Clips the photo to the corners; the badge sits outside it, overhanging. */}
			<View style={[styles.clip, { backgroundColor: background }]}>
				{product.image ? (
					<Image
						source={{ uri: product.image }}
						style={styles.photo}
						resizeMode="cover"
					/>
				) : null}
				<View style={product.image ? styles.caption : styles.fill}>
					<Text
						style={[styles.name, { color: fg }]}
						numberOfLines={2}
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						{product.name}
					</Text>
					<Text
						style={[styles.price, { color: fg }]}
						numberOfLines={1}
						adjustsFontSizeToFit
						minimumFontScale={0.8}
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						{price}
					</Text>
				</View>
			</View>
			<CountBadge count={quantity} />
		</Pressable>
	);
});

const RADIUS = 14;
const PAD = SPACE.sm + 2;

const styles = StyleSheet.create({
	tile: { flex: 1 },
	clip: {
		flex: 1,
		borderRadius: RADIUS,
		overflow: 'hidden',
		justifyContent: 'flex-end',
	},
	pressed: { opacity: 0.8 },
	photo: StyleSheet.absoluteFill,
	fill: {
		flex: 1,
		padding: PAD,
		justifyContent: 'space-between',
	},
	// A strip, not a full overlay, so the photo stays bright above the text.
	caption: {
		paddingHorizontal: PAD,
		paddingVertical: SPACE.xs + 2,
		backgroundColor: COLORS.scrim,
	},
	name: { fontSize: 15, fontFamily: FONT.bold },
	price: { fontSize: 14, fontFamily: FONT.regular },
});
