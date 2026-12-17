import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import {
	memo,
	type ReactNode,
	useCallback,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	ActivityIndicator,
	Pressable,
	RefreshControl,
	ScrollView,
	SectionList,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Transaction } from '@/src/data/transactionStore';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { PaymentMethodIcon } from '@/src/presentation/components/PaymentMethodIcon';
import { RetryState } from '@/src/presentation/components/RetryState';
import { ScreenHeader } from '@/src/presentation/components/ScreenHeader';
import { Toast } from '@/src/presentation/components/Toast';
import {
	productNamesFromGrids,
	useSalesHistory,
	withNames,
} from '@/src/presentation/history/useSalesHistory';
import { formatEuros } from '@/src/presentation/money';
import { paymentMethodLabel } from '@/src/presentation/paymentMethod';
import { useLoadedSellGrids } from '@/src/presentation/sell/useSellGrids';
import {
	COLORS,
	FONT,
	MAX_FONT_SCALE,
	MIN_TOUCH,
	SPACE,
	TYPE,
} from '@/src/presentation/theme';

type Filter = 'all' | 'cash' | 'card' | 'declined';

const FILTERS: { id: Filter; label: string }[] = [
	{ id: 'all', label: 'Tous' },
	{ id: 'cash', label: 'Espèces' },
	{ id: 'card', label: 'Carte' },
	{ id: 'declined', label: 'Refusés' },
];

function matches(tx: Transaction, filter: Filter): boolean {
	switch (filter) {
		case 'all':
			return true;
		case 'cash':
			return tx.method === 'cash';
		case 'card':
			return tx.method !== 'cash';
		case 'declined':
			return tx.status === 'declined';
	}
}

/** Money actually taken: an unconfirmed card sale was charged, only the server lags. */
function isTakings(tx: Transaction): boolean {
	return tx.status === 'approved' || tx.status === 'unconfirmed';
}

interface Totals {
	totalCents: number;
	cashCents: number;
	cardCents: number;
	count: number;
}

function totalsOf(sales: Transaction[]): Totals {
	const totals: Totals = {
		totalCents: 0,
		cashCents: 0,
		cardCents: 0,
		count: 0,
	};
	for (const tx of sales) {
		if (!isTakings(tx)) {
			continue;
		}
		totals.count += 1;
		totals.totalCents += tx.amountCents;
		if (tx.method === 'cash') {
			totals.cashCents += tx.amountCents;
		} else {
			totals.cardCents += tx.amountCents;
		}
	}
	return totals;
}

