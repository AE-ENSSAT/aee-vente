import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { ComponentProps, ReactNode } from 'react';
import { useCallback, useMemo, useState } from 'react';
import {
	ActivityIndicator,
	Alert,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import {
	initialWindowMetrics,
	SafeAreaProvider,
	SafeAreaView,
} from 'react-native-safe-area-context';
import { ApiError } from '@/src/api/errors';
import {
	type Transaction,
	transactionStore,
} from '@/src/data/transactionStore';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { CloseButton } from '@/src/presentation/components/IconButton';
import { PaymentMethodIcon } from '@/src/presentation/components/PaymentMethodIcon';
import { PrimaryButton } from '@/src/presentation/components/PrimaryButton';
import { RetryState } from '@/src/presentation/components/RetryState';
import { ScreenHeader } from '@/src/presentation/components/ScreenHeader';
import { Toast, type ToastTone } from '@/src/presentation/components/Toast';
import {
	hapticError,
	hapticLongPress,
	hapticSuccess,
} from '@/src/presentation/haptics';
import {
	isRefundable,
	mergeSale,
	productNamesFromGrids,
	refundSale,
	useSale,
	withNames,
} from '@/src/presentation/history/useSalesHistory';
import { formatEuros } from '@/src/presentation/money';
import { paymentMethodLabel } from '@/src/presentation/paymentMethod';
import { useLoadedSellGrids } from '@/src/presentation/sell/useSellGrids';
import { COLORS, FONT, MIN_TOUCH, SPACE, TYPE } from '@/src/presentation/theme';
import { orderService } from '@/src/services/orders';

/** "04/07/2026 · 14:32" */
function formatDateLong(timestamp: number): string {
	const d = new Date(timestamp);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface ToastState {
	message: string;
	tone: ToastTone;
	autoDismissMs?: number;
}

/** Roles allowed to cancel a sale, while the tenant's profile has not loaded yet. */
const CANCELLING_ROLES = ['admin', 'manager'];

/** Detail of one sale: the device's record first, then the server's view over it. */
export default function TransactionDetailScreen() {
	const router = useRouter();
	// `origin: 'receipt'` when opened from the payment flourish, as a modal: the header then
	// has close on the right instead of back on the left.
	const { id, origin } = useLocalSearchParams<{
		id: string;
		origin?: string;
	}>();
	const isReceipt = origin === 'receipt';
	const { tenant, profile, canCancelSale } = useAuth();
	const grids = useLoadedSellGrids();
	const names = useMemo(() => productNamesFromGrids(grids), [grids]);
	const { sale: rawSale, loading, error, reload } = useSale(id, names);
	const sale = useMemo(
		() => (rawSale ? withNames(rawSale, names) : null),
		[rawSale, names],
	);
	const [toast, setToast] = useState<ToastState | null>(null);
	const [verifying, setVerifying] = useState(false);
	const [cancelling, setCancelling] = useState(false);

	const canCancel = profile
		? canCancelSale
		: (tenant?.roles.some((role) => CANCELLING_ROLES.includes(role)) ??
			false);

	const showToast = useCallback(
		(message: string, tone: ToastTone = 'error', autoDismissMs?: number) =>
			setToast({ message, tone, autoDismissMs }),
		[],
	);
	const dismissToast = useCallback(() => setToast(null), []);

	const copy = useCallback(
		async (value: string) => {
			await Clipboard.setStringAsync(value);
			hapticLongPress();
			showToast('Copié', 'success', 1500);
		},
		[showToast],
	);

	// Asks the server to settle against SumUp first, then reads the sale back.
	const verify = useCallback(async () => {
		if (!sale) {
			return;
		}
		setVerifying(true);
		try {
			await orderService.reconcile().catch(() => undefined);
			const remote = await orderService.getSale(sale.id);
			const merged = mergeSale(remote, sale, sale.tenantId, names);
			if (merged.status !== sale.status) {
				await transactionStore
					.update(sale.id, { status: merged.status })
					.catch(() => false);
			}
			reload();
			if (
				merged.status === 'unconfirmed' ||
				merged.status === 'pending'
			) {
				showToast(
					'Toujours en attente : SumUp n’a pas encore réglé cette vente.',
					'info',
				);
			} else {
				hapticSuccess();
				showToast('Vente synchronisée', 'success', 2000);
			}
		} catch (e) {
			showToast(
				e instanceof ApiError
					? e.message
					: 'La vente n’a pas pu être vérifiée.',
			);
		} finally {
			setVerifying(false);
		}
	}, [sale, names, reload, showToast]);

	const cancelSale = useCallback(() => {
		if (!sale) {
			return;
		}
		const amount = formatEuros(sale.amountCents);
		Alert.alert(
			'Annuler la vente ?',
			`La vente de ${amount} en espèces sera annulée. Rendez ${amount} au client.`,
			[
				{ text: 'Retour', style: 'cancel' },
				{
					text: 'Annuler la vente',
					style: 'destructive',
					onPress: async () => {
						setCancelling(true);
						try {
							await refundSale(sale);
							hapticSuccess();
							showToast('Vente annulée', 'success', 2000);
							reload();
						} catch (e) {
							hapticError();
							if (e instanceof ApiError && e.isForbidden) {
								showToast(
									'Vous n’avez pas le droit d’annuler une vente dans cette association.',
								);
							} else {
								showToast(
									e instanceof ApiError
										? e.message
										: 'La vente n’a pas pu être annulée.',
								);
							}
						} finally {
							setCancelling(false);
						}
					},
				},
			],
		);
	}, [sale, reload, showToast]);

	let body: ReactNode;
	if (!sale && loading) {
		body = (
			<View style={styles.center}>
				<ActivityIndicator color={COLORS.brand} />
			</View>
		);
	} else if (!sale && error) {
		body = (
			<RetryState
				title="Vente indisponible"
				message={error}
				onRetry={reload}
				retrying={loading}
				pullToRetry
			/>
		);
	} else if (!sale) {
		body = (
			<View style={styles.center}>
				<Text style={styles.empty}>Vente introuvable.</Text>
			</View>
		);
	} else {
		const linesCents = sale.lines.reduce(
			(sum, line) => sum + line.unitCents * line.quantity,
			0,
		);
		const adjustmentCents = sale.amountCents - linesCents;
		const struck = sale.status === 'declined' || sale.status === 'refunded';
		body = (
			<ScrollView
				style={styles.scroll}
				contentContainerStyle={styles.content}
				showsVerticalScrollIndicator={false}
			>
				<View style={styles.amountBlock}>
					<Text
						style={[styles.amount, struck && styles.amountStruck]}
						adjustsFontSizeToFit
						numberOfLines={1}
					>
						{formatEuros(sale.amountCents)}
					</Text>
					<StatusBadge status={sale.status} />
					{sale.status === 'unconfirmed' ||
					sale.status === 'pending' ? (
						<View style={styles.pendingBox}>
							<Text style={styles.pendingText}>
								{sale.status === 'unconfirmed'
									? 'Le client a payé, mais le serveur n’a pas encore enregistré la confirmation.'
									: 'Aucun paiement n’a été confirmé pour cette vente.'}
							</Text>
							<PrimaryButton
								label="Vérifier"
								loadingLabel="Vérification…"
								onPress={verify}
								loading={verifying}
								variant="secondary"
								icon={
									<Ionicons
										name="sync"
										size={20}
										color={COLORS.onBrand}
									/>
								}
							/>
						</View>
					) : null}
				</View>

				{sale.lines.length > 0 && (
					<View>
						<Text
							style={styles.sectionLabel}
							accessibilityRole="header"
						>
							Articles
						</Text>
						<View style={styles.card}>
							{sale.lines.map((line, i) => (
								<View
									key={`${line.productId ?? line.productName}-${line.variantName ?? ''}-${line.unitCents}`}
									style={[
										styles.lineRow,
										i > 0 && styles.lineDivider,
									]}
								>
									<Text style={styles.lineQty}>
										{line.quantity}×
									</Text>
									<View style={styles.lineBody}>
										<Text style={styles.lineName}>
											{line.variantName
												? `${line.productName} (${line.variantName})`
												: line.productName}
										</Text>
										<Text style={styles.lineUnit}>
											{formatEuros(line.unitCents)} /
											unité
										</Text>
									</View>
									<Text style={styles.lineTotal}>
										{formatEuros(
											line.unitCents * line.quantity,
										)}
									</Text>
								</View>
							))}
							{adjustmentCents !== 0 ? (
								<View
									style={[styles.lineRow, styles.lineDivider]}
								>
									<Text
										style={[styles.lineName, styles.flex]}
									>
										Ajustement
									</Text>
									<Text style={styles.lineTotal}>
										{formatEuros(adjustmentCents)}
									</Text>
								</View>
							) : null}
							<View style={[styles.lineRow, styles.totalRow]}>
								<Text style={[styles.totalLabel, styles.flex]}>
									Total
								</Text>
								<Text style={styles.totalValue}>
									{formatEuros(sale.amountCents)}
								</Text>
							</View>
						</View>
					</View>
				)}

				<View style={styles.card}>
					<DetailRow label="Méthode">
						<View style={styles.method}>
							<PaymentMethodIcon
								method={sale.method}
								size={18}
								color={COLORS.brandSecondary}
							/>
							<Text style={styles.value}>
								{paymentMethodLabel(sale.method)}
							</Text>
						</View>
					</DetailRow>
					<View style={styles.divider} />
					<DetailRow label="Date">
						<Text style={styles.value}>
							{formatDateLong(sale.timestamp)}
						</Text>
					</DetailRow>
					<View style={styles.divider} />
					<ReferenceRow
						label="Réf. vente"
						value={sale.id}
						onCopy={copy}
					/>
					{sale.sumupTransactionId ? (
						<>
							<View style={styles.divider} />
							<ReferenceRow
								label="Réf. SumUp"
								value={sale.sumupTransactionId}
								onCopy={copy}
							/>
						</>
					) : null}
				</View>

				{isRefundable(sale) && canCancel ? (
					<PrimaryButton
						label="Annuler la vente"
						loadingLabel="Annulation…"
						onPress={cancelSale}
						loading={cancelling}
						variant="ghost"
						accessibilityHint="Annule cette vente en espèces sur le serveur"
					/>
				) : null}
			</ScrollView>
		);
	}

	return (
		// Own SafeAreaProvider: presented as a full-screen native modal, this container does
		// not inherit the root one, and the header would slide under the notch. Seeded with
		// initialWindowMetrics so the inset is right on the first frame.
		<SafeAreaProvider
			initialMetrics={initialWindowMetrics}
			style={styles.provider}
		>
			<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
				<ScreenHeader
					title="Détail"
					// Opened as a modal after a sale: close on the right, like every modal.
					left={isReceipt ? null : undefined}
					right={
						isReceipt ? (
							<CloseButton onPress={() => router.back()} />
						) : undefined
					}
				/>
				{body}
				<Toast
					message={toast?.message ?? null}
					tone={toast?.tone}
					autoDismissMs={toast?.autoDismissMs}
					onDismiss={dismissToast}
					style={styles.toast}
				/>
			</SafeAreaView>
		</SafeAreaProvider>
	);
}

const BADGES: Record<
	Transaction['status'],
	{
		label: string;
		icon: ComponentProps<typeof Ionicons>['name'];
		fg: string;
		bg: string;
	}
> = {
	approved: {
		label: 'Paiement accepté',
		icon: 'checkmark-circle',
		fg: COLORS.successInk,
		bg: COLORS.successSoft,
	},
	declined: {
		label: 'Paiement refusé',
		icon: 'close-circle',
		fg: COLORS.danger,
		bg: COLORS.dangerSoft,
	},
	unconfirmed: {
		label: 'Payé, en attente de synchronisation',
		icon: 'time',
		fg: COLORS.warningInk,
		bg: COLORS.warningSoft,
	},
	pending: {
		label: 'En attente de paiement',
		icon: 'hourglass',
		fg: COLORS.warningInk,
		bg: COLORS.warningSoft,
	},
	refunded: {
		label: 'Vente annulée',
		icon: 'return-down-back',
		fg: COLORS.inkMuted,
		bg: COLORS.divider,
	},
};

function StatusBadge({ status }: { status: Transaction['status'] }) {
	const { label, icon, fg, bg } = BADGES[status];
	return (
		<View style={[styles.badge, { backgroundColor: bg }]}>
			<Ionicons name={icon} size={18} color={fg} />
			<Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
		</View>
	);
}

function DetailRow({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<View style={styles.detailRow}>
			<Text style={styles.label}>{label}</Text>
			<View style={styles.detailValue}>{children}</View>
		</View>
	);
}

/** Selectable for a partial copy; a long press copies the whole id, for SumUp support. */
function ReferenceRow({
	label,
	value,
	onCopy,
}: {
	label: string;
	value: string;
	onCopy: (value: string) => void;
}) {
	return (
		<Pressable
			onLongPress={() => onCopy(value)}
			accessibilityRole="button"
			accessibilityLabel={`${label} : ${value}`}
			accessibilityHint="Appui long pour copier"
			accessibilityActions={[{ name: 'longpress', label: 'Copier' }]}
			onAccessibilityAction={() => onCopy(value)}
			style={styles.detailRow}
		>
			<Text style={styles.label}>{label}</Text>
			<View style={styles.detailValue}>
				<Text style={styles.reference} numberOfLines={2} selectable>
					{value}
				</Text>
			</View>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	provider: { flex: 1 },
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	flex: { flex: 1 },
	center: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingTop: 80,
	},
	empty: { ...TYPE.body, color: COLORS.inkMuted },
	toast: {
		position: 'absolute',
		left: SPACE.xl,
		right: SPACE.xl,
		bottom: 40,
	},
	scroll: { flex: 1 },
	content: { padding: SPACE.xl, gap: 24 },
	amountBlock: { alignItems: 'center', gap: 10, paddingVertical: SPACE.lg },
	amount: { fontSize: 44, fontFamily: FONT.black, color: COLORS.ink },
	amountStruck: {
		color: COLORS.inkSubtle,
		textDecorationLine: 'line-through',
	},
	badge: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: 999,
		paddingHorizontal: SPACE.md,
		paddingVertical: 5,
	},
	badgeText: { fontSize: 14, fontFamily: FONT.bold, flexShrink: 1 },
	pendingBox: { alignSelf: 'stretch', gap: SPACE.md, marginTop: SPACE.sm },
	pendingText: { ...TYPE.secondary, textAlign: 'center' },
	card: {
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 16,
		paddingHorizontal: SPACE.lg,
	},
	detailRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: SPACE.lg,
		minHeight: MIN_TOUCH,
		paddingVertical: SPACE.lg,
	},
	label: { ...TYPE.body, color: COLORS.inkSubtle },
	detailValue: { flex: 1, alignItems: 'flex-end' },
	method: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
	value: { ...TYPE.bodyBold, textAlign: 'right' },
	reference: { ...TYPE.secondary, color: COLORS.ink, textAlign: 'right' },
	divider: { height: 1, backgroundColor: COLORS.divider },
	sectionLabel: {
		fontSize: 13,
		fontFamily: FONT.bold,
		color: COLORS.brandSecondary,
		textTransform: 'uppercase',
		letterSpacing: 0.8,
		marginBottom: 10,
	},
	lineRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.md,
		paddingVertical: 14,
	},
	lineDivider: { borderTopWidth: 1, borderTopColor: COLORS.divider },
	lineQty: { ...TYPE.bodyBold, minWidth: 34 },
	lineBody: { flex: 1, gap: 2 },
	lineName: TYPE.bodyBold,
	lineUnit: TYPE.caption,
	lineTotal: TYPE.bodyBold,
	totalRow: { borderTopWidth: 1, borderTopColor: COLORS.border },
	totalLabel: TYPE.label,
	totalValue: TYPE.label,
});
