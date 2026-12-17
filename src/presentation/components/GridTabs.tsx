import { useEffect, useRef } from 'react';
import {
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	StyleSheet,
	Text,
} from 'react-native';
import { APP_MARGIN, COLORS, FONT, MAX_FONT_SCALE, SPACE } from '../theme';

/** Gap between pills, reused as the bar's bottom padding (separation from the grid). */
const PILL_GAP = SPACE.sm;
/** Pills are 40pt tall; this lifts the target to 44 without touching the layout. */
const PILL_SLOP = { top: 2, bottom: 2 };

interface Tab {
	id: string;
	name: string;
}

interface Props {
	tabs: Tab[];
	selectedId: string;
	onSelect: (id: string) => void;
}

/**
 * Horizontal pill selector. Tapping one — or swiping the grid — scrolls it to the centre of
 * the bar, clamped at the ends.
 */
export function GridTabs({ tabs, selectedId, onSelect }: Props) {
	const scrollRef = useRef<ScrollViewInstance>(null);
	const centers = useRef<Record<string, number>>({});
	const viewport = useRef(0);

	useEffect(() => {
		const center = centers.current[selectedId];
		if (center !== undefined && viewport.current > 0) {
			// Put the pill's centre at the bar's centre (ScrollView clamps the ends).
			scrollRef.current?.scrollTo({
				x: Math.max(0, center - viewport.current / 2),
				animated: true,
			});
		}
	}, [selectedId]);

	return (
		<ScrollView
			ref={scrollRef}
			horizontal
			showsHorizontalScrollIndicator={false}
			onLayout={(e) => {
				viewport.current = e.nativeEvent.layout.width;
			}}
			style={styles.bar}
			accessibilityRole="tablist"
			contentContainerStyle={styles.content}
		>
			{tabs.map((tab) => {
				const active = tab.id === selectedId;
				return (
					<Pressable
						key={tab.id}
						onLayout={(e) => {
							const { x, width } = e.nativeEvent.layout;
							centers.current[tab.id] = x + width / 2;
						}}
						onPress={() => onSelect(tab.id)}
						accessibilityRole="tab"
						hitSlop={PILL_SLOP}
						accessibilityLabel={tab.name}
						accessibilityState={{ selected: active }}
						style={[styles.tab, active && styles.tabActive]}
					>
						<Text
							numberOfLines={1}
							maxFontSizeMultiplier={MAX_FONT_SCALE}
							style={[styles.label, active && styles.labelActive]}
						>
							{tab.name}
						</Text>
					</Pressable>
				);
			})}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	// Fixed to its content height so the flex column can't squash and clip the pill text.
	bar: { flexGrow: 0, flexShrink: 0 },
	// paddingBottom is the persistent gap above the grid; it stays put as the grid scrolls.
	content: {
		paddingHorizontal: APP_MARGIN,
		paddingBottom: PILL_GAP,
		gap: PILL_GAP,
	},
	tab: {
		paddingHorizontal: SPACE.lg,
		paddingVertical: 10,
		borderRadius: 999,
		backgroundColor: COLORS.border,
	},
	tabActive: { backgroundColor: COLORS.brand },
	label: {
		fontSize: 14,
		lineHeight: 20,
		fontFamily: FONT.regular,
		color: COLORS.ink,
	},
	labelActive: { color: COLORS.onBrand },
});
