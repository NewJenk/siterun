import { __ } from '@wordpress/i18n';
import { StudioArgv } from 'cli/types';

export const builder = ( yargs: StudioArgv ) => {
	return yargs.option( 'id', {
		type: 'string',
		demandOption: true,
		describe: __( 'Site id' ),
	} );
};

export const registerCommand = ( yargs: StudioArgv ) => {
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
