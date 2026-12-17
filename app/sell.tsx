import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	ActivityIndicator,
	BackHandler,
	Keyboard,
	type NativeScrollEvent,
	type NativeSyntheticEvent,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	StyleSheet,
	Text,
	TextInput,
	useWindowDimensions,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Product } from '@/src/domain/models';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import {
	useBasket,
	useBasketActions,
} from '@/src/presentation/basket/BasketContext';
import { isTapToPayIosTooOld } from '@/src/presentation/checkout/tapToPaySupport';
import { useCheckout } from '@/src/presentation/checkout/useCheckout';
import { usePaymentMethodsState } from '@/src/presentation/checkout/usePaymentMethods';
import { BasketFab } from '@/src/presentation/components/BasketFab';
import { BasketSheet } from '@/src/presentation/components/BasketSheet';
import { GridTabs } from '@/src/presentation/components/GridTabs';
import { IconButton } from '@/src/presentation/components/IconButton';
import {
	type PaidSale,
	PaymentSheet,
} from '@/src/presentation/components/PaymentSheet';
import { PaymentSuccessOverlay } from '@/src/presentation/components/PaymentSuccessOverlay';
import { ProductDetailSheet } from '@/src/presentation/components/ProductDetailSheet';
import { RetryState } from '@/src/presentation/components/RetryState';
import { SearchResults } from '@/src/presentation/components/SearchResults';
import { SellGrid } from '@/src/presentation/components/SellGrid';
import { Toast } from '@/src/presentation/components/Toast';
import {
	hapticAdd,
	hapticError,
	hapticLongPress,
	hapticRefresh,
	hapticSuccess,
} from '@/src/presentation/haptics';
import { searchCatalog } from '@/src/presentation/sell/searchCatalog';
import { useSellGrids } from '@/src/presentation/sell/useSellGrids';
import { useSumUp } from '@/src/presentation/sumup/SumUpContext';
import {
	APP_MARGIN,
	BOTTOM_GAP,
	COLORS,
	FAB_GAP,
	FAB_SIZE,
	MAX_FONT_SCALE,
	SPACE,
	TYPE,
} from '@/src/presentation/theme';
import { useBottomSpace } from '@/src/presentation/useBottomSpace';

