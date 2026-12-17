import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/src/api/errors';
import { useAuth } from '@/src/presentation/auth/AuthContext';
import { PrimaryButton } from '@/src/presentation/components/PrimaryButton';
import { RetryState } from '@/src/presentation/components/RetryState';
import { COLORS, TYPE } from '@/src/presentation/theme';

const APP_VERSION = Constants.expoConfig?.version;

/**
 * Login screen — no credential fields: the seller goes to Keycloak's own page in a system
 * browser session (SSO + PKCE), so the app never handles a password.
 *
 * On success they land on the association picker; only a restored session goes straight to
 * the sell page.
 */
export default function LoginScreen() {
	const router = useRouter();
	const {
		status,
		needsTenantChoice,
		connectionError,
		signOutReason,
		clearSignOutReason,
		signIn,
		retryConnection,
		signOut,
	} = useAuth();
	const [busy, setBusy] = useState(false);
	const [retrying, setRetrying] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (status === 'signedIn') {
			router.replace(needsTenantChoice ? '/tenant' : '/sell');
		}
	}, [status, needsTenantChoice, router]);

	const logIn = async () => {
		if (busy) {
			return;
		}
		setBusy(true);
		setError(null);
		clearSignOutReason();
		try {
			await signIn();
		} catch (e) {
			// Shown only while still signed out: a failure after the SSO page moves the
			// status to `unreachable`, which has its own screen.
			setError(
				e instanceof ApiError
					? e.message
					: 'La connexion a échoué. Réessayez.',
			);
		} finally {
			setBusy(false);
		}
	};

	const retry = async () => {
		if (retrying) {
			return;
		}
		setRetrying(true);
		await retryConnection();
		setRetrying(false);
	};

	const switchAccount = () => {
		setError(null);
		signOut();
	};

	if (status === 'loading') {
		return (
			<SafeAreaView style={[styles.safe, styles.center]}>
				<View
					style={styles.resume}
					accessible
					accessibilityLabel="Reprise de la session…"
					accessibilityRole="progressbar"
				>
					<ActivityIndicator color={COLORS.brand} />
					<Text style={styles.caption}>Reprise de la session…</Text>
				</View>
			</SafeAreaView>
		);
	}

	if (status === 'unreachable') {
		return (
			<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
				<RetryState
					title="Serveur injoignable"
					message={
						connectionError ??
						'Vérifiez la connexion du téléphone puis réessayez.'
					}
					onRetry={retry}
					retrying={retrying}
					secondaryAction={{
						label: 'Se connecter avec un autre compte',
						onPress: switchAccount,
					}}
				/>
			</SafeAreaView>
		);
	}

	return (
		<SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
			<View style={styles.container}>
				<Text style={styles.title} accessibilityRole="header">
					AEE Vente
				</Text>
				<Text style={styles.subtitle}>Connectez-vous pour vendre</Text>

				{signOutReason === 'expired' && (
					<View style={styles.banner} accessibilityRole="alert">
						<Ionicons
							name="time-outline"
							size={20}
							color={COLORS.danger}
						/>
						<Text style={styles.bannerText}>
							Votre session a expiré. Reconnectez-vous pour
							continuer à vendre.
						</Text>
					</View>
				)}

				<PrimaryButton
					label="Se connecter"
					onPress={logIn}
					loading={busy}
					style={styles.button}
					accessibilityHint="Ouvre la page de connexion AEE Manager dans le navigateur"
				/>
				<Text style={styles.hint}>
					La page de connexion AEE Manager s'ouvrira dans le
					navigateur.
				</Text>

				{error && status === 'signedOut' ? (
					<Text style={styles.error} accessibilityRole="alert">
						{error}
					</Text>
				) : null}
			</View>
			{APP_VERSION ? (
				<Text style={styles.version}>Version {APP_VERSION}</Text>
			) : null}
		</SafeAreaView>
	);
}

const styles = StyleSheet.create({
	safe: { flex: 1, backgroundColor: COLORS.canvas },
	center: { alignItems: 'center', justifyContent: 'center' },
	resume: { alignItems: 'center', gap: 12 },
	caption: TYPE.caption,
	container: { flex: 1, justifyContent: 'center', padding: 24, gap: 14 },
	title: { ...TYPE.display, fontSize: 34, letterSpacing: 0.3 },
	subtitle: {
		...TYPE.body,
		fontSize: 16,
		color: COLORS.inkMuted,
		marginBottom: 12,
	},
	banner: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		backgroundColor: COLORS.dangerSoft,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	bannerText: { ...TYPE.secondary, flex: 1, color: COLORS.danger },
	button: { marginTop: 8 },
	hint: { ...TYPE.caption, textAlign: 'center' },
	error: {
		...TYPE.secondary,
		color: COLORS.danger,
		textAlign: 'center',
	},
	version: { ...TYPE.caption, textAlign: 'center', paddingBottom: 8 },
});
