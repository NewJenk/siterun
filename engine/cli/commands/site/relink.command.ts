import { __ } from '@wordpress/i18n';
import { SiterunArgv } from 'cli/types';

export const builder = ( yargs: SiterunArgv ) => {
	return yargs.option( 'id', {
		type: 'string',
		demandOption: true,
		describe: __( 'Site id' ),
	} );
};

export const registerCommand = ( yargs: SiterunArgv ) => {
	return yargs.command( {
		command: 'relink',
		describe: false,
		builder,
		handler: async ( argv ) => {
			const { commandHandler } = await import( 'cli/commands/site/relink' );
			return commandHandler( argv );
		},
	} );
};
