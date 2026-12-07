import { locale_data as ar } from '@siterun/common/translations/siterun-ar.jed.json';
import { locale_data as ckb } from '@siterun/common/translations/siterun-ckb.jed.json';
import { locale_data as de } from '@siterun/common/translations/siterun-de.jed.json';
import { locale_data as es } from '@siterun/common/translations/siterun-es.jed.json';
import { locale_data as fr } from '@siterun/common/translations/siterun-fr.jed.json';
import { locale_data as he } from '@siterun/common/translations/siterun-he.jed.json';
import { locale_data as hu } from '@siterun/common/translations/siterun-hu.jed.json';
import { locale_data as id } from '@siterun/common/translations/siterun-id.jed.json';
import { locale_data as it } from '@siterun/common/translations/siterun-it.jed.json';
import { locale_data as ja } from '@siterun/common/translations/siterun-ja.jed.json';
import { locale_data as ko } from '@siterun/common/translations/siterun-ko.jed.json';
import { locale_data as nl } from '@siterun/common/translations/siterun-nl.jed.json';
import { locale_data as pl } from '@siterun/common/translations/siterun-pl.jed.json';
import { locale_data as ptBR } from '@siterun/common/translations/siterun-pt-br.jed.json';
import { locale_data as ru } from '@siterun/common/translations/siterun-ru.jed.json';
import { locale_data as sv } from '@siterun/common/translations/siterun-sv.jed.json';
import { locale_data as tr } from '@siterun/common/translations/siterun-tr.jed.json';
import { locale_data as uk } from '@siterun/common/translations/siterun-uk.jed.json';
import { locale_data as vi } from '@siterun/common/translations/siterun-vi.jed.json';
import { locale_data as zhCN } from '@siterun/common/translations/siterun-zh-cn.jed.json';
import { locale_data as zhTW } from '@siterun/common/translations/siterun-zh-tw.jed.json';

type LocaleData = {
	messages: Record< string, string[] | { domain: string; 'plural-forms': string; lang: string } >;
};
type SupportedLocale =
	| 'ar'
	| 'ckb'
	| 'de'
	| 'en'
	| 'es'
	| 'fr'
	| 'he'
	| 'hu'
	| 'id'
	| 'it'
	| 'ja'
	| 'ko'
	| 'nl'
	| 'pl'
	| 'pt-br'
	| 'ru'
	| 'sv'
	| 'tr'
	| 'uk'
	| 'vi'
	| 'zh-cn'
	| 'zh-tw';

export const localeDataDictionary: Record< SupportedLocale, LocaleData | null > = {
	ar,
	ckb,
	de,
	en: null,
	es,
	fr,
	he,
	hu,
	id,
	it,
	ja,
	ko,
	nl,
	pl,
	'pt-br': ptBR,
	ru,
	sv,
	tr,
	uk,
	vi,
	'zh-cn': zhCN,
	'zh-tw': zhTW,
};
