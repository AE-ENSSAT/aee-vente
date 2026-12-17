import { FlatList, StyleSheet, Text, View } from 'react-native';
import {
	basketLineKey,
	useBasket,
} from '@/src/presentation/basket/BasketContext';
import { formatEuros } from '@/src/presentation/money';
import type { SearchHit } from '@/src/presentation/sell/searchCatalog';
import { APP_MARGIN, FONT } from '../theme';
import { QuantityControls } from './QuantityControls';

interface Props {
	query: string;
	hits: SearchHit[];
	bottomInset: number;
}

/** Search results: one row per sellable line, each with its own stepper. */
export function SearchResults({ query, hits, bottomInset }: Props) {
	const { addProduct, decrement, remove, quantityOf } = useBasket();

	if (!query.trim()) {
		return (
			<Text style={styles.hint}>
				Rechercher un produit ou une variante
			</Text>
		);
	}

	return (
		<FlatList
			data={hits}
			keyExtractor={(hit) =>
				basketLineKey(hit.product.id, hit.variant?.id ?? null)
			}
			keyboardShouldPersistTaps="handled"
			keyboardDismissMode="on-drag"
			contentContainerStyle={[
				styles.list,
				{ paddingBottom: bottomInset },
			]}
			ListEmptyComponent={
				<Text style={styles.hint}>Aucun résultat pour « {query} »</Text>
			}
			renderItem={({ item: { product, variant } }) => {
				const key = basketLineKey(product.id, variant?.id ?? null);
				return (
					<View
						style={[
							styles.row,
							{ borderLeftColor: product.color ?? '#A91B3A' },
						]}
					>
						<View style={styles.info}>
							<Text style={styles.name} numberOfLines={2}>
								{product.name}
							</Text>
							<Text style={styles.detail} numberOfLines={1}>
								{variant
									? `${variant.name} · ${formatEuros(variant.price)}`
									: formatEuros(product.price ?? 0)}
							</Text>
						</View>
						<QuantityControls
							quantity={quantityOf(product.id, variant?.id)}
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
		gap: 12,
		backgroundColor: '#ffffff',
		borderRadius: 14,
		borderLeftWidth: 6,
		paddingVertical: 12,
		paddingHorizontal: 12,
	},
	info: { flex: 1, gap: 2 },
	name: { fontSize: 15, fontFamily: FONT.bold, color: '#1A1A1A' },
	detail: { fontSize: 14, fontFamily: FONT.regular, color: '#6B6B6B' },
	hint: {
		marginTop: 40,
		paddingHorizontal: APP_MARGIN,
		textAlign: 'center',
		fontSize: 15,
		fontFamily: FONT.regular,
		color: '#6B6B6B',
	},
});
