import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';
import {
	ActivityIndicator,
	Alert,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { useBasket } from '@/src/presentation/basket/BasketContext';
import { usePaymentMethods } from '@/src/presentation/checkout/usePaymentMethods';
import { ScreenHeader } from '@/src/presentation/components/ScreenHeader';
import { Toast } from '@/src/presentation/components/Toast';
import {
	type SumUpStatus,
	useSumUp,
} from '@/src/presentation/sumup/SumUpContext';
import { COLORS, FONT, TYPE } from '@/src/presentation/theme';

/** Roles as the API names them, in the wording a seller would recognise. */
const ROLE_LABELS: Record<string, string> = {
	admin: 'Administrateur',
	manager: 'Gestionnaire',
	vendeur: 'Vendeur',
	member: 'Membre',
};

const READER_STATUS: Record<SumUpStatus, string | null> = {
	idle: null,
	connecting: 'Connexion au compte SumUp…',
	ready: 'Compte SumUp connecté',
	unavailable: 'Aucun compte SumUp pour cette association',
	error: 'Connexion SumUp impossible. Touchez pour réessayer',
};

/**
 * Account / settings screen: the seller, then history, the payment hardware, the
 * association picker, and — last — sign out.
 */
export default function SettingsScreen() {
	const router = useRouter();
	const navigation = useNavigation();
	const { itemCount } = useBasket();
	const { profile, tenant, user, signOut } = useAuth();
	const methods = usePaymentMethods();
	const sumup = useSumUp();
	const [signingOut, setSigningOut] = useState(false);
	const [openingReader, setOpeningReader] = useState(false);
	const [readerError, setReaderError] = useState<string | null>(null);
	const readerBusy = useRef(false);

	const disconnect = async () => {
		setSigningOut(true);
		await signOut();
		// RESET rather than replace, so the login screen becomes a fresh root and a back
		// gesture can't return to the app.
		// Cast: expo-router types `reset` route names as `never` for a generic param list.
		navigation.reset({ index: 0, routes: [{ name: 'index' as never }] });
	};

	const confirmSignOut = () => {
		if (signingOut) {
			return;
		}
		Alert.alert(
			'Se déconnecter ?',
			itemCount > 0 ? 'Le panier en cours sera vidé.' : undefined,
			[
				{ text: 'Annuler', style: 'cancel' },
				{
					text: 'Se déconnecter',
					style: 'destructive',
					onPress: disconnect,
				},
			],
		);
	};

	const openReader = async () => {
		if (sumup.status === 'error') {
			sumup.retry();
			return;
		}
		if (readerBusy.current) {
			return;
		}
		readerBusy.current = true;
		setOpeningReader(true);
		setReaderError(null);
		try {
			await sumup.openReaderSettings();
		} catch (e) {
			setReaderError(
				e instanceof Error
					? e.message
					: "Impossible d'ouvrir les réglages du lecteur.",
			);
		} finally {
			readerBusy.current = false;
			setOpeningReader(false);
		}
	};

	// The API knows sellers only by their login handle; the real name lives in Keycloak.
	// The chain degrades a step at a time, so the header is never blank.
	const sellerName =
		[user?.givenName, user?.familyName].filter(Boolean).join(' ') ||
		user?.name ||
		user?.username ||
		profile?.username ||
		'Vendeur';
	const sellerRole =
		profile?.roles.map((role) => ROLE_LABELS[role] ?? role).join(' · ') ??
		null;

	return (
		<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
			<ScreenHeader title="Réglages" />

			<ScrollView
				contentContainerStyle={styles.content}
				showsVerticalScrollIndicator={false}
			>
				<View style={styles.profile}>
					<View style={styles.avatar}>
						<Ionicons
							name="person"
							size={34}
							color={COLORS.onBrand}
						/>
					</View>
					<View style={styles.profileText}>
						<Text style={styles.name}>{sellerName}</Text>
						{sellerRole ? (
							<Text style={styles.role}>{sellerRole}</Text>
						) : null}
						{tenant ? (
							<Text style={styles.tenant}>{tenant.name}</Text>
						) : null}
					</View>
				</View>

				<View style={styles.menu}>
					<MenuRow
						icon={
							<Ionicons
								name="receipt-outline"
								size={22}
								color={COLORS.brand}
							/>
						}
						label="Historique des transactions"
						onPress={() => router.push('/transactions')}
					/>
					{methods.includes('bluetoothCardReader') && (
						<MenuRow
							icon={
								<MaterialIcons
									name="point-of-sale"
									size={22}
									color={COLORS.brand}
								/>
							}
							label="Lecteur de carte SumUp"
							subtitle={READER_STATUS[sumup.status]}
							subtitleTone={
								sumup.status === 'error' ? 'danger' : 'muted'
							}
							busy={
								openingReader || sumup.status === 'connecting'
							}
							onPress={openReader}
							accessibilityHint={
								sumup.status === 'error'
									? 'Relance la connexion SumUp'
									: 'Ouvre les réglages du lecteur Bluetooth'
							}
						/>
					)}
					{/* Tap to Pay on iPhone is iOS-only — hide it on Android. */}
					{Platform.OS === 'ios' && (
						<MenuRow
							icon={
								<MaterialIcons
									name="contactless"
									size={22}
									color={COLORS.brand}
								/>
							}
							label="Tap to Pay sur iPhone"
							onPress={() => router.push('/tap-to-pay')}
						/>
					)}
					{/* Always available, even to a seller who belongs to a single
					    association: the picker is also where an invite code joins
					    another one. */}
					<MenuRow
						icon={
							<Ionicons
								name="swap-horizontal-outline"
								size={22}
								color={COLORS.brand}
							/>
						}
						label="Changer d'association"
						subtitle={tenant ? `Actuelle : ${tenant.name}` : null}
						onPress={() => router.push('/tenant')}
					/>
				</View>

				<Toast
					message={readerError}
					onDismiss={() => setReaderError(null)}
				/>

				<MenuRow
					icon={
						<Ionicons
							name="log-out-outline"
							size={22}
							color={COLORS.danger}
						/>
					}
					label="Se déconnecter"
					destructive
					busy={signingOut}
					onPress={confirmSignOut}
				/>
			</ScrollView>
		</SafeAreaView>
	);
}

function MenuRow({
	icon,
	label,
	subtitle,
	subtitleTone = 'muted',
	onPress,
	destructive,
	busy,
	accessibilityHint,
}: {
	icon: ReactNode;
	label: string;
	subtitle?: string | null;
	subtitleTone?: 'muted' | 'danger';
	onPress: () => void;
	destructive?: boolean;
	busy?: boolean;
	accessibilityHint?: string;
}) {
	return (
		<Pressable
			onPress={onPress}
			disabled={busy}
			style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
			accessibilityRole="button"
			accessibilityLabel={subtitle ? `${label}, ${subtitle}` : label}
			accessibilityHint={accessibilityHint}
			accessibilityState={{ busy: !!busy, disabled: !!busy }}
		>
			<View style={styles.rowIcon}>{icon}</View>
			<View style={styles.rowText}>
				<Text
					style={[
						styles.rowLabel,
						destructive && styles.rowLabelDanger,
					]}
				>
					{label}
				</Text>
				{subtitle ? (
					<Text
						style={[
							styles.rowSubtitle,
							subtitleTone === 'danger' && styles.rowLabelDanger,
						]}
					>
						{subtitle}
					</Text>
				) : null}
			</View>
			{busy ? (
				<ActivityIndicator
					color={destructive ? COLORS.danger : COLORS.brand}
				/>
			) : (
				!destructive && (
					<Ionicons
						name="chevron-forward"
						size={20}
						color={COLORS.inkFaint}
					/>
				)
			)}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	content: { padding: 20, gap: 22, paddingBottom: 40 },
	profile: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 16,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 16,
		padding: 18,
	},
	avatar: {
		width: 64,
		height: 64,
		borderRadius: 32,
		backgroundColor: COLORS.brand,
		alignItems: 'center',
		justifyContent: 'center',
	},
	profileText: { flex: 1, gap: 3 },
	name: TYPE.title,
	role: TYPE.secondary,
	tenant: { ...TYPE.caption, fontFamily: FONT.bold },
	menu: { gap: 10 },
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 14,
		backgroundColor: COLORS.surface,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 14,
		paddingHorizontal: 16,
		paddingVertical: 16,
	},
	rowPressed: { opacity: 0.6 },
	rowIcon: { width: 26, alignItems: 'center' },
	rowText: { flex: 1, gap: 2 },
	rowLabel: TYPE.label,
	rowSubtitle: TYPE.caption,
	rowLabelDanger: { color: COLORS.danger },
});
