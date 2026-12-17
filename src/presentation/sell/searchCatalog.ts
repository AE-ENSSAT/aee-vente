import type { Product, SellGrid, Variant } from '@/src/domain/models';

/** One sellable line: a plain product, or one variant of a product. */
export interface SearchHit {
	product: Product;
	variant: Variant | null;
}

/** Case- and accent-insensitive, so "creme" finds "Crème". */
function normalize(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

/**
 * Every word of the query must appear in the product name or the variant name, so
 * "sweat xl" finds the XL variant of the sweat. A product sitting in several grids is
 * listed once.
 */
export function searchCatalog(grids: SellGrid[], query: string): SearchHit[] {
	const words = normalize(query).split(/\s+/).filter(Boolean);
	if (!words.length) {
		return [];
	}
	const matches = (text: string) => words.every((w) => text.includes(w));

	const seen = new Set<string>();
	const hits: SearchHit[] = [];
	for (const grid of grids) {
		for (const { product } of grid.items) {
			if (seen.has(product.id)) {
				continue;
			}
			seen.add(product.id);
			const name = normalize(product.name);
			if (product.variants?.length) {
				for (const variant of product.variants) {
					if (matches(`${name} ${normalize(variant.name)}`)) {
						hits.push({ product, variant });
					}
				}
			} else if (matches(name)) {
				hits.push({ product, variant: null });
			}
		}
	}
	return hits;
}
