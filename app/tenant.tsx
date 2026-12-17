import { Ionicons } from '@expo/vector-icons';
import { useCanGoBack, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import {
	ActivityIndicator,
	Alert,
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { MyTenantDto } from '@/src/api';
import { ApiError } from '@/src/api/errors';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { useBasket } from '@/src/presentation/basket/BasketContext';
import { ScreenHeader } from '@/src/presentation/components/ScreenHeader';
import { COLORS, FONT, MIN_TOUCH, TYPE } from '@/src/presentation/theme';

/** Roles as the API names them, in the wording a seller would recognise. */
const ROLE_LABELS: Record<string, string> = {
	admin: 'Administrateur',
	manager: 'Gestionnaire',
	vendeur: 'Vendeur',
	member: 'Membre',
};

const rolesLabel = (roles: MyTenantDto['roles']): string =>
	roles.map((role) => ROLE_LABELS[role] ?? role).join(' · ');

const NO_SELL_RIGHTS =
	"Vous n'avez pas les droits de vente dans cette association.";

const messageOf = (e: unknown): string =>
	e instanceof Error ? e.message : String(e);

/** The server's join errors are English validation text; these are the ones a seller hits. */
function joinErrorMessage(e: unknown): string {
	if (e instanceof ApiError && !e.isUnreachable) {
		if (e.status === 400 || e.status === 404) {
			return "Code d'invitation invalide ou expiré.";
		}
		if (e.status === 409) {
			return 'Vous êtes déjà membre de cette association.';
		}
	}
	return messageOf(e);
}

/**
 * Association picker, shown after **every** sign-in: every API call is scoped to one tenant,
 * and the POS is handed between sellers, so which association a shift's takings land in is
 * worth one tap — even with a single membership. Only a resumed session skips it.
 *
 * It doubles as the way in for a seller who belongs to none: an invite code joins one.
 */
export default function TenantScreen() {
	const router = useRouter();
	const navigation = useNavigation();
	const {
		tenants,
		tenant,
		user,
		profile,
		canSellIn,
		selectTenant,
		joinTenant,
		signOut,
	} = useAuth();
	const { itemCount } = useBasket();
	const [busyId, setBusyId] = useState<string | null>(null);
	const [code, setCode] = useState('');
	const [joining, setJoining] = useState(false);
	const [rowError, setRowError] = useState<{
		tenantId: string;
		message: string;
	} | null>(null);
	const [joinError, setJoinError] = useState<string | null>(null);
	const [signingOut, setSigningOut] = useState(false);

	// Pushed from Réglages: there is a sell page underneath to return to.
	const pushed = useCanGoBack();

	const sellerName =
		[user?.givenName, user?.familyName].filter(Boolean).join(' ') ||
		user?.name ||
		user?.username ||
		profile?.username ||
		null;

	const goToSell = () => {
		if (pushed) {
			router.dismissTo('/sell');
		} else {
			router.replace('/sell');
		}
	};

	const switchTo = async (tenantId: string) => {
		setBusyId(tenantId);
		try {
			await selectTenant(tenantId);
			goToSell();
		} catch (e) {
			setRowError({ tenantId, message: messageOf(e) });
		} finally {
			setBusyId(null);
		}
	};

	const choose = (tenantId: string) => {
		setRowError(null);
		setJoinError(null);
		if (tenantId === tenant?.tenantId) {
			goToSell();
			return;
		}
		if (!canSellIn(tenantId)) {
			setRowError({ tenantId, message: NO_SELL_RIGHTS });
			return;
		}
		if (tenant && itemCount > 0) {
			Alert.alert(
				"Changer d'association ?",
				'Le panier en cours sera vidé.',
				[
					{ text: 'Annuler', style: 'cancel' },
					{
						text: 'Changer',
						style: 'destructive',
						onPress: () => switchTo(tenantId),
					},
				],
			);
			return;
		}
		switchTo(tenantId);
	};

	const join = async () => {
		if (joining || !code) {
			return;
		}
		setJoining(true);
		setJoinError(null);
		setRowError(null);
		try {
			await joinTenant(code);
			goToSell();
		} catch (e) {
			setJoinError(joinErrorMessage(e));
		} finally {
			setJoining(false);
		}
	};

	const disconnect = async () => {
		if (signingOut) {
			return;
		}
		setSigningOut(true);
		await signOut();
		// Cast: expo-router types `reset` route names as `never` for a generic param list.
		navigation.reset({ index: 0, routes: [{ name: 'index' as never }] });
	};

	const busy = busyId !== null || joining || signingOut;

	return (
		<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
			{pushed && <ScreenHeader title="Changer d'association" />}
			<ScrollView
				contentContainerStyle={styles.content}
				keyboardShouldPersistTaps="handled"
				automaticallyAdjustKeyboardInsets
			>
				{!pushed && (
					<Text style={styles.title} accessibilityRole="header">
						Choisir l'association
					</Text>
				)}
				{sellerName ? (
					<Text style={styles.signedInAs}>
						Connecté en tant que{' '}
						<Text style={styles.signedInName}>{sellerName}</Text>
					</Text>
				) : null}
				<Text style={styles.subtitle}>
					{tenants.length
						? 'Vos ventes seront enregistrées pour cette association.'
						: "Vous n'appartenez à aucune association. Saisissez un code d'invitation."}
				</Text>

				{tenants.map((item) => {
					const active = item.tenantId === tenant?.tenantId;
					const canSell = canSellIn(item.tenantId);
					const roles = rolesLabel(item.roles);
					const error =
						rowError?.tenantId === item.tenantId
							? rowError.message
							: null;
					return (
						<View key={item.tenantId} style={styles.rowBlock}>
							<Pressable
								style={({ pressed }) => [
									styles.row,
									active && styles.rowActive,
									pressed && styles.rowPressed,
								]}
								onPress={() => choose(item.tenantId)}
								disabled={busy}
								accessibilityRole="button"
								accessibilityLabel={[
									item.name,
									roles,
									active ? 'association actuelle' : null,
									canSell ? null : 'consultation seule',
								]
									.filter(Boolean)
									.join(', ')}
								accessibilityState={{
									selected: active,
									busy: busyId === item.tenantId,
									disabled: busy,
								}}
							>
								<View style={styles.rowText}>
									<Text
										style={[
											styles.name,
											!canSell && styles.nameMuted,
										]}
									>
										{item.name}
									</Text>
									<Text style={styles.roles}>{roles}</Text>
									{active || !canSell ? (
										<View style={styles.tags}>
											{active && (
												<Text style={styles.tagActive}>
													Actuelle
												</Text>
											)}
											{!canSell && (
												<Text style={styles.tagMuted}>
													Consultation seule
												</Text>
											)}
										</View>
									) : null}
								</View>
								{busyId === item.tenantId ? (
									<ActivityIndicator color={COLORS.brand} />
								) : (
									<Ionicons
										name={
											active
												? 'checkmark-circle'
												: 'chevron-forward'
										}
										size={22}
										color={
											active
												? COLORS.brand
												: COLORS.inkFaint
										}
									/>
								)}
							</Pressable>
							{error ? (
								<Text
									style={styles.error}
									accessibilityRole="alert"
								>
									{error}
								</Text>
							) : null}
						</View>
					);
				})}

				<View style={styles.joinBlock}>
					<Text style={styles.joinTitle}>Rejoindre avec un code</Text>
					<View style={styles.joinRow}>
						<TextInput
							style={styles.input}
							placeholder="Code d'invitation"
							placeholderTextColor={COLORS.placeholder}
							accessibilityLabel="Code d'invitation"
							keyboardType="number-pad"
							textContentType="oneTimeCode"
							maxLength={16}
							returnKeyType="go"
							onSubmitEditing={join}
							value={code}
							onChangeText={(text) => {
								setCode(text.replace(/\D/g, ''));
								setJoinError(null);
							}}
							editable={!joining}
						/>
						<Pressable
							style={[
								styles.joinBtn,
								(joining || !code) && styles.joinBtnOff,
							]}
							onPress={join}
							disabled={joining || !code}
							accessibilityRole="button"
							accessibilityLabel="Rejoindre"
							accessibilityState={{
								disabled: joining || !code,
								busy: joining,
							}}
						>
							{joining ? (
								<ActivityIndicator color={COLORS.onBrand} />
							) : (
								<Text style={styles.joinBtnText}>
									Rejoindre
								</Text>
							)}
						</Pressable>
					</View>
					{joinError ? (
						<Text style={styles.error} accessibilityRole="alert">
							{joinError}
						</Text>
					) : null}
				</View>

				<Pressable
					onPress={disconnect}
					disabled={signingOut}
					style={({ pressed }) => [
						styles.signOut,
						pressed && styles.rowPressed,
					]}
					accessibilityRole="button"
					accessibilityState={{ busy: signingOut }}
					hitSlop={8}
				>
					{signingOut ? (
						<ActivityIndicator color={COLORS.brand} />
					) : (
						<Text style={styles.signOutText}>
							Ce n'est pas vous ?{' '}
							<Text style={styles.signOutLink}>
								Se déconnecter
							</Text>
						</Text>
					)}
				</Pressable>
			</ScrollView>
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	content: { padding: 24, gap: 12 },
	title: { ...TYPE.display, letterSpacing: 0.3 },
	signedInAs: TYPE.secondary,
	signedInName: { fontFamily: FONT.bold, color: COLORS.ink },
	subtitle: { ...TYPE.body, color: COLORS.inkMuted, marginBottom: 8 },
	rowBlock: { gap: 6 },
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
	rowActive: { borderColor: COLORS.brand },
	rowPressed: { opacity: 0.6 },
	rowText: { flex: 1, gap: 3 },
	name: TYPE.headline,
	nameMuted: { color: COLORS.inkMuted },
	roles: { ...TYPE.caption, color: COLORS.inkMuted },
	tags: { flexDirection: 'row', gap: 6, marginTop: 4 },
	tagActive: {
		...TYPE.caption,
		fontFamily: FONT.bold,
		color: COLORS.brand,
		backgroundColor: COLORS.brandSoft,
		borderRadius: 6,
		paddingHorizontal: 8,
		paddingVertical: 2,
		overflow: 'hidden',
	},
	tagMuted: {
		...TYPE.caption,
		fontFamily: FONT.bold,
		color: COLORS.inkMuted,
		backgroundColor: COLORS.divider,
		borderRadius: 6,
		paddingHorizontal: 8,
		paddingVertical: 2,
		overflow: 'hidden',
	},
	joinBlock: { marginTop: 20, gap: 10 },
	joinTitle: TYPE.bodyBold,
	joinRow: { flexDirection: 'row', gap: 10 },
	input: {
		flex: 1,
		borderWidth: 1,
		borderColor: COLORS.border,
		borderRadius: 12,
		paddingHorizontal: 16,
		paddingVertical: 14,
		minHeight: MIN_TOUCH + 4,
		fontSize: 14,
		fontFamily: FONT.regular,
		color: COLORS.ink,
		backgroundColor: COLORS.surface,
	},
	joinBtn: {
		backgroundColor: COLORS.brand,
		borderRadius: 12,
		paddingHorizontal: 20,
		alignItems: 'center',
		justifyContent: 'center',
		minWidth: 110,
		minHeight: MIN_TOUCH + 4,
	},
	joinBtnOff: { opacity: 0.5 },
	joinBtnText: { ...TYPE.bodyBold, color: COLORS.onBrand },
	error: { ...TYPE.secondary, color: COLORS.danger },
	signOut: {
		marginTop: 24,
		minHeight: MIN_TOUCH,
		alignItems: 'center',
		justifyContent: 'center',
	},
	signOutText: { ...TYPE.secondary, textAlign: 'center' },
	signOutLink: { fontFamily: FONT.bold, color: COLORS.brand },
});
