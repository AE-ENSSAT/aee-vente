import LottieView from 'lottie-react-native';
import { memo, type ReactNode, useCallback, useEffect, useRef } from 'react';
import {
	AccessibilityInfo,
	Animated,
	Easing,
	Modal,
	Platform,
	Pressable,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from 'react-native';
import {
	type EdgeInsets,
	useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { formatEuros } from '../money';
import { paymentMethodLabel } from '../paymentMethod';
import { COLORS, HEADER_BUTTON, HEADER_HEIGHT, SPACE, TYPE } from '../theme';
import { CloseButton } from './IconButton';
import type { PaidSale } from './PaymentSheet';
import { PrimaryButton } from './PrimaryButton';

// `progress` is not a native-animated prop, so this wrapper is JS-driven (see CHECK_END).
const AnimatedLottieView = Animated.createAnimatedComponent(LottieView);

const CONFETTI = require('../../../assets/lottie/confetti.json');
const CHECKMARK = require('../../../assets/lottie/checkmark.json');

const MESSAGE_FADE_IN_MS = 400;

/**
 * The checkmark's draw segment: frames 0 → 100 of 180. Driven by `progress` (an absolute
 * seek) rather than play(), which carries no play-state and so survives the native view
 * being recycled across payments — play() leaves it frozen on the third play.
 */
const CHECK_END = 100;
const CHECK_TOTAL_FRAMES = 180;
const CHECK_TARGET = CHECK_END / CHECK_TOTAL_FRAMES;
const CHECK_DURATION_MS = (CHECK_END / 60) * 1000;

/** Timer-driven on purpose: Lottie's `onAnimationFinish` is unreliable on Android. */
const HOLD_MS = 3000;

// Each platform's own dismiss motion: iOS sheets leave on a critically damped spring
// (fast, then settling), Android on Material's accelerate curve.
const slideOut = (value: Animated.Value, toValue: number) =>
	Platform.OS === 'ios'
		? Animated.spring(value, {
				toValue,
				stiffness: 260,
				damping: 32,
				mass: 1,
				overshootClamping: true,
				useNativeDriver: true,
			})
		: Animated.timing(value, {
				toValue,
				duration: 250,
				easing: Easing.bezier(0.3, 0, 1, 1),
				useNativeDriver: true,
			});

/**
 * Renders children above everything in a layer INDEPENDENT of the basket sheet — which is
 * what lets the sheet dismiss behind it unseen. iOS: `FullWindowOverlay` (key window);
 * Android: a `Modal` (its own window, above the sheet's CoordinatorLayout).
 */
function TopLayer({ children }: { children: ReactNode }) {
	if (Platform.OS === 'ios') {
		return <FullWindowOverlay>{children}</FullWindowOverlay>;
	}
	return (
		// Translucent bars, so the flourish covers under both on Android edge-to-edge.
		<Modal
			visible
			transparent
			statusBarTranslucent
			navigationBarTranslucent
			animationType="none"
		>
			{children}
		</Modal>
	);
}

interface Props {
	/** The sale to celebrate, or null to show nothing. */
	sale: PaidSale | null;
	onHidden: () => void;
	/** Opens the sale's detail; the flourish slides away over it. */
	onOpenDetail: (transactionId: string) => void;
}

/** What the seller must still read once the flourish is gone: amount, change, caveats. */
function describe(sale: PaidSale) {
	const title = sale.confirmed
		? 'Paiement accepté !'
		: 'Payé, en attente de synchronisation';
	const summary = `${formatEuros(sale.totalCents)} · ${paymentMethodLabel(sale.method)}`;
	const notes: string[] = [];
	if (sale.totalDiffers) {
		notes.push(
			`Montant ajusté par le serveur (panier : ${formatEuros(sale.basketTotalCents)})`,
		);
	}
	if (sale.tenderedCents !== null) {
		const change = sale.tenderedCents - sale.totalCents;
		notes.push(
			change >= 0
				? `À rendre : ${formatEuros(change)}`
				: `Reste à encaisser : ${formatEuros(-change)}`,
		);
	}
	return { title, summary, notes };
}

/**
 * Full-screen payment-success flourish, opaque and above everything, so the basket can be
 * emptied and its sheet dismissed behind it unseen. Held 3 s with a link to the sale's
 * detail; a tap elsewhere dismisses it at once. It slides down off the screen, then
 * `onHidden` fires.
 */
// memo: the sell screen re-renders while this plays (basket empties, sheet closes), and
// that must not restart the in-flight checkmark.
export const PaymentSuccessOverlay = memo(function PaymentSuccessOverlay({
	sale,
	onHidden,
	onOpenDetail,
}: Props) {
	// Read here: the top layer is its own window, outside the app's SafeAreaProvider.
	const insets = useSafeAreaInsets();
	// Mounted fresh on each show → a guaranteed clean replay (and reset slide) every time.
	if (!sale) {
		return null;
	}
	return (
		<TopLayer>
			<Burst
				sale={sale}
				onHidden={onHidden}
				onOpenDetail={onOpenDetail}
				insets={insets}
			/>
		</TopLayer>
	);
});

/** One play-through of the flourish. Mounted only while visible, so it just runs on mount. */
function Burst({
	sale,
	onHidden,
	onOpenDetail,
	insets,
}: Pick<Props, 'onHidden' | 'onOpenDetail'> & {
	sale: PaidSale;
	insets: EdgeInsets;
}) {
	const { title, summary, notes } = describe(sale);
	const confetti = useRef<LottieView>(null);
	// Set from the first render, so a recycled view never flashes its parked last frame.
	const checkProgress = useRef(new Animated.Value(0)).current;
	const messageOpacity = useRef(new Animated.Value(0)).current;
	const { height } = useWindowDimensions();
	const slide = useRef(new Animated.Value(0)).current;
	const remaining = useRef(new Animated.Value(1)).current;

	// Call the LATEST onHidden, but never let its identity re-run the play-once effect below.
	const onHiddenRef = useRef(onHidden);
	onHiddenRef.current = onHidden;

	// Play exactly once — a double-invoked effect (StrictMode) would restart mid-play.
	const played = useRef(false);
	const leaving = useRef(false);

	const leave = useCallback(() => {
		if (leaving.current) {
			return;
		}
		leaving.current = true;
		slideOut(slide, height).start(({ finished }) => {
			if (finished) {
				onHiddenRef.current();
			}
		});
	}, [slide, height]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: announced once, on show
	useEffect(() => {
		AccessibilityInfo.announceForAccessibility(
			[title, summary, ...notes].join('. '),
		);
	}, []);

	useEffect(() => {
		if (!played.current) {
			played.current = true;
			// reset() first: a recycled view may be parked on its last frame.
			confetti.current?.reset();
			confetti.current?.play();
			// An absolute seek every frame, so no stale play-state can freeze a recycled view.
			Animated.timing(checkProgress, {
				toValue: CHECK_TARGET,
				duration: CHECK_DURATION_MS,
				easing: Easing.linear,
				useNativeDriver: false,
			}).start();
		}
		Animated.timing(messageOpacity, {
			toValue: 1,
			duration: MESSAGE_FADE_IN_MS,
			useNativeDriver: true,
		}).start();

		// Hold, then slide away onto the cleared screen. The bar is only the visible countdown.
		Animated.timing(remaining, {
			toValue: 0,
			duration: HOLD_MS,
			easing: Easing.linear,
			useNativeDriver: false,
		}).start();
		const hold = setTimeout(leave, HOLD_MS);
		return () => clearTimeout(hold);
	}, [messageOpacity, checkProgress, remaining, leave]);

	const openDetail = () => {
		if (sale.transactionId) {
			onOpenDetail(sale.transactionId);
		}
		leave();
	};

	return (
		<Animated.View
			style={[styles.overlay, { transform: [{ translateY: slide }] }]}
		>
			{/* Not an accessible element itself, so screen readers reach the buttons. */}
			<Pressable
				style={StyleSheet.absoluteFill}
				onPress={leave}
				accessible={false}
			>
				{/* Opaque white backdrop, so the basket empties behind it unseen. */}
				<View style={styles.flash} />
				<LottieView
					ref={confetti}
					source={CONFETTI}
					loop={false}
					resizeMode="cover"
					style={styles.lottie}
				/>
				{/* One centred block, so nothing leaves a gap once the confetti has fallen. */}
				<View style={styles.content}>
					<AnimatedLottieView
						source={CHECKMARK}
						loop={false}
						resizeMode="contain"
						style={styles.checkmark}
						progress={checkProgress}
					/>
					<Animated.View
						style={[styles.message, { opacity: messageOpacity }]}
					>
						<Text style={styles.title}>{title}</Text>
						<Text style={styles.summary}>{summary}</Text>
						{notes.map((note) => (
							<Text key={note} style={styles.note}>
								{note}
							</Text>
						))}
						{sale.transactionId ? (
							<PrimaryButton
								label="Détail de la transaction"
								onPress={openDetail}
								style={styles.detail}
							/>
						) : null}
					</Animated.View>
				</View>
				{/* Where every header puts close: the shared bar's right slot. */}
				<View
					style={[
						styles.close,
						{
							top:
								insets.top +
								(HEADER_HEIGHT - HEADER_BUTTON) / 2,
						},
					]}
				>
					<CloseButton onPress={leave} />
				</View>
				<View
					style={[styles.timerTrack, { bottom: insets.bottom + 4 }]}
					accessibilityElementsHidden
					importantForAccessibility="no-hide-descendants"
				>
					<Animated.View
						style={[
							styles.timerFill,
							{
								width: remaining.interpolate({
									inputRange: [0, 1],
									// Fills left to right as the time runs out.
									outputRange: ['100%', '0%'],
								}),
							},
						]}
					/>
				</View>
			</Pressable>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	overlay: {
		...StyleSheet.absoluteFill,
		backgroundColor: 'transparent',
	},
	flash: { ...StyleSheet.absoluteFill, backgroundColor: COLORS.surface },
	lottie: { ...StyleSheet.absoluteFill },
	content: {
		...StyleSheet.absoluteFill,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 30,
	},
	checkmark: { width: 160, height: 160 },
	message: { alignSelf: 'stretch', alignItems: 'center', gap: 8 },
	title: { ...TYPE.title, fontSize: 24, textAlign: 'center' },
	summary: { ...TYPE.total, textAlign: 'center' },
	note: { ...TYPE.label, color: COLORS.inkMuted, textAlign: 'center' },
	detail: { alignSelf: 'stretch', marginTop: 24 },
	close: { position: 'absolute', right: SPACE.lg },
	timerTrack: {
		position: 'absolute',
		left: 30,
		right: 30,
		height: 4,
		borderRadius: 2,
		backgroundColor: COLORS.divider,
		overflow: 'hidden',
	},
	timerFill: { height: '100%', backgroundColor: COLORS.brand },
});
