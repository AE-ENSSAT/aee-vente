// Built once: constructing a formatter is the expensive part.
const EUROS = new Intl.NumberFormat('fr-FR', {
	style: 'currency',
	currency: 'EUR',
});

/**
 * Format integer cents as a French euro string, e.g. 150 → "1,50 €" and 123456 →
 * "1 234,56 €" — the spaces are non-breaking, so "€" never wraps onto its own line.
 */
export function formatEuros(cents: number): string {
	return EUROS.format(cents / 100);
}
