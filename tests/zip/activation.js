/**
 * Activation test for the deployable plugin ZIP file.
 *
 * The ZIP file generated during the deployment is what users actually install,
 * and it can differ from the repository, since `.distignore` may exclude a file
 * the plugin needs at runtime. The ZIP file is therefore installed into a fresh
 * WordPress Playground instance the same way the plugin installer does it, and
 * the test fails if the activation produces any PHP error.
 */
const { spawnSync } = require( 'node:child_process' );
const {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} = require( 'node:fs' );
const { tmpdir } = require( 'node:os' );
const path = require( 'node:path' );

const { getPhpVersion } = require( '../e2e/php-version' );

/**
 * Slug of the plugin, which is also the name of its directory inside the ZIP.
 *
 * @type {string}
 */
const SLUG = 'block-control';

/**
 * Directory the log directory of the host is mounted to.
 *
 * It is outside of the plugins directory, so that WordPress never mistakes it
 * for a plugin of its own.
 *
 * @type {string}
 */
const LOG_DIRECTORY = '/wordpress/wp-content/playground-logs';

/**
 * Directory the ZIP directory of the host is mounted to.
 *
 * @type {string}
 */
const ZIP_DIRECTORY = '/wordpress/wp-content/playground-zip';

/**
 * Get the blueprint installing and activating the ZIP file.
 *
 * @param	{string}	zipFile Name of the ZIP file inside the mounted directory
 * @param	{string}	phpVersion The PHP version to boot
 * @param	{string}	wpVersion The WordPress version to boot
 * @return	{object} The blueprint
 */
const getBlueprint = ( zipFile, phpVersion, wpVersion ) => ( {
	$schema: 'https://playground.wordpress.net/blueprint-schema.json',
	preferredVersions: {
		php: phpVersion,
		wp: wpVersion,
	},
	steps: [
		{
			// a fatal error ends the request and is only visible in the output,
			// while every notice, warning and deprecation is collected in a log
			// file on the host, since an activation can fail without being fatal
			step: 'defineWpConfigConsts',
			consts: {
				WP_DEBUG: true,
				WP_DEBUG_DISPLAY: true,
				WP_DEBUG_LOG: `${ LOG_DIRECTORY }/debug.log`,
			},
		},
		{
			step: 'installPlugin',
			pluginData: {
				resource: 'vfs',
				path: `${ ZIP_DIRECTORY }/${ zipFile }`,
			},
			options: {
				activate: true,
			},
		},
		{
			step: 'runPHP',
			code: `<?php
			require_once '/wordpress/wp-load.php';
			require_once ABSPATH . 'wp-admin/includes/plugin.php';

			if ( ! is_plugin_active( '${ SLUG }/${ SLUG }.php' ) ) {
				throw new Exception( 'The plugin is not active after installing the ZIP file.' );
			}
			`,
		},
	],
} );

/**
 * Run the activation test.
 *
 * @param	{string}	zipPath Path to the ZIP file to test
 * @return	{boolean} Whether the plugin has been activated without any error
 */
const testActivation = ( zipPath ) => {
	if ( ! existsSync( zipPath ) ) {
		// eslint-disable-next-line no-console
		console.error( `The ZIP file '${ zipPath }' does not exist.` );

		return false;
	}

	const phpVersion = getPhpVersion();
	const wpVersion = process.env.PLAYGROUND_WP || 'latest';
	const workingDirectory = mkdtempSync(
		path.join( tmpdir(), 'block-control-zip-' )
	);
	// the mounted directory contains the ZIP file only, so that nothing else of
	// the host is exposed to the Playground instance
	const logDirectory = path.join( workingDirectory, 'logs' );
	const zipDirectory = path.join( workingDirectory, 'zip' );
	const zipFile = path.basename( zipPath );

	mkdirSync( logDirectory );
	mkdirSync( zipDirectory );
	copyFileSync( zipPath, path.join( zipDirectory, zipFile ) );

	const blueprint = path.join( workingDirectory, 'blueprint.json' );

	writeFileSync(
		blueprint,
		JSON.stringify(
			getBlueprint( zipFile, phpVersion, wpVersion ),
			null,
			'\t'
		)
	);

	// eslint-disable-next-line no-console
	console.log(
		`Installing '${ zipFile }' on PHP ${ phpVersion } and WordPress ${ wpVersion }…`
	);

	const { status } = spawnSync(
		'npx',
		[
			'wp-playground-cli',
			'run-blueprint',
			`--blueprint=${ blueprint }`,
			`--mount=${ zipDirectory }:${ ZIP_DIRECTORY }`,
			`--mount=${ logDirectory }:${ LOG_DIRECTORY }`,
			'--verbosity=quiet',
		],
		{ stdio: 'inherit' }
	);

	const log = path.join( logDirectory, 'debug.log' );
	const errors = existsSync( log ) ? readFileSync( log, 'utf8' ).trim() : '';

	if ( errors ) {
		// eslint-disable-next-line no-console
		console.error( `\nThe activation produced PHP errors:\n\n${ errors }` );
	}

	if ( status !== 0 ) {
		// eslint-disable-next-line no-console
		console.error(
			`\nThe plugin could not be installed and activated (exit code ${ status }).`
		);

		return false;
	}

	if ( errors ) {
		return false;
	}

	// eslint-disable-next-line no-console
	console.log( '\nThe plugin has been activated without any error.' );

	return true;
};

const zipPath = path.resolve(
	process.argv[ 2 ] || process.env.PLUGIN_ZIP || `${ SLUG }.zip`
);

if ( ! testActivation( zipPath ) ) {
	process.exitCode = 1;
}
