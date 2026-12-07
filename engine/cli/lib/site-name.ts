import { readConfig } from '@siterun/common/lib/config/store';
import { generateSiteName as generateSiteNameShared } from '@siterun/common/lib/generate-site-name';
import { SITERUN_SITES_ROOT } from 'cli/lib/site-paths';

export async function generateSiteName(): Promise< string > {
	const cliConfig = await readConfig();
	const usedNames = cliConfig.sites.map( ( site ) => site.name );
	return generateSiteNameShared( usedNames, SITERUN_SITES_ROOT );
}
