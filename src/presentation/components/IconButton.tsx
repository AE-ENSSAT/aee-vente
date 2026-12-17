import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import {
	Pressable,
	type StyleProp,
	StyleSheet,
	View,
	type ViewStyle,
} from 'react-native';
import { COLORS, HEADER_BUTTON, MIN_TOUCH } from '../theme';

export type IconButtonTone = 'plain' | 'neutral' | 'brand' | 'destructive';

interface Props {
	icon: ComponentProps<typeof Ionicons>['name'];
	/** Required: an icon alone says nothing to VoiceOver / TalkBack. */
	accessibilityLabel: string;
	onPress: () => void;
	/**
	 * `plain`: bare icon (back chevron). `neutral`: grey disc (close). `brand`: soft red
	 * disc with a red icon (sell header). `destructive`: red disc with a white icon.
	 */
	tone?: IconButtonTone;
	/** Diameter of the visible disc; the touch target is padded to at least 44pt. */
	size?: number;
	iconSize?: number;
	disabled?: boolean;
	accessibilityHint?: string;
	style?: StyleProp<ViewStyle>;
}

const ICON_COLOR: Record<IconButtonTone, string> = {
	plain: COLORS.ink,
	neutral: COLORS.ink,
	brand: COLORS.brand,
	destructive: COLORS.onBrand,
};

export function IconButton({
	icon,
	accessibilityLabel,
	onPress,
	tone = 'neutral',
	size = 40,
	iconSize,
	disabled,
	accessibilityHint,
	style,
}: Props) {
	const slop = Math.max(8, Math.ceil((MIN_TOUCH - size) / 2));
	return (
		<Pressable
			onPress={onPress}
			disabled={disabled}
			hitSlop={slop}
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel}
			accessibilityHint={accessibilityHint}
			accessibilityState={{ disabled: !!disabled }}
			style={({ pressed }) => [
				styles.base,
				{ width: size, height: size, borderRadius: size / 2 },
				styles[tone],
				disabled && styles.disabled,
				pressed && styles.pressed,
				style,
			]}
		>
			<Ionicons
				name={icon}
				size={iconSize ?? (tone === 'plain' ? 26 : 22)}
				color={ICON_COLOR[tone]}
			/>
		</Pressable>
	);
}

/** An empty slot the size of an IconButton, so a header title stays centred. */
export function IconButtonSpacer({ size = HEADER_BUTTON }: { size?: number }) {
	return <View style={{ width: size, height: size }} />;
}

interface HeaderButtonProps {
	onPress: () => void;
	accessibilityLabel?: string;
	disabled?: boolean;
}

/** The one "back" control: always a header's left slot. */
export function BackButton({
	onPress,
	accessibilityLabel = 'Retour',
	disabled,
}: HeaderButtonProps) {
	return (
		<IconButton
			icon="chevron-back"
			tone="plain"
			size={HEADER_BUTTON}
			iconSize={26}
			accessibilityLabel={accessibilityLabel}
			onPress={onPress}
			disabled={disabled}
		/>
	);
}

/** The one "close" control: always a header's right slot. */
export function CloseButton({
	onPress,
	accessibilityLabel = 'Fermer',
	disabled,
}: HeaderButtonProps) {
	return (
		<IconButton
			icon="close"
			size={HEADER_BUTTON}
			iconSize={20}
			accessibilityLabel={accessibilityLabel}
			onPress={onPress}
			disabled={disabled}
		/>
	);
}

const styles = StyleSheet.create({
	base: { alignItems: 'center', justifyContent: 'center' },
	plain: {},
	neutral: { backgroundColor: COLORS.border },
	brand: { backgroundColor: COLORS.brandSoft },
	destructive: { backgroundColor: COLORS.brand },
	disabled: { opacity: 0.4 },
	pressed: { opacity: 0.7 },
});
