import fs from 'fs';
import path from 'path';
import { SITE_EVENTS } from '@siterun/common/lib/cli-events';
import { readConfig, updateConfig } from '@siterun/common/lib/config/store';
import { arePathsEqual, isWordPressDirectory } from '@siterun/common/lib/fs-utils';
import { SiteCommandLoggerAction as LoggerAction } from '@siterun/common/logger-actions';
import { getSiteEmailDirectory } from '@siterun/common/sites/site-email';
import { __, _n, sprintf } from '@wordpress/i18n';
import { moveToTrash } from 'cli/lib/trash';
import { deleteSiteCertificate } from 'cli/lib/certificate-manager';
import { connectToDaemon, disconnectFromDaemon, emitCliEvent } from 'cli/lib/daemon-client';
import { removeDomainFromHosts } from 'cli/lib/hosts-file';
import { withSiteOperations } from 'cli/lib/site-operations';
import { stopProxyIfNoSitesNeedIt } from 'cli/lib/site-utils';
import { untildify } from 'cli/lib/utils';
import { isServerRunning, stopWordPressServer } from 'cli/lib/wordpress-server-manager';
import { Logger, LoggerError } from 'cli/logger';
import type { ConfigSite } from '@siterun/common/lib/config/schema';
import type { builder } from 'cli/commands/site/delete.command';
import type { CommandArgs } from 'cli/types';

const defaultLogger = new Logger< LoggerAction >();

export type DeleteSiteStatus = 'deleted' | 'skipped' | 'failed' | 'selected';

export type DeleteSiteOutcome = {
	identity: string;
	status: DeleteSiteStatus;
	id?: string;
	name?: string;
	path?: string;
	filePaths?: string[];
	error?: string;
	// Non-fatal problems: the site was deleted, but something was left behind (e.g. its files
	// could not be moved to trash). Machine consumers need these to distinguish a clean delete.
	warnings?: string[];
};

export type DeleteCommandResult = {
	dryRun: boolean;
	deleteFiles: boolean;
	sites: DeleteSiteOutcome[];
};

export type DeleteCommandOptions = {
	identities: string[];
	deleteFiles?: boolean;
	dryRun?: boolean;
	format?: 'text' | 'json';
	logger?: Logger< LoggerAction >;
	throwOnFailure?: boolean;
};

type ResolvedSite = {
	identity: string;
	site: ConfigSite;
	filePaths: string[];
};

function getSelectedFilePaths( site: ConfigSite, deleteFiles: boolean ): string[] {
	if ( ! deleteFiles ) {
		return [];
	}

	return [ site.path, site.technicalSiteDirectory ].filter(
		( value ): value is string => typeof value === 'string' && fs.existsSync( value )
	);
}

function resolveSiteIdentity(
	identity: string,
	sites: ConfigSite[]
): { site?: ConfigSite; error?: string } {
	const trimmed = identity.trim();
	if ( ! trimmed ) {
		return { error: __( 'The specified directory is not a siterun site.' ) };
	}

	const byId = sites.find( ( site ) => site.id === trimmed );
	if ( byId ) {
		return { site: byId };
	}

	const expandedPath = untildify( trimmed );
	const resolvedPath = path.resolve( expandedPath );
	const byPath = sites.find(
		( site ) => arePathsEqual( site.path, expandedPath ) || arePathsEqual( site.path, resolvedPath )
	);
	if ( byPath ) {
		return { site: byPath };
	}

	if ( isWordPressDirectory( resolvedPath ) ) {
		return {
			error: __( 'The specified directory is not a siterun site. Add it in the app first.' ),
		};
	}

	return { error: __( 'The specified directory is not a siterun site.' ) };
}

function outcomeForSite(
	item: ResolvedSite,
	status: DeleteSiteStatus,
	error?: string,
	warnings?: string[]
): DeleteSiteOutcome {
	const outcome: DeleteSiteOutcome = {
		identity: item.identity,
		status,
		id: item.site.id,
		name: item.site.name,
		path: item.site.path,
		filePaths: item.filePaths,
	};

	if ( error ) {
		outcome.error = error;
	}

	if ( warnings?.length ) {
		outcome.warnings = warnings;
	}

	return outcome;
}

function firstFailureError( sites: DeleteSiteOutcome[] ): LoggerError {
	const failed = sites.find( ( site ) => site.status === 'failed' );
	return new LoggerError( failed?.error ?? __( 'Failed to delete site' ) );
}

function finishWithFailures(
	result: DeleteCommandResult,
	options: { format: 'text' | 'json'; throwOnFailure: boolean }
): DeleteCommandResult {
	if ( options.format === 'json' ) {
		console.log( JSON.stringify( result ) );
	}

	if ( options.throwOnFailure ) {
		throw firstFailureError( result.sites );
	}

	process.exitCode = 1;
	return result;
}

