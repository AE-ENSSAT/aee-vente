import type { ReactNode } from 'react';
import {
	ActivityIndicator,
	Pressable,
	type StyleProp,
	StyleSheet,
	Text,
	type ViewStyle,
} from 'react-native';
import { COLORS, FONT, MAX_FONT_SCALE } from '../theme';

export type ButtonVariant =
	'primary' | 'secondary' | 'tertiary' | 'success' | 'ghost';

interface Props {
	label: string;
	onPress: () => void;
	variant?: ButtonVariant;
	disabled?: boolean;
	loading?: boolean;
	/** Shown instead of `label` while loading, e.g. "Connexion au terminal…". */
	loadingLabel?: string;
	icon?: ReactNode;
	style?: StyleProp<ViewStyle>;
	accessibilityHint?: string;
}

/** Full-width button. While loading, the label stays readable beside the spinner. */
export function PrimaryButton({
	label,
	onPress,
	variant = 'primary',
	disabled,
	loading,
	loadingLabel,
	icon,
	style,
	accessibilityHint,
}: Props) {
	const isDisabled = disabled || loading;
	const dark = variant === 'tertiary' || variant === 'ghost';
	const shown = loading && loadingLabel ? loadingLabel : label;
	return (
		<Pressable
			onPress={onPress}
			disabled={isDisabled}
			accessibilityRole="button"
			accessibilityLabel={shown}
			accessibilityHint={accessibilityHint}
			accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
			style={({ pressed }) => [
				styles.base,
				styles[variant],
				isDisabled && !loading && styles.disabled,
				pressed && styles.pressed,
				style,
			]}
		>
			{loading ? (
				<ActivityIndicator
					color={
						variant === 'ghost'
							? COLORS.brand
							: dark
								? COLORS.ink
								: COLORS.onBrand
					}
				/>
			) : (
				icon
			)}
			<Text
				style={[
					styles.label,
					dark && styles.labelDark,
					variant === 'ghost' && styles.labelGhost,
				]}
				numberOfLines={1}
				adjustsFontSizeToFit
				minimumFontScale={0.8}
				maxFontSizeMultiplier={MAX_FONT_SCALE}
			>
				{shown}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	base: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 10,
		minHeight: 56,
		paddingVertical: 14,
		paddingHorizontal: 16,
		borderRadius: 14,
		width: '100%',
	},
	primary: { backgroundColor: COLORS.brand },
	secondary: { backgroundColor: COLORS.brandSecondary },
	tertiary: { backgroundColor: COLORS.border },
	// Cash: the app's "accepted" green (also the transaction-accepted badge) — cash is money
	// in hand, so it reads as the sure settlement next to the card methods.
	success: { backgroundColor: COLORS.success },
	ghost: { backgroundColor: 'transparent' },
	disabled: { opacity: 0.5 },
	pressed: { opacity: 0.85 },
	label: {
		flexShrink: 1,
		color: COLORS.onBrand,
		fontSize: 16,
		fontFamily: FONT.bold,
	},
	labelDark: { color: COLORS.ink },
	labelGhost: { color: COLORS.brand },
});
