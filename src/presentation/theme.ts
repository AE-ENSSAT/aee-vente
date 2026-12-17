import type { TextStyle } from 'react-native';

/**
 * The app's palette. Text tokens are checked for WCAG AA (4.5:1) on both `surface` and
 * `canvas`; `inkFaint` is for icons and borders only, never for text.
 */
export const COLORS = {
	brand: '#A91B3A',
	brandSecondary: '#96275E',
	brandSoft: '#F3E3E6',
	ink: '#1A1A1A',
	inkMuted: '#4A4A4A',
	inkSubtle: '#6B6B6B',
	placeholder: '#6B6B6B',
	inkFaint: '#B8B2A8',
	onBrand: '#ffffff',
	/** A button resting on a brand-red surface: white at low opacity. */
	onBrandSoft: 'rgba(255, 255, 255, 0.18)',
	surface: '#ffffff',
	canvas: '#FAF7F2',
	border: '#E5E1DA',
	divider: '#EFEBE4',
	success: '#16875A',
	successInk: '#0F6B45',
	successSoft: '#E4F4EC',
	successBorder: '#BFE6D2',
	danger: '#B3261E',
	dangerSoft: '#FBE4E8',
	warningInk: '#7A5A00',
	warningSoft: '#FBF0C9',
	info: '#2F5D49',
	badge: '#DDCA1C',
	shadow: '#000000',
	scrim: 'rgba(0,0,0,0.55)',
} as const;

/** Horizontal margin kept between the app's screen content and the screen edges. */
export const APP_MARGIN = 30;

export const SPACE = {
	xs: 4,
	sm: 8,
	md: 12,
	lg: 16,
	xl: 20,
	xxl: 30,
} as const;

/** Gap below the last element, combined with `useSafeAreaInsets().bottom` — never hardcoded. */
export const BOTTOM_GAP = 16;

export const FAB_SIZE = 64;

/** Every header's side buttons (back, close, actions) and the bar they sit in. */
export const HEADER_BUTTON = 36;
export const HEADER_HEIGHT = 56;

/** The floating basket button's base offset above the bottom safe-area inset. */
export const FAB_GAP = 28;

/**
 * Cap for `maxFontSizeMultiplier` on text inside fixed-size containers (tiles, badges,
 * header bars): large system sizes still grow it, without breaking the layout.
 */
export const MAX_FONT_SCALE = 1.3;

/** The minimum comfortable touch target, in points, per the iOS/Android guidelines. */
export const MIN_TOUCH = 44;

/**
 * Montserrat, loaded in the root layout. RN picks a face by `fontFamily`, not
 * `fontWeight`, so each weight is its own named face.
 */
export const FONT = {
	regular: 'Montserrat_400Regular',
	bold: 'Montserrat_700Bold',
	black: 'Montserrat_900Black',
} as const;

export const TYPE = {
	/** Brand wordmark on the login / tenant / sell headers. */
	display: { fontSize: 26, fontFamily: FONT.black, color: COLORS.brand },
	title: { fontSize: 20, fontFamily: FONT.black, color: COLORS.ink },
	headline: { fontSize: 17, fontFamily: FONT.bold, color: COLORS.ink },
	body: { fontSize: 15, fontFamily: FONT.regular, color: COLORS.ink },
	bodyBold: { fontSize: 15, fontFamily: FONT.bold, color: COLORS.ink },
	label: { fontSize: 16, fontFamily: FONT.bold, color: COLORS.ink },
	secondary: {
		fontSize: 14,
		fontFamily: FONT.regular,
		color: COLORS.inkMuted,
	},
	caption: {
		fontSize: 13,
		fontFamily: FONT.regular,
		color: COLORS.inkSubtle,
	},
	total: { fontSize: 22, fontFamily: FONT.bold, color: COLORS.ink },
	amountLarge: { fontSize: 40, fontFamily: FONT.black, color: COLORS.ink },
} as const satisfies Record<string, TextStyle>;

/**
 * The one page-header title style — the "Réglages" look, worn by every header **bar**,
 * screens and sheets alike. `flex: 1` with centred text optically centres it between
 * whatever sits either side; each bar pads its empty side with a spacer.
 *
 * Not for dialog cards or brand wordmarks: `flex: 1` in a column stretches vertically.
 */
export const SCREEN_TITLE: TextStyle = {
	flex: 1,
	textAlign: 'center',
	fontSize: 18,
	fontFamily: FONT.black,
	color: COLORS.brand,
	letterSpacing: 0.2,
};

/** Text colour that stays readable on an arbitrary (back-office chosen) background. */
export function readableOn(background: string): string {
	return contrastRatio(background, COLORS.onBrand) >= 4.5
		? COLORS.onBrand
		: COLORS.ink;
}

function luminance(hex: string): number {
	const h = hex.replace('#', '');
	const full =
		h.length === 3
			? h
					.split('')
					.map((c) => c + c)
					.join('')
			: h.slice(0, 6);
	const channels = [0, 2, 4].map((i) => {
		const c = Number.parseInt(full.slice(i, i + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	if (channels.some(Number.isNaN)) {
		return 0;
	}
	return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string): number {
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
