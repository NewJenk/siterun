import { format } from 'date-fns/format';
import { sanitizeFolderName } from '@siterun/common/lib/sanitize-folder-name';

export function generateBackupFilename( name: string ) {
	const timestamp = format( new Date(), 'yyyy-MM-dd-HH-mm-ss' );
	return sanitizeFolderName( `siterun-backup-${ name }-${ timestamp }` );
}
