import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import {
	RefreshControl,
	ScrollView,
	type StyleProp,
	StyleSheet,
	Text,
	View,
	type ViewStyle,
} from 'react-native';
import { COLORS, TYPE } from '../theme';
import { PrimaryButton } from './PrimaryButton';

interface Props {
	title: string;
	message?: string;
	onRetry: () => void;
	/** Spinner on the button while the retry is in flight. */
	retrying?: boolean;
	icon?: ComponentProps<typeof Ionicons>['name'];
	retryLabel?: string;
	secondaryAction?: { label: string; onPress: () => void };
	/** Wrap in a ScrollView so pulling down retries too. */
	pullToRetry?: boolean;
	style?: StyleProp<ViewStyle>;
}

/**
 * Full-area failure state with a "Réessayer" button. The app is online-only, so this is
 * the answer to any unreachable server: say what failed, then let the seller try again.
 */
export function RetryState({
	title,
	message,
	onRetry,
	retrying = false,
	icon = 'cloud-offline-outline',
	retryLabel = 'Réessayer',
	secondaryAction,
	pullToRetry = false,
	style,
}: Props) {
	const body = (
		<View style={[styles.box, style]} accessibilityLiveRegion="polite">
			<Ionicons name={icon} size={48} color={COLORS.inkSubtle} />
			<Text style={styles.title} accessibilityRole="header">
				{title}
			</Text>
			{message ? <Text style={styles.message}>{message}</Text> : null}
			<View style={styles.actions}>
				<PrimaryButton
					label={retryLabel}
					onPress={onRetry}
					loading={retrying}
					icon={
						<Ionicons
							name="refresh"
							size={20}
							color={COLORS.onBrand}
						/>
					}
				/>
				{secondaryAction ? (
					<PrimaryButton
						label={secondaryAction.label}
						onPress={secondaryAction.onPress}
						variant="ghost"
						disabled={retrying}
					/>
				) : null}
			</View>
		</View>
	);

	if (!pullToRetry) {
		return body;
	}
	return (
		<ScrollView
			contentContainerStyle={styles.scroll}
			refreshControl={
				<RefreshControl
					refreshing={retrying}
					onRefresh={onRetry}
					tintColor={COLORS.brand}
					colors={[COLORS.brand]}
				/>
			}
		>
			{body}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	scroll: { flexGrow: 1, justifyContent: 'center' },
	box: {
		flexGrow: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 12,
		padding: 30,
	},
	title: { ...TYPE.headline, textAlign: 'center' },
	message: { ...TYPE.secondary, textAlign: 'center' },
	actions: { alignSelf: 'stretch', gap: 8, marginTop: 8 },
});
