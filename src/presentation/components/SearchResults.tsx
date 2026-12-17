import { useEffect, useState } from 'react';
import {
	FlatList,
	Keyboard,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import type { Product, Variant } from '@/src/domain/models';
import {
	basketLineKey,
	useBasket,
	useBasketActions,
} from '@/src/presentation/basket/BasketContext';
import { hapticAdd } from '@/src/presentation/haptics';
import { formatEuros } from '@/src/presentation/money';
import type { SearchHit } from '@/src/presentation/sell/searchCatalog';
import { APP_MARGIN, COLORS, SPACE, TYPE } from '../theme';
import { QuantityControls } from './QuantityControls';

interface Props {
	query: string;
	hits: SearchHit[];
	bottomInset: number;
}

/**
 * Edge-to-edge Android doesn't resize the window for the keyboard, so the list pads itself;
 * iOS uses `automaticallyAdjustKeyboardInsets` instead.
 */
function useAndroidKeyboardHeight(): number {
	const [height, setHeight] = useState(0);
	useEffect(() => {
		if (Platform.OS !== 'android') {
			return;
		}
		const show = Keyboard.addListener('keyboardDidShow', (e) =>
			setHeight(e.endCoordinates.height),
		);
		const hide = Keyboard.addListener('keyboardDidHide', () =>
			setHeight(0),
		);
		return () => {
			show.remove();
			hide.remove();
		};
	}, []);
	return height;
}

/** Search results: one row per sellable line. Tap a row to add it; the stepper adjusts. */
export function SearchResults({ query, hits, bottomInset }: Props) {
	const { quantityOf } = useBasket();
	const { addProduct, decrement, remove } = useBasketActions();
	const keyboardHeight = useAndroidKeyboardHeight();

	if (!query.trim()) {
		return (
			<Text style={styles.hint}>
				Rechercher un produit ou une variante
			</Text>
		);
	}

	const add = (product: Product, variant: Variant | null) => {
		hapticAdd();
		addProduct(product, variant);
	};

	return (
		<FlatList
			data={hits}
			keyExtractor={(hit) =>
				basketLineKey(hit.product.id, hit.variant?.id ?? null)
			}
			keyboardShouldPersistTaps="handled"
			keyboardDismissMode="on-drag"
			automaticallyAdjustKeyboardInsets
			contentContainerStyle={[
				styles.list,
				{
					paddingBottom: Math.max(
						bottomInset,
						keyboardHeight + SPACE.lg,
					),
				},
			]}
			ListEmptyComponent={
				<Text style={styles.hint}>Aucun résultat pour « {query} »</Text>
			}
			renderItem={({ item: { product, variant } }) => {
				const key = basketLineKey(product.id, variant?.id ?? null);
				const detail = variant
					? `${variant.name} · ${formatEuros(variant.price)}`
					: formatEuros(product.price ?? 0);
				const quantity = quantityOf(product.id, variant?.id);
				const name = variant
					? `${product.name} ${variant.name}`
					: product.name;
				return (
					<View
						style={[
							styles.row,
							{ borderLeftColor: product.color ?? COLORS.brand },
						]}
					>
						{/* A sibling of the stepper, not its parent, so screen readers still
						    reach the −/+ buttons on their own. */}
						<Pressable
							onPress={() => add(product, variant)}
							style={({ pressed }) => [
								styles.info,
								pressed && styles.pressed,
							]}
							accessibilityRole="button"
							accessibilityLabel={`${product.name}, ${detail}`}
							accessibilityHint="Ajoute au panier"
						>
							<Text style={styles.name} numberOfLines={2}>
								{product.name}
							</Text>
							<Text style={styles.detail} numberOfLines={1}>
								{detail}
							</Text>
						</Pressable>
						<QuantityControls
							quantity={quantity}
							itemName={name}
							onIncrement={() => addProduct(product, variant)}
							onDecrement={() => decrement(key)}
							onRemove={() => remove(key)}
						/>
					</View>
				);
			}}
		/>
	);
}

const styles = StyleSheet.create({
	list: { paddingHorizontal: APP_MARGIN, gap: 10 },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.md,
		backgroundColor: COLORS.surface,
		borderRadius: 14,
		borderLeftWidth: 6,
		paddingRight: SPACE.md,
	},
	// Padded here rather than on the row, so the whole left part is the tap target.
	info: {
		flex: 1,
		gap: 2,
		paddingVertical: SPACE.md,
		paddingLeft: SPACE.md,
		minHeight: 56,
		justifyContent: 'center',
	},
	pressed: { opacity: 0.6 },
	name: TYPE.bodyBold,
	detail: { ...TYPE.secondary, color: COLORS.inkSubtle },
	hint: {
		paddingHorizontal: APP_MARGIN,
		textAlign: 'center',
		...TYPE.body,
		color: COLORS.inkSubtle,
	},
});
