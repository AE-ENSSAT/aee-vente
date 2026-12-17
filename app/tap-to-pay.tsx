import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
	ActivityIndicator,
	Platform,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
	isTapToPayIosTooOld,
	TAP_TO_PAY_UPDATE_IOS_MESSAGE,
} from '@/src/presentation/checkout/tapToPaySupport';
import { PrimaryButton } from '@/src/presentation/components/PrimaryButton';
import { ScreenHeader } from '@/src/presentation/components/ScreenHeader';
import { Toast } from '@/src/presentation/components/Toast';
import { useSumUp } from '@/src/presentation/sumup/SumUpContext';
import { COLORS, FONT, TYPE } from '@/src/presentation/theme';

const IS_IOS = Platform.OS === 'ios';

/** `checking` until the device answers; `unknown` when it couldn't (activation stays offered). */
type Readiness = 'checking' | 'unknown' | 'unavailable' | 'inactive' | 'ready';

/**
 * Tap to Pay on iPhone help screen — the always-available merchant education Apple's
 * checklist expects outside the checkout flow (req 4.3), covering contactless cards (4.5),
 * digital wallets (4.6), PIN entry (4.7) and unreadable cards (4.8).
 *
 * "Voir la démonstration" launches Apple's own interactive education (iOS 18+, req 4.1);
 * "Activer Tap to Pay" enables it outside a sale (req 3.6), then presents that education
 * (req 4.2) and invites a first payment (req 3.9). The device is asked on arrival, so an
 * already-activated iPhone goes straight to the "prêt" panel.
 */
export default function TapToPayScreen() {
	const router = useRouter();
	const {
		activateTapToPay,
		presentTapToPayEducation,
		checkTapToPayAvailability,
	} = useSumUp();
	const [busy, setBusy] = useState<null | 'edu' | 'activate'>(null);
	const [readiness, setReadiness] = useState<Readiness>(
		IS_IOS && isTapToPayIosTooOld() ? 'unavailable' : 'checking',
	);
	const [notice, setNotice] = useState<string | null>(null);

	useEffect(() => {
		if (!IS_IOS || isTapToPayIosTooOld()) {
			return;
		}
		let live = true;
		checkTapToPayAvailability()
			.then((a) => {
				if (live) {
					setReadiness(
						!a.available
							? 'unavailable'
							: a.activated
								? 'ready'
								: 'inactive',
					);
				}
			})
			.catch(() => {
				if (live) {
					setReadiness('unknown');
				}
			});
		return () => {
			live = false;
		};
	}, [checkTapToPayAvailability]);

	const showDemo = async () => {
		setBusy('edu');
		setNotice(null);
		try {
			await presentTapToPayEducation();
		} catch {
			setNotice(
				'La démonstration d’Apple nécessite iOS 18 ou une version ultérieure. Les explications ci-dessus décrivent la marche à suivre.',
			);
		} finally {
			setBusy(null);
		}
	};

	const activate = async () => {
		setBusy('activate');
		setNotice(null);
		try {
			const status = await activateTapToPay();
			if (status.activated) {
				setReadiness('ready');
				// Req 4.2: present Apple's education as soon as the T&Cs are accepted.
				// Best-effort (iOS 18+); the written guide above is the fallback.
				try {
					await presentTapToPayEducation();
				} catch {}
			} else {
				setNotice(
					'L’activation n’a pas été finalisée. Vous pourrez réessayer à tout moment.',
				);
			}
		} catch (e) {
			setNotice(
				`Activation impossible : ${e instanceof Error ? e.message : String(e)}`,
			);
		} finally {
			setBusy(null);
		}
	};

	const demoButton = (variant: 'primary' | 'secondary') => (
		<PrimaryButton
			label="Voir la démonstration Apple"
			variant={variant}
			loading={busy === 'edu'}
			onPress={showDemo}
			icon={
				<Ionicons
					name="play-circle-outline"
					size={20}
					color={COLORS.onBrand}
				/>
			}
		/>
	);

	const renderActions = () => {
		if (readiness === 'checking') {
			return (
				<ActivityIndicator
					color={COLORS.brand}
					accessibilityLabel="Vérification de Tap to Pay"
				/>
			);
		}
		if (readiness === 'ready') {
			return (
				<>
					<View style={styles.readyCard}>
						<Ionicons
							name="checkmark-circle"
							size={30}
							color={COLORS.success}
						/>
						<Text
							style={styles.readyTitle}
							accessibilityRole="header"
						>
							Tap to Pay sur iPhone est prêt
						</Text>
						<Text style={styles.readyText}>
							Vous pouvez encaisser un paiement sans contact
							directement avec cet iPhone. Faites un premier essai
							dès maintenant.
						</Text>
					</View>
					<PrimaryButton
						label="Encaisser un paiement"
						variant="primary"
						onPress={() => router.dismissTo('/sell')}
						icon={
							<MaterialIcons
								name="contactless"
								size={22}
								color={COLORS.onBrand}
							/>
						}
					/>
					{demoButton('secondary')}
				</>
			);
		}
		if (readiness === 'unavailable') {
			return (
				<>
					<View style={styles.unavailableCard}>
						<Ionicons
							name="information-circle-outline"
							size={26}
							color={COLORS.inkMuted}
						/>
						<Text style={styles.unavailableText}>
							{isTapToPayIosTooOld()
								? TAP_TO_PAY_UPDATE_IOS_MESSAGE
								: 'Tap to Pay sur iPhone n’est pas disponible sur cet appareil ou pour ce compte SumUp. Utilisez le terminal de paiement ou les espèces.'}
						</Text>
					</View>
					{demoButton('secondary')}
				</>
			);
		}
		return (
			<>
				{demoButton('primary')}
				<PrimaryButton
					label="Activer Tap to Pay sur iPhone"
					variant="secondary"
					loading={busy === 'activate'}
					onPress={activate}
					icon={
						<Ionicons
							name="card-outline"
							size={20}
							color={COLORS.onBrand}
						/>
					}
				/>
				<Text style={styles.note}>
					L’activation ouvre l’écran d’Apple pour accepter les
					conditions de Tap to Pay sur iPhone. Elle n’est demandée
					qu’une seule fois par appareil.
				</Text>
			</>
		);
	};

	return (
		<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
			<ScreenHeader title="Tap to Pay sur iPhone" />

			<ScrollView
				contentContainerStyle={styles.content}
				showsVerticalScrollIndicator={false}
			>
				<Text style={styles.intro}>
					Encaissez une carte bancaire ou un paiement mobile
					directement avec votre iPhone, sans terminal, grâce à Tap to
					Pay sur iPhone.
				</Text>

				<Text style={styles.sectionLabel} accessibilityRole="header">
					Comment encaisser
				</Text>

				<EduRow
					icon={
						<MaterialIcons
							name="contactless"
							size={24}
							color={COLORS.brand}
						/>
					}
					title="Cartes sans contact"
					text="Présentez la carte sans contact du client à plat contre le haut de l'iPhone, près de l'appareil photo, et maintenez-la jusqu'à la confirmation."
				/>
				<EduRow
					icon={
						<Ionicons
							name="phone-portrait-outline"
							size={24}
							color={COLORS.brand}
						/>
					}
					title="Apple Pay et portefeuilles numériques"
					text="Le client peut aussi payer avec Apple Pay ou un autre portefeuille numérique (iPhone ou Apple Watch) de la même manière, en approchant son appareil."
				/>
				<EduRow
					icon={
						<Ionicons
							name="keypad-outline"
							size={24}
							color={COLORS.brand}
						/>
					}
					title="Saisie du code PIN"
					text="Pour certains paiements (notamment au-dessus de 50 €), le client saisit son code PIN sur l'écran de l'iPhone. Un mode d'accessibilité est proposé pour la saisie du code."
				/>
				<EduRow
					icon={
						<Ionicons
							name="bluetooth-outline"
							size={24}
							color={COLORS.brand}
						/>
					}
					title="Si une carte ne peut pas être lue"
					text="Si le paiement sans contact échoue, utilisez le terminal de paiement Bluetooth ou un autre moyen (espèces) comme solution de repli."
				/>

				{IS_IOS && (
					<View style={styles.actions}>
						<Toast
							message={notice}
							tone="info"
							onDismiss={() => setNotice(null)}
						/>
						{renderActions()}
					</View>
				)}
			</ScrollView>
		</SafeAreaView>
	);
}

