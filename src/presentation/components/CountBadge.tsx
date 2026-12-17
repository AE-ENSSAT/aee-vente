import { useEffect, useRef } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated, {
	Easing,
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withSequence,
	withTiming,
} from 'react-native-reanimated';
import { COLORS, FONT, MAX_FONT_SCALE } from '../theme';

interface Props {
	count: number;
}

/**
 * Small count bubble pinned to the top-right of its parent, on the basket button and on
 * product tiles already in the basket. Renders nothing when count is 0, and pops when it
 * grows so an add is visible under the finger. Decorative: the parent's label says the count.
 */
export function CountBadge({ count }: Props) {
	const scale = useSharedValue(1);
	const previous = useRef(count);
	const reduceMotion = useReducedMotion();

	useEffect(() => {
		if (count > previous.current && !reduceMotion) {
			// One pop, no spring: an underdamped return wobbles several times.
			scale.value = withSequence(
				withTiming(1.25, {
					duration: 90,
					easing: Easing.out(Easing.quad),
				}),
				withTiming(1, {
					duration: 140,
					easing: Easing.inOut(Easing.quad),
				}),
			);
		}
		previous.current = count;
	}, [count, reduceMotion, scale]);

	const animated = useAnimatedStyle(() => ({
		transform: [{ scale: scale.value }],
	}));

	if (count <= 0) {
		return null;
	}
	return (
		<Animated.View
			style={[styles.badge, animated]}
			accessibilityElementsHidden
			importantForAccessibility="no-hide-descendants"
		>
			<Text
				style={styles.badgeText}
				maxFontSizeMultiplier={MAX_FONT_SCALE}
			>
				{count}
			</Text>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	badge: {
		position: 'absolute',
		top: -4,
		right: -4,
		minWidth: 24,
		minHeight: 24,
		borderRadius: 12,
		paddingHorizontal: 6,
		backgroundColor: COLORS.badge,
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 2,
		borderColor: COLORS.surface,
	},
	badgeText: { color: COLORS.ink, fontSize: 12, fontFamily: FONT.bold },
});
