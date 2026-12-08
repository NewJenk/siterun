// This file can be used in React and Node
export const DEFAULT_LOCALE = 'en';

const SUPPORTED_LOCALES = [
	'ar',
	'ckb',
	'de',
	'en',
	'es',
	'fr',
	'he',
	'hu',
	'id',
	'it',
	'ja',
	'ko',
	'nl',
	'pl',
	'pt-br',
	'ru',
	'sv',
	'tr',
	'uk',
	'vi',
	'zh-cn',
	'zh-tw',
] as const;

export type SupportedLocale = ( typeof SUPPORTED_LOCALES )[ number ];

export const supportedLocaleNames: Record< SupportedLocale, string > = {
	ar: 'العربية',
	ckb: 'کوردیی ناوەندی',
	de: 'Deutsch',
	en: 'English',
	es: 'Español',
	fr: 'Français',
	he: 'עברית',
	hu: 'Magyar',
	id: 'Bahasa Indonesia',
	it: 'Italiano',
	ja: '日本語',
	ko: '한국어',
	nl: 'Nederlands',
	pl: 'Polski',
	'pt-br': 'Português (Brasil)',
	ru: 'Русский',
	sv: 'Svenska',
	tr: 'Türkçe',
	vi: 'Tiếng Việt',
	uk: 'Українська',
	'zh-cn': '简体中文',
	'zh-tw': '繁體中文',
};

const supportedLocaleSet = new Set< string >( SUPPORTED_LOCALES );

export const supportedLocales = SUPPORTED_LOCALES.filter( isSupportedLocale );

export function isSupportedLocale( locale: string | undefined ): locale is SupportedLocale {
	if ( ! locale ) {
		return false;
	}
	return supportedLocaleSet.has( locale );
}
