import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import {
	type StyleProp,
	StyleSheet,
	Text,
	View,
	type ViewStyle,
} from 'react-native';
import { HEADER_HEIGHT, MAX_FONT_SCALE, SCREEN_TITLE, SPACE } from '../theme';
import { BackButton, IconButtonSpacer } from './IconButton';

interface BarProps {
	title: string;
	/** Back, or a secondary action. Never close: that is always on the right. */
	left?: ReactNode;
	/** Close, or an action. */
	right?: ReactNode;
	style?: StyleProp<ViewStyle>;
}

/**
 * The one title bar, shared by screens and sheets so every page title has the same size,
 * font, height and side slots: back on the left, close on the right.
 */
export function HeaderBar({ title, left, right, style }: BarProps) {
	return (
		<View style={[styles.bar, style]}>
			{left ?? <IconButtonSpacer />}
			<Text
				style={SCREEN_TITLE}
				numberOfLines={1}
				accessibilityRole="header"
				maxFontSizeMultiplier={MAX_FONT_SCALE}
			>
				{title}
			</Text>
			{right ?? <IconButtonSpacer />}
		</View>
	);
}

interface Props extends BarProps {
	/** Defaults to a back chevron calling `router.back()`; pass `null` for none. */
	left?: ReactNode | null;
}

/** A pushed screen's header: back on the left unless told otherwise. */
export function ScreenHeader({ title, left, right, style }: Props) {
	const router = useRouter();
	return (
		<HeaderBar
			title={title}
			left={
				left === undefined ? (
					<BackButton onPress={() => router.back()} />
				) : (
					left
				)
			}
			right={right}
			style={style}
		/>
	);
}

const styles = StyleSheet.create({
	bar: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: SPACE.sm,
		minHeight: HEADER_HEIGHT,
		paddingHorizontal: SPACE.lg,
	},
});
