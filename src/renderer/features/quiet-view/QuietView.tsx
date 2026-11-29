import { useEffect } from 'react';
import { __ } from '@wordpress/i18n';
import { fullscreenExit } from '@wordpress/icons';
import { Button, Icon, Text } from '@wordpress/ui';
import { SiterunWordmark } from '../../components/SiterunWordmark';
import { PixelMark } from './PixelMark';
import './quiet-view.css';

interface Props {
	onExit: () => void;
}

export function QuietView( { onExit }: Props ) {
	useEffect( () => {
		const onKeyDown = ( event: KeyboardEvent ) => {
			if ( event.key === 'Escape' ) {
				onExit();
			}
		};
		window.addEventListener( 'keydown', onKeyDown );
		return () => window.removeEventListener( 'keydown', onKeyDown );
	}, [ onExit ] );

	return (
		<section className="quiet-view" aria-label={ __( 'Quiet view', 'siterun' ) }>
			<div className="quiet-art" aria-hidden="true">
				<PixelMark className="quiet-mark" />
				<SiterunWordmark className="quiet-wordmark" />
			</div>
			<Text variant="body-lg" className="quiet-quote">
				{ __( 'Less to look at. More to make.', 'siterun' ) }
			</Text>
			<Button variant="minimal" tone="neutral" size="compact" onClick={ onExit }>
				<Icon icon={ fullscreenExit } size={ 16 } />
				{ __( 'Show details', 'siterun' ) }
			</Button>
		</section>
	);
}