export async function runCommand(
	siteFolder: string,
	deleteFiles: boolean = true,
	logger: Logger< LoggerAction > = defaultLogger
): Promise< { warnings: string[] } > {
	const result = await runDeleteCommand( {
		identities: [ siteFolder ],
		deleteFiles,
		logger,
		throwOnFailure: true,
	} );
	return { warnings: getWarnings( result ) };
}

function getWarnings( result: DeleteCommandResult ): string[] {
	return result.sites.flatMap( ( site ) => site.warnings ?? [] );
}

export async function runDeleteCommand(
	options: DeleteCommandOptions
): Promise< DeleteCommandResult > {
	const {
		identities,
		deleteFiles = true,
		dryRun = false,
		format = 'text',
		logger = defaultLogger,
		throwOnFailure = false,
	} = options;

	logger.reportStart( LoggerAction.LOAD_SITES, __( 'Resolving sites…' ) );
	const cliConfig = await readConfig();

	const resolved: ResolvedSite[] = [];
	const seenIds = new Set< string >();
	let validationFailed = false;
	const validationOutcomes: DeleteSiteOutcome[] = [];

	for ( const identity of identities ) {
		const { site, error } = resolveSiteIdentity( identity, cliConfig.sites );
		if ( ! site ) {
			validationFailed = true;
			validationOutcomes.push( { identity, status: 'failed', error } );
			continue;
		}

		const item: ResolvedSite = {
			identity,
			site,
			filePaths: getSelectedFilePaths( site, deleteFiles ),
		};

		if ( seenIds.has( site.id ) ) {
			validationFailed = true;
			validationOutcomes.push(
				outcomeForSite( item, 'failed', __( 'The same site was specified more than once.' ) )
			);
			continue;
		}

		seenIds.add( site.id );
		resolved.push( item );
		validationOutcomes.push( outcomeForSite( item, 'selected' ) );
	}

	if ( validationFailed ) {
		const result: DeleteCommandResult = {
			dryRun,
			deleteFiles,
			sites: validationOutcomes.map( ( outcome ) => {
				if ( outcome.status === 'selected' ) {
					return {
						...outcome,
						status: 'skipped',
						error: __( 'Skipped because the requested set failed validation.' ),
					};
				}
				return outcome;
			} ),
		};

		logger.reportError( firstFailureError( result.sites ), false );
		return finishWithFailures( result, { format, throwOnFailure } );
	}

	logger.reportSuccess(
		sprintf( _n( 'Resolved %d site', 'Resolved %d sites', resolved.length ), resolved.length )
	);

	if ( dryRun ) {
		const result: DeleteCommandResult = {
			dryRun: true,
			deleteFiles,
			sites: validationOutcomes,
		};

		if ( format === 'json' ) {
			console.log( JSON.stringify( result ) );
		} else {
			for ( const outcome of result.sites ) {
				const fileSummary =
					outcome.filePaths && outcome.filePaths.length > 0
						? outcome.filePaths.join( ', ' )
						: __( 'no files' );
				logger.reportSuccess(
					sprintf(
						// translators: 1: site name, 2: site path, 3: file paths that would be moved to Trash
						__( 'Would delete %1$s (%2$s); files: %3$s' ),
						outcome.name ?? outcome.identity,
						outcome.path ?? outcome.identity,
						fileSummary
					)
				);
			}
		}

		return result;
	}

	const outcomes: DeleteSiteOutcome[] = [];

	try {
		await withSiteOperations(
			resolved.map( ( item ) => item.site.id ),
			'delete',
			async () => {
				try {
					logger.reportStart( LoggerAction.START_DAEMON, __( 'Starting process daemon…' ) );
					await connectToDaemon();
					logger.reportSuccess( __( 'Process daemon started' ) );

					for ( const item of resolved ) {
						try {
							const warnings = await deleteSite( item.site, item.filePaths, deleteFiles, logger );
							outcomes.push( outcomeForSite( item, 'deleted', undefined, warnings ) );
						} catch ( error ) {
							const message = error instanceof Error ? error.message : String( error );
							logger.reportError( new LoggerError( message, error ), false );
							outcomes.push( outcomeForSite( item, 'failed', message ) );
						}
					}
				} finally {
					await disconnectFromDaemon();
				}
			}
		);
	} catch ( error ) {
		if ( outcomes.length === 0 && resolved.length > 0 ) {
			const message = error instanceof Error ? error.message : String( error );
			const [ first, ...rest ] = resolved;
			outcomes.push( outcomeForSite( first, 'failed', message ) );
			outcomes.push(
				...rest.map( ( item ) =>
					outcomeForSite( item, 'skipped', __( 'Skipped because the batch could not start.' ) )
				)
			);
		} else if ( throwOnFailure ) {
			throw error;
		}
	}

	const result: DeleteCommandResult = {
		dryRun: false,
		deleteFiles,
		sites: outcomes,
	};

	if ( outcomes.some( ( outcome ) => outcome.status === 'failed' ) ) {
		return finishWithFailures( result, { format, throwOnFailure } );
	}

	logger.reportResult( { warnings: getWarnings( result ) } );

	if ( format === 'json' ) {
		console.log( JSON.stringify( result ) );
	} else if ( resolved.length > 1 ) {
		const deletedCount = outcomes.filter( ( outcome ) => outcome.status === 'deleted' ).length;
		logger.reportSuccess(
			sprintf( _n( 'Deleted %d site', 'Deleted %d sites', deletedCount ), deletedCount )
		);
	}

	return result;
}