/** The sell page: grid selector + product grid, with the floating basket + sheet. */
export default function SellScreen() {
	const {
		grids,
		loading,
		error,
		unreachable,
		refreshing,
		refresh,
		dismissError,
	} = useSellGrids();
	const { itemCount, totalCents, productQuantities } = useBasket();
	const { addProduct, clear } = useBasketActions();
	const { canSell } = useAuth();
	const { width } = useWindowDimensions();
	const router = useRouter();
	// Enough scroll room for the last row to clear the floating basket button.
	const fabBottom = useBottomSpace(FAB_GAP);
	const gridBottomInset = fabBottom + FAB_SIZE;
	// While searching the basket button is hidden, so only the system bar needs clearing.
	const searchBottomInset = useBottomSpace(BOTTOM_GAP);
	const pagerRef = useRef<ScrollViewInstance>(null);
	const [selectedId, setSelectedId] = useState<string>('');
	const [basketOpen, setBasketOpen] = useState(false);
	const [paymentOpen, setPaymentOpen] = useState(false);
	// While set the flourish covers the app, and the basket empties behind it, unseen.
	const [paidSale, setPaidSale] = useState<PaidSale | null>(null);
	const [detailProduct, setDetailProduct] = useState<Product | null>(null);
	// Null while not searching; an empty string is an open, still-blank search.
	const [query, setQuery] = useState<string | null>(null);
	const searching = query !== null;
	const hits = useMemo(
		() => (query ? searchCatalog(grids, query) : []),
		[grids, query],
	);
	const closeSearch = useCallback(() => setQuery(null), []);

	// Android's back button leaves the search before it leaves the screen.
	useEffect(() => {
		if (!searching) {
			return;
		}
		const sub = BackHandler.addEventListener('hardwareBackPress', () => {
			closeSearch();
			return true;
		});
		return () => sub.remove();
	}, [searching, closeSearch]);

	// A product with variants opens its detail sheet; a plain one goes straight in.
	const tapProduct = useCallback(
		(product: Product) => {
			if (product.variants?.length) {
				setDetailProduct(product);
			} else {
				hapticAdd();
				addProduct(product);
			}
		},
		[addProduct],
	);

	const openDetail = useCallback((product: Product) => {
		hapticLongPress();
		setDetailProduct(product);
	}, []);

	// Buzz the moment the pull fires: on Android the grid doesn't move, so the spinner is
	// the only sign anything happened.
	const reloadGrids = useCallback(() => {
		hapticRefresh();
		refresh();
	}, [refresh]);

	// With a catalogue on screen, an error can only be a failed refresh: the till keeps
	// selling on the old prices, so say so rather than fail silently.
	const refreshFailed = !!error && grids.length > 0;
	useEffect(() => {
		if (refreshFailed) {
			hapticError();
		}
	}, [refreshFailed]);

	const openBasket = useCallback(() => setBasketOpen(true), []);
	const openPayment = useCallback(() => setPaymentOpen(true), []);

	// Pop the flourish first, then — deferred a frame, so the overlay is already up — empty
	// the basket and close the sheet behind it, unseen.
	const handlePaid = useCallback(
		(sale: PaidSale) => {
			hapticSuccess();
			setPaidSale(sale);
			requestAnimationFrame(() => {
				clear();
				setPaymentOpen(false);
				setBasketOpen(false);
			});
		},
		[clear],
	);

	const handleHidden = useCallback(() => setPaidSale(null), []);

	// "Tap to Pay" on the basket bar: the usual way to pay, so one tap charges the basket.
	const { methods } = usePaymentMethodsState();
	const { status: sumUpStatus } = useSumUp();
	const quick = useCheckout((_id, sale) =>
		handlePaid({ ...sale, tenderedCents: null }),
	);
	const tapToPayOffered =
		canSell &&
		!!methods?.includes('tapToPay') &&
		sumUpStatus !== 'unavailable' &&
		!isTapToPayIosTooOld();
	const payByTapToPay = useCallback(() => {
		quick.checkout('tapToPay');
	}, [quick.checkout]);

	// Sheets are presented above the stack, so close them for the pushed screen to show.
	const openTapToPay = useCallback(() => {
		setPaymentOpen(false);
		setBasketOpen(false);
		router.push('/tap-to-pay');
	}, [router]);

	// Opened from the flourish, as a modal over the sell page.
	const openSaleDetail = useCallback(
		(id: string) =>
			router.push({
				pathname: '/transaction/[id]',
				params: { id, origin: 'receipt' },
			}),
		[router],
	);

	const tabs = useMemo(
		() => grids.map((g) => ({ id: g.id, name: g.name })),
		[grids],
	);

	// Default to the first grid once loaded.
	useEffect(() => {
		if (grids.length && !grids.some((g) => g.id === selectedId)) {
			setSelectedId(grids[0].id);
		}
	}, [grids, selectedId]);

	const selectTab = useCallback(
		(id: string) => {
			setSelectedId(id);
			const index = grids.findIndex((g) => g.id === id);
			if (index >= 0) {
				pagerRef.current?.scrollTo({
					x: index * width,
					animated: true,
				});
			}
		},
		[grids, width],
	);

	const onPagerScrollEnd = useCallback(
		(e: NativeSyntheticEvent<NativeScrollEvent>) => {
			const index = Math.round(e.nativeEvent.contentOffset.x / width);
			const id = grids[index]?.id;
			if (id) {
				setSelectedId(id);
			}
		},
		[grids, width],
	);

	const renderBody = () => {
		if (loading) {
			return (
				<View style={styles.center}>
					<ActivityIndicator color={COLORS.brand} />
				</View>
			);
		}
		if (error && !grids.length) {
			return (
				<RetryState
					title={
						unreachable
							? 'Serveur injoignable'
							: 'Catalogue indisponible'
					}
					message={
						unreachable
							? 'Vérifiez la connexion du téléphone puis réessayez.'
							: error
					}
					onRetry={refresh}
					retrying={refreshing}
					pullToRetry
				/>
			);
		}
		if (!grids.length) {
			return (
				<RetryState
					icon="grid-outline"
					title="Aucune grille de vente pour cette association"
					message="Créez-en une dans le back-office, puis actualisez."
					retryLabel="Actualiser"
					onRetry={refresh}
					retrying={refreshing}
					pullToRetry
				/>
			);
		}
		return (
			<View style={styles.body}>
				<GridTabs
					tabs={tabs}
					selectedId={selectedId}
					onSelect={selectTab}
				/>
				<View style={styles.body}>
					<ScrollView
						ref={pagerRef}
						horizontal
						pagingEnabled
						showsHorizontalScrollIndicator={false}
						onMomentumScrollEnd={onPagerScrollEnd}
						style={styles.body}
					>
						{grids.map((g) => (
							<View key={g.id} style={{ width }}>
								<SellGrid
									grid={g}
									quantities={productQuantities}
									onSelectProduct={tapProduct}
									onLongPressProduct={openDetail}
									bottomInset={gridBottomInset}
									refreshing={refreshing}
									onRefresh={reloadGrids}
								/>
							</View>
						))}
					</ScrollView>
					<Toast
						message={
							refreshFailed
								? 'Catalogue non mis à jour. Tirez pour réessayer'
								: null
						}
						onDismiss={dismissError}
						action={{ label: 'Réessayer', onPress: reloadGrids }}
						style={styles.toast}
					/>
				</View>
				{/* Laid over the pager rather than swapped for it: unmounting the pager would
				    reset it to the first page while the old pill stayed selected. */}
				{searching ? (
					<View style={styles.searchLayer}>
						<SearchResults
							query={query}
							hits={hits}
							bottomInset={searchBottomInset}
						/>
					</View>
				) : null}
			</View>
		);
	};

	return (
		<SafeAreaView style={styles.safe} edges={['top']}>
			{searching ? (
				<View style={styles.header}>
					<View style={styles.searchField}>
						<Ionicons
							name="search"
							size={18}
							color={COLORS.inkSubtle}
						/>
						<TextInput
							value={query}
							onChangeText={setQuery}
							placeholder="Produit ou variante"
							placeholderTextColor={COLORS.placeholder}
							accessibilityLabel="Rechercher un produit"
							autoFocus
							autoCorrect={false}
							returnKeyType="search"
							// Results are live; "Rechercher" just drops the keyboard to show them.
							onSubmitEditing={Keyboard.dismiss}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
							style={styles.searchInput}
						/>
						{query ? (
							<Pressable
								onPress={() => setQuery('')}
								accessibilityRole="button"
								accessibilityLabel="Effacer la recherche"
								hitSlop={12}
							>
								<Ionicons
									name="close-circle"
									size={18}
									color={COLORS.inkSubtle}
								/>
							</Pressable>
						) : null}
					</View>
					<Pressable
						onPress={closeSearch}
						hitSlop={SPACE.sm}
						accessibilityRole="button"
						accessibilityLabel="Fermer la recherche"
					>
						<Text
							style={styles.cancel}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
						>
							Annuler
						</Text>
					</Pressable>
				</View>
			) : (
				<View style={styles.header}>
					<Text
						style={styles.title}
						accessibilityRole="header"
						maxFontSizeMultiplier={MAX_FONT_SCALE}
					>
						AEE Vente
					</Text>
					<View style={styles.actions}>
						<IconButton
							icon="search-outline"
							tone="brand"
							accessibilityLabel="Rechercher un produit"
							onPress={() => setQuery('')}
							disabled={!grids.length}
						/>
						{/* Account / settings menu: seller profile, transaction history, the
						    Tap to Pay on iPhone help page (req 4.3), and sign out. */}
						<IconButton
							icon="settings-outline"
							tone="brand"
							accessibilityLabel="Réglages"
							onPress={() => router.push('/settings')}
						/>
					</View>
				</View>
			)}

			{renderBody()}

			{searching ? null : (
				<>
					<Toast
						message={quick.error}
						onDismiss={quick.dismissError}
						style={[
							styles.quickError,
							{ bottom: fabBottom + FAB_SIZE + SPACE.md },
						]}
					/>
					<BasketFab
						count={itemCount}
						totalCents={totalCents}
						onOpenBasket={openBasket}
						onPay={canSell ? openPayment : undefined}
						onTapToPay={tapToPayOffered ? payByTapToPay : undefined}
						tapToPayBusy={quick.busy}
					/>
				</>
			)}
			<BasketSheet
				visible={basketOpen}
				onClose={() => setBasketOpen(false)}
				onOpenProduct={setDetailProduct}
				onCheckout={openPayment}
			/>
			<PaymentSheet
				visible={paymentOpen}
				onClose={() => setPaymentOpen(false)}
				onPaid={handlePaid}
				onOpenTapToPay={openTapToPay}
			/>
			<ProductDetailSheet
				product={detailProduct}
				onClose={() => setDetailProduct(null)}
			/>
			{/* A window-level layer above everything (iOS FullWindowOverlay / Android Modal),
			    independent of the basket sheet — so the sheet closes behind it, unseen. */}
			<PaymentSuccessOverlay
				sale={paidSale}
				onHidden={handleHidden}
				onOpenDetail={openSaleDetail}
			/>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	body: { flex: 1 },
	header: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: APP_MARGIN,
		paddingTop: APP_MARGIN,
		paddingBottom: APP_MARGIN,
	},
	title: { ...TYPE.display, letterSpacing: 0.3 },
	actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
	searchField: {
		flex: 1,
		flexDirection: 'row',
		alignItems: 'center',
		gap: SPACE.sm,
		// The header bar's height is the 40pt icon buttons; matching it keeps the bar
		// from jumping when the search opens.
		minHeight: 40,
		marginRight: SPACE.md,
		paddingHorizontal: SPACE.md,
		borderRadius: 12,
		backgroundColor: COLORS.surface,
	},
	searchInput: {
		...TYPE.body,
		flex: 1,
		paddingVertical: SPACE.xs,
		fontSize: 16,
	},
	cancel: { ...TYPE.bodyBold, color: COLORS.brand },
	center: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		padding: 24,
	},
	toast: {
		position: 'absolute',
		top: 0,
		left: APP_MARGIN,
		right: APP_MARGIN,
	},
	quickError: { position: 'absolute', left: SPACE.lg, right: SPACE.lg },
	searchLayer: {
		...StyleSheet.absoluteFill,
		backgroundColor: COLORS.canvas,
	},
});