function dayKey(timestamp: number): string {
	const d = new Date(timestamp);
	return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

const SHORT_DAY = new Intl.DateTimeFormat('fr-FR', {
	weekday: 'short',
	day: 'numeric',
	month: 'short',
});
const SHORT_DAY_YEAR = new Intl.DateTimeFormat('fr-FR', {
	weekday: 'short',
	day: 'numeric',
	month: 'short',
	year: 'numeric',
});
const SPOKEN_DAY = new Intl.DateTimeFormat('fr-FR', {
	day: 'numeric',
	month: 'long',
});

/** "Aujourd'hui", "Hier", "jeu. 3 juil." */
function dayLabel(timestamp: number): string {
	const now = new Date();
	const key = dayKey(timestamp);
	if (key === dayKey(now.getTime())) {
		return 'Aujourd’hui';
	}
	const yesterday = new Date(now);
	yesterday.setDate(now.getDate() - 1);
	if (key === dayKey(yesterday.getTime())) {
		return 'Hier';
	}
	const d = new Date(timestamp);
	return (
		d.getFullYear() === now.getFullYear() ? SHORT_DAY : SHORT_DAY_YEAR
	).format(d);
}

const pad = (n: number) => String(n).padStart(2, '0');

function timeOf(timestamp: number): string {
	const d = new Date(timestamp);
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "4 juillet, 14 h 32": read aloud, "04/07 14:32" comes out as digits and punctuation. */
function spokenDate(timestamp: number): string {
	const d = new Date(timestamp);
	return `${SPOKEN_DAY.format(d)}, ${d.getHours()} h ${pad(d.getMinutes())}`;
}

/** "2× Crêpe, Café +1": what was sold is what tells two sales apart at the counter. */
function itemSummary(tx: Transaction): string {
	if (tx.lines.length === 0) {
		return paymentMethodLabel(tx.method);
	}
	const shown = tx.lines
		.slice(0, 2)
		.map((line) =>
			line.quantity > 1
				? `${line.quantity}× ${line.productName}`
				: line.productName,
		)
		.join(', ');
	const more = tx.lines.length - 2;
	return more > 0 ? `${shown} +${more}` : shown;
}

const STATUS_SPOKEN: Record<Transaction['status'], string> = {
	approved: '',
	declined: ', refusé',
	unconfirmed: ', à synchroniser',
	refunded: ', annulée',
	pending: ', en attente',
};

interface DaySection {
	key: string;
	title: string;
	totals: Totals;
	data: Transaction[];
}

/** Sales history of the selected association, from the server merged with the device's records. */
export default function TransactionsScreen() {
	const router = useRouter();
	const { tenant } = useAuth();
	const grids = useLoadedSellGrids();
	const names = useMemo(() => productNamesFromGrids(grids), [grids]);
	const { sales, error, refreshing, refresh, reload } =
		useSalesHistory(names);
	const [filter, setFilter] = useState<Filter>('all');
	const [dismissedError, setDismissedError] = useState<string | null>(null);

	// Back from a detail where a sale was cancelled or verified: show the new status.
	// Silently: a RefreshControl switched on without a pull sticks on iOS.
	const focusedOnce = useRef(false);
	useFocusEffect(
		useCallback(() => {
			if (focusedOnce.current) {
				reload();
			}
			focusedOnce.current = true;
		}, [reload]),
	);

	const retry = useCallback(() => {
		setDismissedError(null);
		refresh();
	}, [refresh]);

	const named = useMemo(
		() => sales?.map((tx) => withNames(tx, names)) ?? null,
		[sales, names],
	);

	const today = useMemo(() => {
		const key = dayKey(Date.now());
		return totalsOf(
			(named ?? []).filter((tx) => dayKey(tx.timestamp) === key),
		);
	}, [named]);

	const sections = useMemo<DaySection[]>(() => {
		const days = new Map<string, Transaction[]>();
		for (const tx of named ?? []) {
			const key = dayKey(tx.timestamp);
			const day = days.get(key);
			if (day) {
				day.push(tx);
			} else {
				days.set(key, [tx]);
			}
		}
		return [...days.entries()]
			.map(([key, day]) => ({
				key,
				title: dayLabel(day[0].timestamp),
				totals: totalsOf(day),
				data: day.filter((tx) => matches(tx, filter)),
			}))
			.filter((section) => section.data.length > 0);
	}, [named, filter]);

	const openSale = useCallback(
		(id: string) =>
			router.push({ pathname: '/transaction/[id]', params: { id } }),
		[router],
	);

	const visibleError = error && error !== dismissedError ? error : null;
	const nothingToShow = named !== null && named.length === 0;

	let body: ReactNode;
	if (named === null) {
		body = (
			<View style={styles.center}>
				<ActivityIndicator color={COLORS.brand} />
			</View>
		);
	} else if (nothingToShow && error) {
		body = (
			<RetryState
				title="Historique indisponible"
				message={error}
				onRetry={retry}
				retrying={refreshing}
				pullToRetry
			/>
		);
	} else if (nothingToShow) {
		body = (
			<ScrollView
				contentContainerStyle={styles.center}
				refreshControl={
					<RefreshControl
						refreshing={refreshing}
						onRefresh={retry}
						tintColor={COLORS.brand}
						colors={[COLORS.brand]}
					/>
				}
			>
				<Ionicons
					name="receipt-outline"
					size={40}
					color={COLORS.inkFaint}
				/>
				<Text style={styles.empty}>Aucune vente pour le moment.</Text>
			</ScrollView>
		);
	} else {
		body = (
			<>
				<TodaySummary totals={today} />
				<FilterChips value={filter} onChange={setFilter} />
				<SectionList
					sections={sections}
					keyExtractor={(t) => t.id}
					contentContainerStyle={styles.list}
					showsVerticalScrollIndicator={false}
					stickySectionHeadersEnabled
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							onRefresh={retry}
							tintColor={COLORS.brand}
							colors={[COLORS.brand]}
						/>
					}
					renderSectionHeader={({ section }) => (
						<DayHeader
							title={section.title}
							totals={section.totals}
						/>
					)}
					renderItem={({ item }) => (
						<TransactionRow transaction={item} onOpen={openSale} />
					)}
					ItemSeparatorComponent={RowGap}
					ListEmptyComponent={
						<Text style={[styles.empty, styles.filterEmpty]}>
							Aucune vente pour ce filtre.
						</Text>
					}
				/>
			</>
		);
	}

	return (
		<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
			<ScreenHeader title="Historique" />
			{tenant ? (
				<Text
					style={styles.tenant}
					numberOfLines={1}
					maxFontSizeMultiplier={MAX_FONT_SCALE}
				>
					{tenant.name}
				</Text>
			) : null}
			{visibleError && !nothingToShow ? (
				<Toast
					message={visibleError}
					onDismiss={() => setDismissedError(visibleError)}
					action={{ label: 'Réessayer', onPress: retry }}
					style={styles.toast}
				/>
			) : null}
			{body}
		</SafeAreaView>
	);
}

function RowGap() {
	return <View style={styles.rowGap} />;
}

function TodaySummary({ totals }: { totals: Totals }) {
	const sales = `${totals.count} vente${totals.count > 1 ? 's' : ''}`;
	return (
		<View
			style={styles.summary}
			accessible
			accessibilityLabel={`Aujourd’hui : ${formatEuros(totals.totalCents)}, ${sales}. Espèces : ${formatEuros(totals.cashCents)}. Carte : ${formatEuros(totals.cardCents)}.`}
		>
			<View style={styles.summaryMain}>
				<Text style={styles.summaryLabel}>Aujourd’hui</Text>
				<Text style={styles.summaryTotal}>
					{formatEuros(totals.totalCents)}
				</Text>
				<Text style={styles.summaryCount}>{sales}</Text>
			</View>
			<View style={styles.summarySplit}>
				<SplitTile
					icon="cash-outline"
					label="Espèces"
					cents={totals.cashCents}
				/>
				<SplitTile
					icon="card-outline"
					label="Carte"
					cents={totals.cardCents}
				/>
			</View>
		</View>
	);
}

function SplitTile({
	icon,
	label,
	cents,
}: {
	icon: 'cash-outline' | 'card-outline';
	label: string;
	cents: number;
}) {
	return (
		<View style={styles.splitTile}>
			<Ionicons name={icon} size={18} color={COLORS.inkMuted} />
			<View>
				<Text style={styles.splitLabel}>{label}</Text>
				<Text style={styles.splitValue}>{formatEuros(cents)}</Text>
			</View>
		</View>
	);
}

function FilterChips({
	value,
	onChange,
}: {
	value: Filter;
	onChange: (filter: Filter) => void;
}) {
	return (
		<ScrollView
			horizontal
			showsHorizontalScrollIndicator={false}
			contentContainerStyle={styles.chips}
			style={styles.chipsBar}
			accessibilityRole="tablist"
		>
			{FILTERS.map(({ id, label }) => {
				const selected = id === value;
				return (
					<Pressable
						key={id}
						onPress={() => onChange(id)}
						style={[styles.chip, selected && styles.chipSelected]}
						accessibilityRole="tab"
						accessibilityState={{ selected }}
						accessibilityLabel={label}
						hitSlop={{ top: 6, bottom: 6 }}
					>
						<Text
							style={[
								styles.chipText,
								selected && styles.chipTextSelected,
							]}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
						>
							{label}
						</Text>
					</Pressable>
				);
			})}
		</ScrollView>
	);
}

function DayHeader({ title, totals }: { title: string; totals: Totals }) {
	return (
		<View
			style={styles.dayHeader}
			accessible
			accessibilityRole="header"
			accessibilityLabel={`${title} : ${formatEuros(totals.totalCents)}. Espèces ${formatEuros(totals.cashCents)}, carte ${formatEuros(totals.cardCents)}.`}
		>
			<View style={styles.dayHeaderRow}>
				<Text style={styles.dayTitle}>{title}</Text>
				<Text style={styles.dayTotal}>
					{formatEuros(totals.totalCents)}
				</Text>
			</View>
			<Text style={styles.daySplit}>
				Espèces {formatEuros(totals.cashCents)} · Carte{' '}
				{formatEuros(totals.cardCents)}
			</Text>
		</View>
	);
}

const TransactionRow = memo(function TransactionRow({
	transaction: tx,
	onOpen,
}: {
	transaction: Transaction;
	onOpen: (id: string) => void;
}) {
	const declined = tx.status === 'declined';
	const struck = declined || tx.status === 'refunded';
	const summary = itemSummary(tx);
	const method = paymentMethodLabel(tx.method);
	return (
		<Pressable
			onPress={() => onOpen(tx.id)}
			style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
			accessibilityRole="button"
			accessibilityLabel={`${summary}, ${formatEuros(tx.amountCents)}, ${method}, ${spokenDate(tx.timestamp)}${STATUS_SPOKEN[tx.status]}`}
			accessibilityHint="Ouvre le détail"
		>
			<View style={[styles.rowIcon, declined && styles.rowIconDeclined]}>
				<PaymentMethodIcon
					method={tx.method}
					size={22}
					color={declined ? COLORS.danger : COLORS.brandSecondary}
				/>
			</View>
			<View style={styles.rowBody}>
				<Text style={styles.rowSummary} numberOfLines={1}>
					{summary}
				</Text>
				<View style={styles.rowMeta}>
					<Text style={styles.rowDate} numberOfLines={1}>
						{timeOf(tx.timestamp)} · {method}
					</Text>
				</View>
				{tx.status !== 'approved' ? (
					<StatusChip status={tx.status} />
				) : null}
			</View>
			<Text style={[styles.rowAmount, struck && styles.rowAmountStruck]}>
				{formatEuros(tx.amountCents)}
			</Text>
			<Ionicons
				name="chevron-forward"
				size={18}
				color={COLORS.inkFaint}
			/>
		</Pressable>
	);
});

function StatusChip({ status }: { status: Transaction['status'] }) {
	if (status === 'declined') {
		return (
			<Text style={[styles.chipStatus, styles.chipDeclined]}>Refusé</Text>
		);
	}
	if (status === 'unconfirmed') {
		return (
			<Text style={[styles.chipStatus, styles.chipPending]}>
				À synchroniser
			</Text>
		);
	}
	if (status === 'pending') {
		return (
			<Text style={[styles.chipStatus, styles.chipPending]}>
				En attente
			</Text>
		);
	}
	if (status === 'refunded') {
		return (
			<Text style={[styles.chipStatus, styles.chipRefunded]}>
				Annulée
			</Text>
		);
	}
	return null;
}

const styles = StyleSheet.create({
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	tenant: {
		...TYPE.caption,
		color: COLORS.inkMuted,
		textAlign: 'center',
		marginTop: -SPACE.xs,
		paddingHorizontal: SPACE.xl,
	},
	toast: { marginHorizontal: SPACE.xl, marginTop: SPACE.sm },
	center: {
		flexGrow: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: SPACE.md,
		padding: SPACE.xxl,
	},
	empty: { ...TYPE.body, color: COLORS.inkMuted, textAlign: 'center' },
	filterEmpty: { paddingTop: 40 },
	summary: {
		marginHorizontal: SPACE.xl,
		marginTop: SPACE.md,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 16,
		padding: SPACE.lg,
		gap: SPACE.md,
	},
	summaryMain: {
		flexDirection: 'row',
		alignItems: 'baseline',
		gap: SPACE.sm,
	},
	summaryLabel: { ...TYPE.bodyBold, flex: 1 },
	summaryTotal: TYPE.total,
	summaryCount: TYPE.caption,
	summarySplit: { flexDirection: 'row', gap: SPACE.md },
	splitTile: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.sm,
		backgroundColor: COLORS.canvas,
		borderRadius: 10,
		paddingHorizontal: SPACE.md,
		paddingVertical: SPACE.sm,
	},
	splitLabel: TYPE.caption,
	splitValue: TYPE.label,
	// ScrollView shrinks by default, which clips the chips above the list.
	chipsBar: { flexGrow: 0, flexShrink: 0 },
	chips: {
		gap: SPACE.sm,
		paddingHorizontal: SPACE.xl,
		paddingVertical: SPACE.md,
	},
	chip: {
		minHeight: 36,
		justifyContent: 'center',
		paddingHorizontal: 14,
		borderRadius: 999,
		borderWidth: 1,
		borderColor: COLORS.border,
		backgroundColor: COLORS.surface,
	},
	chipSelected: {
		backgroundColor: COLORS.brand,
		borderColor: COLORS.brand,
	},
	chipText: { fontSize: 14, fontFamily: FONT.bold, color: COLORS.ink },
	chipTextSelected: { color: COLORS.onBrand },
	list: { paddingHorizontal: SPACE.xl, paddingBottom: 40, flexGrow: 1 },
	dayHeader: {
		backgroundColor: COLORS.canvas,
		paddingTop: SPACE.md,
		paddingBottom: SPACE.sm,
		gap: 2,
	},
	dayHeaderRow: {
		flexDirection: 'row',
		alignItems: 'baseline',
		justifyContent: 'space-between',
		gap: SPACE.sm,
	},
	dayTitle: {
		fontSize: 13,
		fontFamily: FONT.bold,
		color: COLORS.brandSecondary,
		textTransform: 'uppercase',
		letterSpacing: 0.8,
	},
	dayTotal: TYPE.bodyBold,
	daySplit: TYPE.caption,
	rowGap: { height: 10 },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		minHeight: MIN_TOUCH + 28,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 14,
		paddingHorizontal: SPACE.lg,
		paddingVertical: 14,
	},
	rowPressed: { opacity: 0.6 },
	rowIcon: {
		width: 40,
		height: 40,
		borderRadius: 20,
		backgroundColor: COLORS.brandSoft,
		alignItems: 'center',
		justifyContent: 'center',
	},
	rowIconDeclined: { backgroundColor: COLORS.dangerSoft },
	rowBody: { flex: 1, gap: 3, alignItems: 'flex-start' },
	rowSummary: { ...TYPE.bodyBold, alignSelf: 'stretch' },
	rowMeta: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
	rowDate: TYPE.caption,
	rowAmount: { ...TYPE.label },
	rowAmountStruck: {
		color: COLORS.inkSubtle,
		textDecorationLine: 'line-through',
	},
	chipStatus: {
		fontSize: 12,
		fontFamily: FONT.bold,
		borderRadius: 6,
		paddingHorizontal: 6,
		paddingVertical: 1,
		overflow: 'hidden',
	},
	chipDeclined: { color: COLORS.danger, backgroundColor: COLORS.dangerSoft },
	chipPending: {
		color: COLORS.warningInk,
		backgroundColor: COLORS.warningSoft,
	},
	chipRefunded: { color: COLORS.inkMuted, backgroundColor: COLORS.divider },
});