async function deleteSite(
	site: ConfigSite,
	filePaths: string[],
	deleteFiles: boolean,
	logger: Logger< LoggerAction >
): Promise< string[] > {
	const warnings: string[] = [];
	const runningProcess = await isServerRunning( site.id );
	if ( runningProcess ) {
		logger.reportStart( LoggerAction.STOP_SITE, __( 'Stopping WordPress server…' ) );
		await stopWordPressServer( site.id );
		logger.reportSuccess( __( 'WordPress server stopped' ) );
		await stopProxyIfNoSitesNeedIt( site.id, logger );
	}

	if ( site.customDomain ) {
		logger.reportStart(
			LoggerAction.REMOVE_DOMAIN_FROM_HOSTS,
			__( 'Removing domain from hosts file…' )
		);
		await removeDomainFromHosts( site.customDomain );
		logger.reportSuccess( __( 'Domain removed from hosts file' ) );

		if ( site.enableHttps ) {
			logger.reportStart( LoggerAction.DELETE_CERT, __( 'Deleting SSL certificates…' ) );
			deleteSiteCertificate( site.customDomain );
			logger.reportSuccess( __( 'SSL certificates deleted' ) );
		}
	}

	// The site's record holds its connections and settings, so they go with it.
	await updateConfig( ( { sites } ) => {
		const siteIndex = sites.findIndex( ( s ) => arePathsEqual( s.path, site.path ) );
		if ( siteIndex === -1 ) {
			throw new LoggerError( __( 'The specified directory is not a siterun site.' ) );
		}
		sites.splice( siteIndex, 1 );
	} );

	// The email the site sent and its file hashes live in siterun's directory, not the site's.
	try {
		fs.rmSync( getSiteEmailDirectory( site.id ), { recursive: true, force: true } );
	} catch ( error ) {
		logger.reportError(
			new LoggerError( __( 'Failed to delete the email files. Proceeding anyway…' ), error ),
			false
		);
	}

	if ( deleteFiles ) {
		// Imported sites have both a visible site directory and a
		// hidden technical directory under ~/.siterun/imports; delete
		// both if they exist.
		if ( filePaths.length > 0 ) {
			logger.reportStart( LoggerAction.DELETE_FILES, __( 'Moving site files to trash…' ) );
			// The site is already out of the config by this point, so a trash failure must not
			// abort the rest of the delete — otherwise the DELETED event never fires and the UI
			// keeps showing a site that no longer exists.
			let trashError: unknown;
			try {
				await moveToTrash( filePaths );
			} catch ( error ) {
				trashError = error;
			}
			// Check the disk too: on Windows, the trash binary can exit 0 without moving everything.
			const remainingPaths = filePaths.filter( ( filePath ) => fs.existsSync( filePath ) );
			if ( remainingPaths.length === 0 ) {
				logger.reportSuccess( __( 'Site files moved to trash' ) );
			} else {
				const warning = sprintf(
					// translators: %s: the folders that are still on disk, separated by commas
					__( 'The site files could not be moved to trash. Delete them yourself: %s' ),
					remainingPaths.join( ', ' )
				);
				warnings.push( warning );
				logger.reportError( new LoggerError( warning, trashError ), false );
			}
		} else {
			logger.reportSuccess( __( 'Site files already removed' ) );
		}
	}

	await emitCliEvent( { event: SITE_EVENTS.DELETED, data: { siteId: site.id } } );

	return warnings;
}

function collectIdentities( argv: { sites?: string | string[]; path: string } ): string[] {
	if ( Array.isArray( argv.sites ) && argv.sites.length > 0 ) {
		return argv.sites;
	}

	if ( typeof argv.sites === 'string' && argv.sites.length > 0 ) {
		return [ argv.sites ];
	}

	return [ argv.path ];
}
export async function commandHandler( argv: CommandArgs< typeof builder > ) {
	try {
		await runDeleteCommand( {
			identities: collectIdentities( argv ),
			deleteFiles: argv.files,
			dryRun: argv.dryRun,
			format: argv.format,
		} );
	} catch ( error ) {
		if ( error instanceof LoggerError ) {
			defaultLogger.reportError( error );
		} else {
			const loggerError = new LoggerError( __( 'Failed to delete site' ), error );
			defaultLogger.reportError( loggerError );
		}
	}
}
