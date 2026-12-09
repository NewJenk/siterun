import { useEffect, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { Button, Dialog, Notice, Stack, SwitchControl, Text } from '@wordpress/ui';
import type { OperationProgress, Site } from '@shared/types';
import { ProgressNotice } from './ProgressNotice';

interface Props {
	site: Site | null;
	open: boolean;
	busy: OperationProgress | null;
	onShare: ( includeStarter: boolean ) => void;
	onClose: () => void;
}

export function ShareSiteDialog( { site, open, busy, onShare, onClose }: Props ) {
	const [ includeStarter, setIncludeStarter ] = useState( true );

	useEffect( () => {
		if ( open ) {
			setIncludeStarter( true );
		}
	}, [ open ] );

	if ( ! site ) {
		return null;
	}

	const blocked = Boolean( busy );

	return (
		<Dialog.Root
			open={ open }
			onOpenChange={ ( next, details ) => {
				if ( next ) {
					return;
				}
				if ( blocked ) {
					details.cancel();
					return;
				}
				onClose();
			} }
		>
			<Dialog.Popup size="small" className="share-site-dialog">
				<Dialog.Header>
					<Dialog.Title>{ __( 'Share this site', 'siterun' ) }</Dialog.Title>
					{ blocked ? null : <Dialog.CloseIcon /> }
				</Dialog.Header>
				<Dialog.Content>
					<Stack direction="column" gap="lg">
						{ busy ? <ProgressNotice message={ busy.message } /> : null }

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

						{ ! includeStarter ? (
							<Notice.Root intent="info">
								<Notice.Description>
									{ __(
										'Without a starter the site starts empty. Posts, pages and media still arrive through content sync, but menus and settings do not.', 'siterun'
									) }
								</Notice.Description>
							</Notice.Root>
						) : null }
					</Stack>
				</Dialog.Content>
				<Dialog.Footer>
					<Button variant="minimal" tone="neutral" disabled={ blocked } onClick={ onClose }>
						{ __( 'Cancel', 'siterun' ) }
					</Button>
					<Button
						variant="solid"
						tone="brand"
						loading={ blocked }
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
