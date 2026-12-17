import type { ReactNode } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import { COLORS, SPACE } from '../theme';
import { HeaderBar } from './ScreenHeader';

interface Props {
	title: string;
	/** Back, or a secondary action. Never close: that is always on the right. */
	left?: ReactNode;
	/** Close. */
	right?: ReactNode;
	/** Pinned content under the bar, e.g. the amount due. */
	children?: ReactNode;
	style?: StyleProp<ViewStyle>;
}

/** The pinned header of a true-sheet: the shared title bar below the grabber, then a rule. */
export function SheetHeader({ title, left, right, children, style }: Props) {
	return (
		<View style={[styles.header, style]}>
			<HeaderBar title={title} left={left} right={right} />
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	header: {
		// Clears the native grabber.
		paddingTop: SPACE.lg,
		paddingBottom: SPACE.sm,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: COLORS.border,
	},
});
