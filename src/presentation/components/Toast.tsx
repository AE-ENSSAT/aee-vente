import { Ionicons } from '@expo/vector-icons';
import { type ComponentProps, useEffect } from 'react';
import {
	AccessibilityInfo,
	Pressable,
	type StyleProp,
	StyleSheet,
	Text,
	View,
	type ViewStyle,
} from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { COLORS, FONT, MAX_FONT_SCALE } from '../theme';

export type ToastTone = 'error' | 'info' | 'success';

interface Props {
	/** The message to show, or null to hide the banner. */
	message: string | null;
	tone?: ToastTone;
	/** Tapping the banner (or its ✕) calls this. Omit for a banner that stays. */
	onDismiss?: () => void;
	action?: { label: string; onPress: () => void };
	/** Hide on its own after this delay. Off by default: errors must not vanish unread. */
	autoDismissMs?: number;
	style?: StyleProp<ViewStyle>;
}

const TONES: Record<
	ToastTone,
	{ bg: string; fg: string; icon: ComponentProps<typeof Ionicons>['name'] }
> = {
	// Bordeaux fill with white text — the brand rule for small text on bordeaux.
	error: { bg: COLORS.brand, fg: COLORS.onBrand, icon: 'alert-circle' },
	info: { bg: COLORS.ink, fg: COLORS.onBrand, icon: 'information-circle' },
	success: {
		bg: COLORS.successInk,
		fg: COLORS.onBrand,
		icon: 'checkmark-circle',
	},
};

/**
 * Inline banner for errors and confirmations. Announced once, by hand: a live region on top
 * would make TalkBack read it twice.
 */
export function Toast({
	message,
	tone = 'error',
	onDismiss,
	action,
	autoDismissMs,
	style,
}: Props) {
	useEffect(() => {
		if (message) {
			AccessibilityInfo.announceForAccessibility(message);
		}
	}, [message]);

	useEffect(() => {
		if (!message || !autoDismissMs || !onDismiss) {
			return;
		}
		const timer = setTimeout(onDismiss, autoDismissMs);
		return () => clearTimeout(timer);
	}, [message, autoDismissMs, onDismiss]);

	if (!message) {
		return null;
	}
	const { bg, fg, icon } = TONES[tone];

	return (
		<Animated.View
			entering={FadeInDown.duration(250)}
			exiting={FadeOutDown.duration(200)}
			style={style}
		>
			<View
				style={[styles.banner, { backgroundColor: bg }]}
				accessibilityRole="alert"
			>
				<Ionicons name={icon} size={22} color={fg} />
				<Text
					style={[styles.text, { color: fg }]}
					maxFontSizeMultiplier={MAX_FONT_SCALE}
				>
					{message}
				</Text>
				{action ? (
					<Pressable
						onPress={action.onPress}
						style={styles.action}
						hitSlop={8}
						accessibilityRole="button"
						accessibilityLabel={action.label}
					>
						<Text
							style={[styles.actionText, { color: fg }]}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
						>
							{action.label}
						</Text>
					</Pressable>
				) : null}
				{onDismiss ? (
					<Pressable
						onPress={onDismiss}
						hitSlop={12}
						accessibilityRole="button"
						accessibilityLabel="Fermer le message"
					>
						<Ionicons name="close" size={20} color={fg} />
					</Pressable>
				) : null}
			</View>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	banner: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	text: { flex: 1, fontSize: 15, fontFamily: FONT.bold },
	action: {
		paddingHorizontal: 10,
		paddingVertical: 6,
		borderRadius: 8,
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.6)',
	},
	actionText: { fontSize: 14, fontFamily: FONT.bold },
});