function EduRow({
	icon,
	title,
	text,
}: {
	icon: React.ReactNode;
	title: string;
	text: string;
}) {
	return (
		<View style={styles.row} accessible>
			<View style={styles.rowIcon}>{icon}</View>
			<View style={styles.rowBody}>
				<Text style={styles.rowTitle}>{title}</Text>
				<Text style={styles.rowText}>{text}</Text>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	content: { padding: 20, gap: 14, paddingBottom: 40 },
	intro: {
		...TYPE.body,
		fontSize: 16,
		color: COLORS.inkMuted,
		lineHeight: 23,
	},
	sectionLabel: {
		fontSize: 13,
		fontFamily: FONT.bold,
		color: COLORS.brandSecondary,
		textTransform: 'uppercase',
		letterSpacing: 0.8,
		marginTop: 6,
	},
	row: {
		flexDirection: 'row',
		gap: 14,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 14,
		padding: 16,
	},
	rowIcon: { width: 28, alignItems: 'center', paddingTop: 2 },
	rowBody: { flex: 1, gap: 4 },
	rowTitle: TYPE.label,
	rowText: { ...TYPE.secondary, lineHeight: 20 },
	actions: { gap: 10, marginTop: 10 },
	readyCard: {
		alignItems: 'center',
		gap: 8,
		backgroundColor: COLORS.successSoft,
		borderWidth: 1,
		borderColor: COLORS.successBorder,
		borderRadius: 14,
		padding: 18,
		marginBottom: 2,
	},
	readyTitle: {
		...TYPE.headline,
		color: COLORS.successInk,
		textAlign: 'center',
	},
	readyText: {
		...TYPE.secondary,
		color: COLORS.info,
		textAlign: 'center',
		lineHeight: 20,
	},
	unavailableCard: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 14,
		padding: 16,
	},
	unavailableText: { ...TYPE.secondary, flex: 1, lineHeight: 20 },
	note: {
		...TYPE.caption,
		lineHeight: 18,
		textAlign: 'center',
		paddingHorizontal: 8,
		marginTop: 2,
	},
});
