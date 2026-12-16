import { useEffect, useRef, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { Button, Dialog, Notice, Stack, SwitchControl, Text } from '@wordpress/ui';
import type { OperationProgress, Site, StaticScopeStatus } from '@shared/types';
import { ProgressNotice } from './ProgressNotice';

interface Props {
	site: Site | null;
	open: boolean;
	busy: OperationProgress | null;
	onShare: ( includeStarter: boolean ) => void;
	onCheck: () => Promise< StaticScopeStatus >;
	onFix: ( target: 'admin' | 'sync' ) => void;
	onClose: () => void;
}

function ready( status: StaticScopeStatus | null ): boolean {
	return Boolean( status?.active && status.syncActive );
}

function whatIsMissing( status: StaticScopeStatus ): string {
	if ( ! status.installed ) {
		return __( 'StaticScope is not installed on this site.', 'siterun' );
	}
	if ( ! status.active ) {
		return __( 'StaticScope is turned off. Turn it on in Plugins, then try again.', 'siterun' );
	}
	if ( ! status.syncInstalled ) {
		return __( 'StaticScope Content Sync is not installed on this site.', 'siterun' );
	}
	if ( ! status.syncActive ) {
		return __( 'Content Sync is turned off. Turn it on in Plugins, then try again.', 'siterun' );
	}
	return __( 'StaticScope is not ready to share this site yet.', 'siterun' );
}

export function ShareSiteDialog( {
	site,
	open,
	busy,
	onShare,
	onCheck,
	onFix,
	onClose
}: Props ) {
	const [ includeStarter, setIncludeStarter ] = useState( true );
	const [ status, setStatus ] = useState< StaticScopeStatus | null >( null );
	const [ checking, setChecking ] = useState( false );
	const [ attempt, setAttempt ] = useState( 0 );
	const check = useRef( onCheck );
	const siteId = site?.id ?? null;

	useEffect( () => {
		check.current = onCheck;
	} );

	useEffect( () => {
		if ( ! open || ! siteId ) {
			return;
		}

		let alive = true;
		setStatus( null );
		setIncludeStarter( true );
		setChecking( true );

		void check
			.current()
			.then( ( next ) => {
				if ( alive ) {
					setStatus( next );
				}
			} )
			.catch( () => {
				if ( alive ) {
					setStatus( null );
				}
			} )
			.finally( () => {
				if ( alive ) {
					setChecking( false );
				}
			} );

		return () => {
			alive = false;
		};
	}, [ open, siteId, attempt ] );

	if ( ! site ) {
		return null;
	}

	const packaging = Boolean( busy );
	const blocked = packaging || checking;
	const canShare = ready( status ) && ! blocked;

	return (
		<Dialog.Root
			open={ open }
			onOpenChange={ ( next, details ) => {
				if ( next ) {
					return;
				}
				if ( packaging ) {
					details.cancel();
					return;
				}
				onClose();
			} }
		>
			<Dialog.Popup size="small" className="share-site-dialog">
				<Dialog.Header>
					<Dialog.Title>{ __( 'Share this site', 'siterun' ) }</Dialog.Title>
					{ packaging ? null : <Dialog.CloseIcon /> }
				</Dialog.Header>
				<Dialog.Content>
					<Stack direction="column" gap="lg">
						{ busy ? <ProgressNotice message={ busy.message } /> : null }

						{ checking ? (
							<Text variant="body-sm" className="muted">
								{ __( 'Checking StaticScope…', 'siterun' ) }
							</Text>
						) : null }

						{ ! checking && status && ! ready( status ) ? (
							<Notice.Root intent="warning">
								<Notice.Description>{ whatIsMissing( status ) }</Notice.Description>
								<Notice.Actions>
									<Button
										variant="outline"
										tone="neutral"
										size="compact"
										onClick={ () => onFix( ready( status ) ? 'sync' : 'admin' ) }
									>
										{ ready( status )
											? __( 'Open StaticScope', 'siterun' )
											: __( 'Open WP Admin', 'siterun' ) }
									</Button>
								</Notice.Actions>
							</Notice.Root>
						) : null }

						{ status && ready( status ) && status.configured && status.repository ? (
							<Text variant="body-md">
								{ sprintf(
									/* translators: 1: repository address, 2: branch. */
									__( 'Connected to %1$s on %2$s.', 'siterun' ),
									status.repository,
									status.branch || 'main'
								) }
							</Text>
						) : null }

						{ status && ready( status ) && ! status.configured ? (
							<Notice.Root intent="warning">
								<Notice.Description>
									{ __(
										'No content repository is connected yet. The package will carry the theme and code, but content will not sync until you connect one.', 'siterun'
									) }
								</Notice.Description>
								<Notice.Actions>
									<Button
										variant="outline"
										tone="neutral"
										size="compact"
										onClick={ () => onFix( 'sync' ) }
									>
										{ __( 'Open StaticScope', 'siterun' ) }
									</Button>
								</Notice.Actions>
							</Notice.Root>
						) : null }

						{ ! checking && ! status ? (
							<Notice.Root intent="error">
								<Notice.Description>
									{ __( 'StaticScope did not answer for this site. Try again in a moment.', 'siterun' ) }
								</Notice.Description>
								<Notice.Actions>
									<Button
										variant="outline"
										tone="neutral"
										size="compact"
										onClick={ () => setAttempt( ( value ) => value + 1 ) }
									>
										{ __( 'Try again', 'siterun' ) }
									</Button>
								</Notice.Actions>
							</Notice.Root>
						) : null }

						<Text variant="body-md">
							{ sprintf(
								/* translators: %s: the site's name. */
								__(
									'One file holds what %s runs, so a teammate can join it with siterun. Send it however you already share files.', 'siterun'
								),
								site.name
							) }
						</Text>

						<Text variant="body-sm" className="muted">
							{ __(
								'The package includes the theme and any plugin WordPress.org does not publish. StaticScope and its add-ons are not included: your teammate downloads them with their own key.', 'siterun'
							) }
						</Text>

						{ status && ready( status ) && status.configured && status.repository ? (
							<Text variant="body-sm" className="muted">
								{ __(
									'The package does not include your sync key. Send the key separately, or use Invite a teammate in StaticScope to include it in one file.', 'siterun'
								) }
							</Text>
						) : null }

						<SwitchControl
							label={ __( 'Include a starter copy of the site', 'siterun' ) }
							description={ __(
								'Adds the database once, so users, menus, widgets and settings come across. The licence key and sync token are removed first.', 'siterun'
							) }
							checked={ includeStarter }
							disabled={ blocked }
							onCheckedChange={ setIncludeStarter }
						/>

						{ includeStarter ? (
							<Text variant="body-sm" className="muted">
								{ __(
									'The starter still holds the site’s users and content. Send the package only to people who should have them.', 'siterun'
								) }
							</Text>
						) : null }
					</Stack>
				</Dialog.Content>
				<Dialog.Footer>
					<Button variant="minimal" tone="neutral" disabled={ packaging } onClick={ onClose }>
						{ __( 'Cancel', 'siterun' ) }
					</Button>
					<Button
						variant="solid"
						tone="brand"
						disabled={ ! canShare }
						loading={ Boolean( busy ) }
						loadingAnnouncement={ __( 'Packaging the site', 'siterun' ) }
						onClick={ () => onShare( includeStarter ) }
					>
						{ __( 'Save package…', 'siterun' ) }
					</Button>
				</Dialog.Footer>
			</Dialog.Popup>
		</Dialog.Root>
	);
}
