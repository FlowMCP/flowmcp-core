import { describe, test, expect } from '@jest/globals'
import * as nodePath from 'node:path'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'

import { EnvironmentManager } from '../../../src/v4/task/EnvironmentManager.mjs'


// Fake absolute path only, nothing is ever written below it
const resourcesFolder = join( tmpdir(), 'flowmcp-fake-resources' )

const createMain = ( overrides = {} ) => ( { namespace: 'geo', ...overrides } )

const createCodes = () => ( {
    'GEO-001': { severity: 'ERROR', message: 'Failed', detail: ' for {name} in {where}', action: ' Retry.' },
    'GEO-002': { severity: 'WARNING', message: 'Slow' },
    'GEO-003': { severity: 'INFO', message: 'Note', detail: ' {file}' }
} )

const createConfig = ( overrides = {} ) => ( {
    errorCodes: createCodes(),
    resources: {},
    settings: {},
    ...overrides
} )

const catchError = ( { fn } ) => {
    try {
        fn()

        return { error: null }
    } catch( error ) {
        return { error }
    }
}

const createManager = ( options = {} ) => {
    const { schema = createMain(), sharedLists = {}, libraries = {} } = options
    // An explicitly passed folder (even undefined) wins over the default
    const folder = Object.hasOwn( options, 'folder' ) ? options['folder'] : resourcesFolder
    const { environmentManager } = EnvironmentManager
        .create( { schema, sharedLists, libraries, resourcesFolder: folder } )

    return { environmentManager }
}

const initWith = ( { config, ...options } ) => {
    const { environmentManager } = createManager( options )
    const result = environmentManager.createManagers( { config } )

    return result
}

// Calls createManagers and returns the thrown error for code / findings assertions
const initError = ( { config, ...options } ) => {
    const { environmentManager } = createManager( options )
    const { error } = catchError( { fn: () => environmentManager.createManagers( { config } ) } )

    return { error }
}

const expectSingle = ( { error, code, values } ) => {
    expect( error ).toBeInstanceOf( Error )
    expect( error.code ).toBe( code )
    expect( error.message.startsWith( `${ code }:` ) ).toBe( true )
    const expected = values === undefined ? [ { code } ] : [ { code, values } ]
    expect( error.findings ).toEqual( expected )
}


describe( 'EnvironmentManager', () => {
    describe( 'create() — stage one only collects findings', () => {
        test( 'returns an environmentManager and does not throw for a valid main', () => {
            const { environmentManager } = EnvironmentManager
                .create( { schema: createMain(), sharedLists: {}, libraries: {}, resourcesFolder } )

            expect( typeof environmentManager.createManagers ).toBe( 'function' )
        } )


        test.each( [
            [ 'undefined', undefined ],
            [ 'null', null ],
            [ 'array', [] ],
            [ 'string', 'geo' ],
            [ 'empty object', {} ],
            [ 'empty namespace', { namespace: '' } ],
            [ 'numeric namespace', { namespace: 5 } ],
            [ 'class instance', new ( class Schema { namespace = 'geo' } )() ]
        ] )( 'does not throw at create for schema %s, ENVM-005 is thrown at createManagers', ( _label, schema ) => {
            const { environmentManager } = EnvironmentManager
                .create( { schema, sharedLists: {}, libraries: {}, resourcesFolder } )
            const { error } = catchError( { fn: () => environmentManager.createManagers( { config: createConfig() } ) } )

            expectSingle( { error, code: 'ENVM-005' } )
            expect( error.message ).toBe( 'ENVM-005: schema must be the main object with a namespace' )
        } )


        test.each( [
            [ 'string', 'lodash' ],
            [ 'array with number', [ 1 ] ],
            [ 'array with empty string', [ '' ] ],
            [ 'plain object', { lodash: true } ],
            [ 'null', null ]
        ] )( 'ENVM-020 for requiredLibraries as %s', ( _label, requiredLibraries ) => {
            const schema = createMain( { requiredLibraries } )
            const { error: createError } = catchError( { fn: () => createManager( { schema } ) } )
            const { error } = initError( { config: createConfig(), schema } )

            expect( createError ).toBeNull()
            expectSingle( { error, code: 'ENVM-020' } )
            expect( error.message ).toBe( 'ENVM-020: main.requiredLibraries must be an array of library names' )
        } )


        test( 'ENVM-021 for every declared library that is not injected, in declaration order', () => {
            const schema = createMain( { requiredLibraries: [ 'lodash', 'dayjs', 'zod' ] } )
            const { error } = initError( { config: createConfig(), schema, libraries: { dayjs: {} } } )

            expect( error.code ).toBe( 'ENVM-021' )
            expect( error.findings ).toEqual( [
                { code: 'ENVM-021', values: { library: 'lodash' } },
                { code: 'ENVM-021', values: { library: 'zod' } }
            ] )
            expect( error.message )
                .toBe( "ENVM-021: required library not injected 'lodash'; ENVM-021: required library not injected 'zod'" )
        } )


        test.each( [
            [ 'undefined value', { lodash: undefined } ],
            [ 'null value', { lodash: null } ],
            [ 'libraries undefined', undefined ],
            [ 'libraries null', null ],
            [ 'libraries array', [] ]
        ] )( 'ENVM-021 when the library is injected as %s', ( _label, libraries ) => {
            const schema = createMain( { requiredLibraries: [ 'lodash' ] } )
            const { error } = initError( { config: createConfig(), schema, libraries } )

            expectSingle( { error, code: 'ENVM-021', values: { library: 'lodash' } } )
        } )


        test.each( [
            [ 'string', 'evmChains' ],
            [ 'array of strings', [ 'evmChains' ] ],
            [ 'array with number ref', [ { ref: 5, version: '1.0.0' } ] ],
            [ 'array with null', [ null ] ],
            [ 'array with array entry', [ [ 'evmChains' ] ] ],
            [ 'plain object', { ref: 'evmChains' } ]
        ] )( 'ENVM-030 for sharedLists as %s', ( _label, sharedLists ) => {
            const schema = createMain( { sharedLists } )
            const { error } = initError( { config: createConfig(), schema } )

            expectSingle( { error, code: 'ENVM-030' } )
            expect( error.message ).toBe( 'ENVM-030: main.sharedLists must be an array of { ref, version }' )
        } )


        test( 'ENVM-031 for every declared list that is not injected', () => {
            const schema = createMain( { sharedLists: [ { ref: 'evmChains', version: '1.0.0' }, { ref: 'countries', version: '1.0.0' } ] } )
            const { error } = initError( { config: createConfig(), schema, sharedLists: { countries: [ 'DE' ] } } )

            expectSingle( { error, code: 'ENVM-031', values: { ref: 'evmChains' } } )
            expect( error.message ).toBe( "ENVM-031: shared list declared in main but not injected 'evmChains'" )
        } )


        test.each( [
            [ 'null value', { evmChains: null } ],
            [ 'sharedLists undefined', undefined ],
            [ 'sharedLists array', [] ]
        ] )( 'ENVM-031 when the list is injected as %s', ( _label, sharedLists ) => {
            const schema = createMain( { sharedLists: [ { ref: 'evmChains', version: '1.0.0' } ] } )
            const { error } = initError( { config: createConfig(), schema, sharedLists } )

            expectSingle( { error, code: 'ENVM-031', values: { ref: 'evmChains' } } )
        } )


        test( 'createManagers throws ALL findings together in one Error joined with "; "', () => {
            const schema = createMain( {
                requiredLibraries: [ 'lodash' ],
                sharedLists: [ { ref: 'evmChains', version: '1.0.0' } ]
            } )
            const { error } = initError( { config: { errorCodes: createCodes(), extra: 1 }, schema } )

            expect( error.code ).toBe( 'ENVM-021' )
            expect( error.findings.map( ( { code } ) => code ) )
                .toEqual( [ 'ENVM-021', 'ENVM-031', 'ENVM-002', 'ENVM-002', 'ENVM-003' ] )
            expect( error.message.split( '; ' ) ).toEqual( [
                "ENVM-021: required library not injected 'lodash'",
                "ENVM-031: shared list declared in main but not injected 'evmChains'",
                "ENVM-002: config key missing 'resources'",
                "ENVM-002: config key missing 'settings'",
                "ENVM-003: config key not allowed 'extra' (allowed: errorCodes, resources, settings)"
            ] )
        } )


        test( 'invalid schema skips content checks but still reports config shape findings', () => {
            const { error } = initError( { config: { errorCodes: {} }, schema: null } )

            expect( error.findings.map( ( { code } ) => code ) ).toEqual( [ 'ENVM-005', 'ENVM-002', 'ENVM-002' ] )
        } )


        test( 'the same instance throws the same findings on every createManagers call', () => {
            const { environmentManager } = createManager( { schema: null } )
            const { error: first } = catchError( { fn: () => environmentManager.createManagers( { config: createConfig() } ) } )
            const { error: second } = catchError( { fn: () => environmentManager.createManagers( { config: createConfig() } ) } )

            expect( first.message ).toBe( second.message )
            expect( first.code ).toBe( 'ENVM-005' )
        } )
    } )


    describe( 'createManagers() — config shape', () => {
        test( 'accepts a valid config and returns the five managers', () => {
            const result = initWith( { config: createConfig() } )

            expect( Object.keys( result ).sort() ).toEqual( [
                'errorManager', 'librariesManager', 'resourcesManager', 'settingsManager', 'sharedListsManager'
            ] )
            expect( typeof result['errorManager']['text'] ).toBe( 'function' )
            expect( typeof result['librariesManager']['import'] ).toBe( 'function' )
        } )


        test.each( [
            [ 'null', null ],
            [ 'undefined', undefined ],
            [ 'array', [] ],
            [ 'string', 'config' ],
            [ 'number', 5 ],
            [ 'class instance', new ( class Config {} )() ]
        ] )( 'ENVM-001 for config as %s', ( _label, config ) => {
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-001' } )
            expect( error.message ).toBe( 'ENVM-001: config must be a plain object' )
        } )


        test.each( [ 'errorCodes', 'resources', 'settings' ] )( 'ENVM-002 when key %s is missing', ( key ) => {
            const config = createConfig()
            delete config[ key ]
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-002', values: { key } } )
            expect( error.message ).toBe( `ENVM-002: config key missing '${ key }'` )
        } )


        test( 'ENVM-002 for every missing key of an empty config', () => {
            const { error } = initError( { config: {} } )

            expect( error.findings ).toEqual( [
                { code: 'ENVM-002', values: { key: 'errorCodes' } },
                { code: 'ENVM-002', values: { key: 'resources' } },
                { code: 'ENVM-002', values: { key: 'settings' } }
            ] )
        } )


        test( 'ENVM-003 for an extra key, allowed keys are exactly errorCodes, resources, settings', () => {
            const { error } = initError( { config: createConfig( { handlers: {} } ) } )

            expectSingle( {
                error,
                code: 'ENVM-003',
                values: { key: 'handlers', allowed: 'errorCodes, resources, settings' }
            } )
            expect( error.message )
                .toBe( "ENVM-003: config key not allowed 'handlers' (allowed: errorCodes, resources, settings)" )
        } )


        test( 'ENVM-004 for a function value, with the path', () => {
            const config = createConfig( { settings: { callback: () => 1 } } )
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-004', values: { path: 'config.settings.callback', found: 'function' } } )
            expect( error.message ).toBe( 'ENVM-004: config is not JSON at config.settings.callback (function)' )
        } )


        test.each( [
            [ 'Infinity', Infinity, 'Infinity' ],
            [ '-Infinity', -Infinity, '-Infinity' ],
            [ 'NaN', NaN, 'NaN' ],
            [ 'undefined', undefined, 'undefined' ],
            [ 'Date', new Date( 0 ), 'object' ],
            [ 'class instance', new ( class Thing {} )(), 'object' ],
            [ 'Map', new Map(), 'object' ],
            [ 'bigint', 10n, 'bigint' ],
            [ 'symbol', Symbol( 'x' ), 'symbol' ]
        ] )( 'ENVM-004 for settings value %s', ( _label, value, found ) => {
            const { error } = initError( { config: createConfig( { settings: { value } } ) } )

            expectSingle( { error, code: 'ENVM-004', values: { path: 'config.settings.value', found } } )
        } )


        test( 'ENVM-004 reports the path through arrays and nested objects', () => {
            const config = createConfig( { settings: { list: [ 1, { deep: Infinity } ], ok: [ 'a', null, true, 1.5 ] } } )
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-004', values: { path: 'config.settings.list[1].deep', found: 'Infinity' } } )
        } )


        test( 'ENVM-004 in errorCodes and resources is found as well', () => {
            const config = createConfig( {
                errorCodes: { 'GEO-001': { severity: 'ERROR', message: () => 'x' } },
                resources: { poi: new Date( 0 ) }
            } )
            const { error } = initError( { config } )

            expect( error.findings ).toEqual( [
                { code: 'ENVM-004', values: { path: 'config.errorCodes.GEO-001.message', found: 'function' } },
                { code: 'ENVM-004', values: { path: 'config.resources.poi', found: 'object' } }
            ] )
        } )


        test( 'ENVM-004 collects several findings at once', () => {
            const { error } = initError( { config: createConfig( { settings: { a: Infinity, b: () => 1 } } ) } )

            expect( error.findings.map( ( { values } ) => values['path'] ) )
                .toEqual( [ 'config.settings.a', 'config.settings.b' ] )
        } )


        test( 'content checks are skipped while shape findings exist', () => {
            const config = { errorCodes: { bad: 1 }, settings: {} }
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-002', values: { key: 'resources' } } )
        } )


        test.each( [
            [ 'null', null ],
            [ 'array', [] ],
            [ 'string', 'osm' ],
            [ 'number', 5 ]
        ] )( 'ENVM-040 for resources as %s', ( _label, resources ) => {
            const { error } = initError( { config: createConfig( { resources } ) } )

            expectSingle( { error, code: 'ENVM-040' } )
            expect( error.message )
                .toBe( 'ENVM-040: resources must be a plain object (name -> file inside the resources folder)' )
        } )


        test.each( [
            [ 'null', null ],
            [ 'array', [] ],
            [ 'string', 'x' ],
            [ 'number', 5 ]
        ] )( 'ENVM-045 for settings as %s', ( _label, settings ) => {
            const { error } = initError( { config: createConfig( { settings } ) } )

            expectSingle( { error, code: 'ENVM-045' } )
            expect( error.message ).toBe( 'ENVM-045: settings must be a plain object' )
        } )
    } )


    describe( 'createManagers() — error codes', () => {
        test.each( [
            [ 'empty object', {} ],
            [ 'null', null ],
            [ 'array', [] ],
            [ 'string', 'GEO-001' ],
            [ 'number', 3 ]
        ] )( 'ENVM-010 for errorCodes as %s', ( _label, errorCodes ) => {
            const { error } = initError( { config: createConfig( { errorCodes } ) } )

            expectSingle( { error, code: 'ENVM-010' } )
            expect( error.message ).toBe( 'ENVM-010: errorCodes must be a non-empty plain object' )
        } )


        test.each( [ 'GEO-001', 'GEO-NEARBY-001', 'GEO-OSM-HEALTH-005', 'GEO-999' ] )( 'accepts code %s for namespace geo', ( code ) => {
            const config = createConfig( { errorCodes: { [ code ]: { severity: 'ERROR', message: 'ok' } } } )

            expect( () => initWith( { config } ) ).not.toThrow()
        } )


        test.each( [ 'GEO-1', 'GEO-0001', 'geo-001', 'Geo-001', 'OTHER-001', 'GEO-001-A', 'GEO-nearby-001', 'XGEO-001', 'GEO001', 'GEO--001', 'GEO-' ] )(
            'ENVM-011 for code %s',
            ( code ) => {
                const config = createConfig( { errorCodes: { [ code ]: { severity: 'ERROR', message: 'ok' } } } )
                const { error } = initError( { config } )

                expectSingle( { error, code: 'ENVM-011', values: { code, prefix: 'GEO' } } )
                expect( error.message )
                    .toBe( `ENVM-011: error code has an invalid format '${ code }' (expected GEO-NNN or GEO-GROUP-NNN)` )
            }
        )


        test( 'ENVM-011 uses the upper-cased namespace as prefix', () => {
            const schema = createMain( { namespace: 'osmTools' } )
            const config = createConfig( { errorCodes: { 'GEO-001': { severity: 'ERROR', message: 'x' } } } )
            const { error } = initError( { config, schema } )

            expectSingle( { error, code: 'ENVM-011', values: { code: 'GEO-001', prefix: 'OSMTOOLS' } } )
        } )


        test( 'ENVM-011 hides further entry problems of the same code', () => {
            const config = createConfig( { errorCodes: { bad: { severity: 'FATAL' } } } )
            const { error } = initError( { config } )

            expect( error.findings ).toEqual( [ { code: 'ENVM-011', values: { code: 'bad', prefix: 'GEO' } } ] )
        } )


        test.each( [
            [ 'null', null ],
            [ 'string', 'ERROR' ],
            [ 'array', [] ],
            [ 'number', 1 ]
        ] )( 'ENVM-012 for an entry that is %s', ( _label, entry ) => {
            const config = createConfig( { errorCodes: { 'GEO-001': entry } } )
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-012', values: { code: 'GEO-001' } } )
            expect( error.message ).toBe( "ENVM-012: error code entry must be a plain object 'GEO-001'" )
        } )


        test.each( [
            [ 'unknown string', 'FATAL', 'FATAL' ],
            [ 'lower case', 'error', 'error' ],
            [ 'missing', undefined, 'undefined' ],
            [ 'number', 5, '5' ],
            [ 'null', null, 'null' ]
        ] )( 'ENVM-013 for severity %s', ( _label, severity, shown ) => {
            const entry = severity === undefined ? { message: 'm' } : { severity, message: 'm' }
            const { error } = initError( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } )

            expectSingle( { error, code: 'ENVM-013', values: { code: 'GEO-001', severity: shown } } )
            expect( error.message ).toBe( `ENVM-013: severity must be ERROR, WARNING or INFO 'GEO-001' (got ${ shown })` )
        } )


        test.each( [ 'ERROR', 'WARNING', 'INFO' ] )( 'accepts severity %s', ( severity ) => {
            const config = createConfig( { errorCodes: { 'GEO-001': { severity, message: 'm' } } } )

            expect( () => initWith( { config } ) ).not.toThrow()
        } )


        test.each( [
            [ 'empty string', '' ],
            [ 'whitespace', '   ' ],
            [ 'number', 5 ],
            [ 'null', null ],
            [ 'missing', undefined ]
        ] )( 'ENVM-014 for message %s', ( _label, message ) => {
            const entry = message === undefined ? { severity: 'ERROR' } : { severity: 'ERROR', message }
            const { error } = initError( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } )

            expectSingle( { error, code: 'ENVM-014', values: { code: 'GEO-001' } } )
            expect( error.message ).toBe( "ENVM-014: message must be a non-empty string 'GEO-001'" )
        } )


        test.each( [
            [ 'detail empty', 'detail', '' ],
            [ 'detail whitespace', 'detail', '  ' ],
            [ 'detail number', 'detail', 5 ],
            [ 'detail null', 'detail', null ],
            [ 'action empty', 'action', '' ],
            [ 'action array', 'action', [ 'x' ] ],
            [ 'action object', 'action', {} ]
        ] )( 'ENVM-015 for %s', ( _label, field, value ) => {
            const entry = { severity: 'ERROR', message: 'm', [ field ]: value }
            const { error } = initError( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } )

            expectSingle( { error, code: 'ENVM-015', values: { code: 'GEO-001', field } } )
            expect( error.message ).toBe( `ENVM-015: field must be a non-empty string 'GEO-001.${ field }'` )
        } )


        test( 'ENVM-016 for an unknown field, listing the allowed fields', () => {
            const entry = { severity: 'ERROR', message: 'm', hint: 'x' }
            const { error } = initError( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } )

            expectSingle( {
                error,
                code: 'ENVM-016',
                values: { code: 'GEO-001', field: 'hint', allowed: 'severity, message, detail, action' }
            } )
            expect( error.message )
                .toBe( "ENVM-016: field not allowed in an error code entry 'GEO-001.hint' (allowed: severity, message, detail, action)" )
        } )


        test.each( [
            [ 'placeholder', 'Failed {name}' ],
            [ 'open brace', 'Failed {' ],
            [ 'close brace', 'Failed }' ]
        ] )( 'ENVM-017 for %s in message', ( _label, message ) => {
            const entry = { severity: 'ERROR', message }
            const { error } = initError( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } )

            expectSingle( { error, code: 'ENVM-017', values: { code: 'GEO-001' } } )
            expect( error.message )
                .toBe( "ENVM-017: message must not contain placeholders, use detail or action 'GEO-001'" )
        } )


        test.each( [
            [ 'unclosed', 'detail', ' at {path' ],
            [ 'unopened', 'detail', ' at path}' ],
            [ 'digits', 'detail', ' at {1}' ],
            [ 'hyphen', 'action', ' use {a-b}' ],
            [ 'empty braces', 'action', ' use {}' ],
            [ 'nested', 'detail', ' {{name}}' ]
        ] )( 'ENVM-018 for %s placeholder in %s', ( _label, field, value ) => {
            const entry = { severity: 'ERROR', message: 'm', [ field ]: value }
            const { error } = initError( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } )

            expectSingle( { error, code: 'ENVM-018', values: { code: 'GEO-001', field } } )
            expect( error.message ).toBe( `ENVM-018: malformed placeholder, expected {name} 'GEO-001.${ field }'` )
        } )


        test( 'accepts well-formed placeholders in detail and action', () => {
            const entry = { severity: 'ERROR', message: 'm', detail: ' {a} and {bC}', action: ' try {x}' }

            expect( () => initWith( { config: createConfig( { errorCodes: { 'GEO-001': entry } } ) } ) ).not.toThrow()
        } )


        test( 'several problems in several entries are all thrown in one Error', () => {
            const errorCodes = {
                'GEO-001': { severity: 'FATAL', message: '' },
                'GEO-002': { severity: 'ERROR', message: 'a {b}', other: 1, detail: '' },
                'bad': {}
            }
            const { error } = initError( { config: createConfig( { errorCodes } ) } )

            expect( error.findings.map( ( { code } ) => code ) )
                .toEqual( [ 'ENVM-013', 'ENVM-014', 'ENVM-017', 'ENVM-015', 'ENVM-016', 'ENVM-011' ] )
            expect( error.message.split( '; ' ) ).toHaveLength( 6 )
            expect( error.code ).toBe( 'ENVM-013' )
        } )
    } )


    describe( 'createManagers() — resources', () => {
        test( 'resourcesManager.import() returns joined absolute paths', () => {
            const resources = { poi: 'osm/osm-poi.duckdb', map: 'map.duckdb' }
            const { resourcesManager } = initWith( { config: createConfig( { resources } ) } )
            const paths = resourcesManager.import()

            expect( paths['poi'] ).toBe( join( resourcesFolder, 'osm', 'osm-poi.duckdb' ) )
            expect( paths['map'] ).toBe( join( resourcesFolder, 'map.duckdb' ) )
            expect( nodePath.isAbsolute( paths['poi'] ) ).toBe( true )
        } )


        test.each( [ 'poi', '_x', '$y', 'poiDb2' ] )( 'accepts resource name %s', ( name ) => {
            const config = createConfig( { resources: { [ name ]: 'a.db' } } )

            expect( () => initWith( { config } ) ).not.toThrow()
        } )


        test.each( [ '1abc', 'a-b', 'a b', 'a.b', '' ] )( 'ENVM-041 for resource name "%s"', ( name ) => {
            const config = createConfig( { resources: { [ name ]: 'a.db' } } )
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-041', values: { name } } )
            expect( error.message ).toBe( `ENVM-041: resource name must be a valid identifier '${ name }'` )
        } )


        test.each( [
            [ 'parent traversal', '../x' ],
            [ 'nested traversal', 'a/../x' ],
            [ 'absolute', '/abs' ],
            [ 'double slash', 'a//b' ],
            [ 'hidden file', '.hidden' ],
            [ 'hidden segment', 'a/.hidden/b' ],
            [ 'dot segment', 'a/./b' ],
            [ 'trailing slash', 'a/' ],
            [ 'backslash', 'a\\b' ],
            [ 'empty', '' ],
            [ 'number', 5 ],
            [ 'null', null ],
            [ 'array', [ 'a' ] ]
        ] )( 'ENVM-042 for file: %s', ( _label, file ) => {
            const config = createConfig( { resources: { poi: file } } )
            const { error } = initError( { config } )

            expectSingle( { error, code: 'ENVM-042', values: { name: 'poi', file: String( file ) } } )
            expect( error.message )
                .toBe( `ENVM-042: resource file must be a relative path inside the resources folder 'poi' -> '${ String( file ) }'` )
        } )


        test.each( [ 'osm/osm-poi.duckdb', 'a.db', 'a/b/c-d_e.f.db', '1/2' ] )( 'accepts file %s', ( file ) => {
            const config = createConfig( { resources: { poi: file } } )

            expect( () => initWith( { config } ) ).not.toThrow()
        } )


        test.each( [
            [ 'undefined', undefined ],
            [ 'null', null ],
            [ 'relative path', 'relative/dir' ],
            [ 'number', 5 ]
        ] )( 'ENVM-043 for entries and resourcesFolder %s', ( _label, folder ) => {
            const config = createConfig( { resources: { poi: 'a.db' } } )
            const { error } = initError( { config, folder } )

            expectSingle( { error, code: 'ENVM-043' } )
            expect( error.message )
                .toBe( 'ENVM-043: resources folder not provided by the loader (absolute path expected)' )
        } )


        test( 'no ENVM-043 without resource entries, even when the folder is missing', () => {
            expect( () => initWith( { config: createConfig(), folder: undefined } ) ).not.toThrow()
            expect( () => initWith( { config: createConfig(), folder: 'relative' } ) ).not.toThrow()
        } )


        test( 'ENVM-041, ENVM-042 and ENVM-043 are thrown together', () => {
            const config = createConfig( { resources: { '1x': 'a.db', ok: '../up' } } )
            const { error } = initError( { config, folder: undefined } )

            expect( error.findings ).toEqual( [
                { code: 'ENVM-041', values: { name: '1x' } },
                { code: 'ENVM-042', values: { name: 'ok', file: '../up' } },
                { code: 'ENVM-043' }
            ] )
        } )


        test( 'resources view throws ENVM-060 with available names for an unknown resource', () => {
            const { resourcesManager } = initWith( { config: createConfig( { resources: { poi: 'a.db', map: 'b.db' } } ) } )
            const { error } = catchError( { fn: () => resourcesManager.import()['nope'] } )

            expectSingle( { error, code: 'ENVM-060', values: { name: 'nope', path: 'resources', available: 'poi, map' } } )
            expect( error.message ).toBe( "ENVM-060: unknown name 'nope' in resources (available: poi, map)" )
        } )


        test( 'resources view of an empty resources object lists "none"', () => {
            const { resourcesManager } = initWith( { config: createConfig() } )
            const { error } = catchError( { fn: () => resourcesManager.import()['poi'] } )

            expectSingle( { error, code: 'ENVM-060', values: { name: 'poi', path: 'resources', available: 'none' } } )
        } )
    } )


    describe( 'ErrorManager — text()', () => {
        const createErrorManager = ( options = {} ) => {
            const { errorManager } = initWith( { config: createConfig(), ...options } )

            return { errorManager }
        }


        test( 'fills only the detail, the message is never filled and the action is not part of the text', () => {
            const { errorManager } = createErrorManager()
            const { text } = errorManager.text( { code: 'GEO-001', values: { name: 'a', where: 'b' } } )

            expect( text ).toBe( 'GEO-001: Failed for a in b' )
        } )


        test( 'works for a code without detail and without values', () => {
            const { errorManager } = createErrorManager()

            expect( errorManager.text( { code: 'GEO-002' } ) ).toEqual( { text: 'GEO-002: Slow' } )
            expect( errorManager.text( { code: 'GEO-002', values: {} } ) ).toEqual( { text: 'GEO-002: Slow' } )
        } )


        test( 'converts non-string values to strings', () => {
            const { errorManager } = createErrorManager()
            const { text } = errorManager.text( { code: 'GEO-001', values: { name: 5, where: false } } )

            expect( text ).toBe( 'GEO-001: Failed for 5 in false' )
        } )


        test( 'replaces every occurrence of a placeholder', () => {
            const errorCodes = { 'GEO-001': { severity: 'ERROR', message: 'M', detail: ' {x} and {x}' } }
            const { errorManager } = initWith( { config: createConfig( { errorCodes } ) } )

            expect( errorManager.text( { code: 'GEO-001', values: { x: 'v' } } ).text ).toBe( 'GEO-001: M v and v' )
        } )


        test.each( [
            [ 'unknown code', 'GEO-999' ],
            [ 'undefined', undefined ],
            [ 'number', 1 ],
            [ 'inherited name', 'toString' ],
            [ 'proto name', '__proto__' ]
        ] )( 'ENVM-050 for %s', ( _label, code ) => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code, values: {} } ) } )

            expectSingle( { error, code: 'ENVM-050', values: { code: String( code ) } } )
            expect( error.message ).toBe( `ENVM-050: unknown error code '${ String( code ) }'` )
        } )


        test( 'ENVM-051 for a placeholder without a value, one finding each', () => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code: 'GEO-001', values: { name: 'a' } } ) } )

            expectSingle( { error, code: 'ENVM-051', values: { placeholder: 'where', code: 'GEO-001' } } )
            expect( error.message ).toBe( "ENVM-051: placeholder without a value 'where' in GEO-001" )
        } )


        test( 'ENVM-051 for all placeholders when values are omitted', () => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code: 'GEO-001' } ) } )

            expect( error.findings ).toEqual( [
                { code: 'ENVM-051', values: { placeholder: 'name', code: 'GEO-001' } },
                { code: 'ENVM-051', values: { placeholder: 'where', code: 'GEO-001' } }
            ] )
        } )


        test.each( [
            [ 'null', null ],
            [ 'undefined', undefined ]
        ] )( 'ENVM-051 when a value is %s', ( _label, empty ) => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code: 'GEO-003', values: { file: empty } } ) } )

            expectSingle( { error, code: 'ENVM-051', values: { placeholder: 'file', code: 'GEO-003' } } )
        } )


        test( 'values that are falsy but present (0, empty string, false) are accepted', () => {
            const { errorManager } = createErrorManager()

            expect( errorManager.text( { code: 'GEO-003', values: { file: 0 } } ).text ).toBe( 'GEO-003: Note 0' )
            expect( errorManager.text( { code: 'GEO-003', values: { file: '' } } ).text ).toBe( 'GEO-003: Note ' )
            expect( errorManager.text( { code: 'GEO-003', values: { file: false } } ).text ).toBe( 'GEO-003: Note false' )
        } )


        test( 'ENVM-052 for a value without a placeholder', () => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code: 'GEO-002', values: { extra: 1 } } ) } )

            expectSingle( { error, code: 'ENVM-052', values: { key: 'extra', code: 'GEO-002' } } )
            expect( error.message ).toBe( "ENVM-052: value without a placeholder 'extra' in GEO-002" )
        } )


        test( 'ENVM-051 and ENVM-052 are thrown together, missing first', () => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code: 'GEO-003', values: { other: 1 } } ) } )

            expect( error.code ).toBe( 'ENVM-051' )
            expect( error.findings ).toEqual( [
                { code: 'ENVM-051', values: { placeholder: 'file', code: 'GEO-003' } },
                { code: 'ENVM-052', values: { key: 'other', code: 'GEO-003' } }
            ] )
            expect( error.message )
                .toBe( "ENVM-051: placeholder without a value 'file' in GEO-003; ENVM-052: value without a placeholder 'other' in GEO-003" )
        } )


        test( 'non-plain values (string, array) are treated as having no keys', () => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.text( { code: 'GEO-003', values: 'file' } ) } )

            expectSingle( { error, code: 'ENVM-051', values: { placeholder: 'file', code: 'GEO-003' } } )
        } )


        test( 'replaces the resources folder in a filled value by <resources>', () => {
            const { errorManager } = createErrorManager( { folder: '/tmp/res' } )
            const { text } = errorManager.text( { code: 'GEO-003', values: { file: 'cannot open /tmp/res/osm/x.duckdb' } } )

            expect( text ).toBe( 'GEO-003: Note cannot open <resources>/osm/x.duckdb' )
            expect( text.includes( '/tmp/res' ) ).toBe( false )
        } )


        test( 'replaces every occurrence of the folder and works with non-string values', () => {
            const { errorManager } = createErrorManager( { folder: '/tmp/res' } )
            const { text } = errorManager.text( { code: 'GEO-001', values: {
                name: '/tmp/res/a and /tmp/res/b',
                where: new Error( 'failed at /tmp/res/c' )
            } } )

            expect( text ).toBe( 'GEO-001: Failed for <resources>/a and <resources>/b in Error: failed at <resources>/c' )
        } )


        test( 'leaves values without the folder untouched', () => {
            const { errorManager } = createErrorManager( { folder: '/tmp/res' } )

            expect( errorManager.text( { code: 'GEO-003', values: { file: '/other/x.db' } } ).text )
                .toBe( 'GEO-003: Note /other/x.db' )
        } )


        test.each( [
            [ 'undefined', undefined ],
            [ 'root only', '/' ]
        ] )( 'does not redact anything when the resourcesFolder is %s', ( _label, folder ) => {
            const { errorManager } = createErrorManager( { folder } )

            expect( errorManager.text( { code: 'GEO-003', values: { file: '/tmp/res/x' } } ).text )
                .toBe( 'GEO-003: Note /tmp/res/x' )
        } )


        test( 'redacts the folder that was given at create, for a real os.tmpdir() based path', () => {
            const { errorManager } = createErrorManager()
            const { text } = errorManager.text( { code: 'GEO-003', values: { file: `${ resourcesFolder }/a.db` } } )

            expect( text ).toBe( 'GEO-003: Note <resources>/a.db' )
        } )


        test( 'replaces the home directory by ~ (paths reported after a symbolic link was resolved)', () => {
            const { errorManager } = createErrorManager( { folder: '/tmp/res' } )
            const { text } = errorManager.text( { code: 'GEO-003', values: { file: `cannot open ${ homedir() }/data/osm/x.duckdb` } } )

            expect( text ).toBe( 'GEO-003: Note cannot open ~/data/osm/x.duckdb' )
            expect( text.includes( homedir() ) ).toBe( false )
        } )


        test( 'redacts the resources folder before the home directory', () => {
            const folder = `${ homedir() }/app/resources`
            const { errorManager } = createErrorManager( { folder } )
            const { text } = errorManager.text( { code: 'GEO-003', values: { file: `${ folder }/zhv.db and ${ homedir() }/x` } } )

            expect( text ).toBe( 'GEO-003: Note <resources>/zhv.db and ~/x' )
        } )
    } )


    describe( 'ErrorManager — raise()', () => {
        const createErrorManager = () => {
            const { errorManager } = initWith( { config: createConfig() } )

            return { errorManager }
        }


        test( 'sets status to false for ERROR, pushes the text and returns { struct }', () => {
            const { errorManager } = createErrorManager()
            const struct = { status: true, messages: [] }
            const result = errorManager.raise( { struct, code: 'GEO-001', values: { name: 'a', where: 'b' } } )

            expect( Object.keys( result ) ).toEqual( [ 'struct' ] )
            expect( result['struct'] ).toBe( struct )
            expect( struct['status'] ).toBe( false )
            expect( struct['messages'] ).toEqual( [ 'GEO-001: Failed for a in b' ] )
        } )


        test( 'WARNING keeps the status and pushes the text', () => {
            const { errorManager } = createErrorManager()
            const struct = { status: true, messages: [ 'before' ] }
            errorManager.raise( { struct, code: 'GEO-002' } )

            expect( struct['status'] ).toBe( true )
            expect( struct['messages'] ).toEqual( [ 'before', 'GEO-002: Slow' ] )
        } )


        test( 'INFO keeps the status and pushes the text', () => {
            const { errorManager } = createErrorManager()
            const struct = { status: true, messages: [] }
            errorManager.raise( { struct, code: 'GEO-003', values: { file: 'f' } } )

            expect( struct['status'] ).toBe( true )
            expect( struct['messages'] ).toEqual( [ 'GEO-003: Note f' ] )
        } )


        test( 'WARNING does not add a status to a struct that has none', () => {
            const { errorManager } = createErrorManager()
            const struct = { messages: [] }
            errorManager.raise( { struct, code: 'GEO-002' } )

            expect( 'status' in struct ).toBe( false )
        } )


        test( 'a later WARNING does not undo an earlier ERROR', () => {
            const { errorManager } = createErrorManager()
            const struct = { status: true, messages: [] }
            errorManager.raise( { struct, code: 'GEO-001', values: { name: 'a', where: 'b' } } )
            errorManager.raise( { struct, code: 'GEO-002' } )

            expect( struct['status'] ).toBe( false )
            expect( struct['messages'] ).toHaveLength( 2 )
        } )


        test.each( [
            [ 'null', null ],
            [ 'undefined', undefined ],
            [ 'string', 'struct' ],
            [ 'object without messages', { status: true } ],
            [ 'messages not an array', { messages: 'x' } ]
        ] )( 'ENVM-053 for struct as %s', ( _label, struct ) => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.raise( { struct, code: 'GEO-002' } ) } )

            expectSingle( { error, code: 'ENVM-053' } )
            expect( error.message ).toBe( 'ENVM-053: struct must be an object with a messages array' )
        } )


        test( 'ENVM-050 for an unknown code leaves the struct unchanged', () => {
            const { errorManager } = createErrorManager()
            const struct = { status: true, messages: [] }
            const { error } = catchError( { fn: () => errorManager.raise( { struct, code: 'GEO-999' } ) } )

            expectSingle( { error, code: 'ENVM-050', values: { code: 'GEO-999' } } )
            expect( struct ).toEqual( { status: true, messages: [] } )
        } )


        test( 'ENVM-051 for missing values leaves the struct unchanged, even for an ERROR code', () => {
            const { errorManager } = createErrorManager()
            const struct = { status: true, messages: [] }
            const { error } = catchError( { fn: () => errorManager.raise( { struct, code: 'GEO-001', values: { name: 'a' } } ) } )

            expect( error.code ).toBe( 'ENVM-051' )
            expect( struct ).toEqual( { status: true, messages: [] } )
        } )
    } )


    describe( 'ErrorManager — assign()', () => {
        const createErrorManager = () => {
            const { errorManager } = initWith( { config: createConfig() } )

            return { errorManager }
        }


        test( 'maps situations to { code, severity, message, detail, action }', () => {
            const { errorManager } = createErrorManager()
            const { errors } = errorManager.assign( { situations: { notFound: 'GEO-001', slow: 'GEO-002', note: 'GEO-003' } } )

            expect( errors['notFound'] ).toEqual( {
                code: 'GEO-001',
                severity: 'ERROR',
                message: 'Failed',
                detail: ' for {name} in {where}',
                action: ' Retry.'
            } )
            expect( Object.keys( errors ) ).toEqual( [ 'notFound', 'slow', 'note' ] )
        } )


        test( 'omits absent detail and action as keys', () => {
            const { errorManager } = createErrorManager()
            const { errors } = errorManager.assign( { situations: { slow: 'GEO-002', note: 'GEO-003' } } )

            expect( Object.keys( errors['slow'] ) ).toEqual( [ 'code', 'severity', 'message' ] )
            expect( 'detail' in errors['slow'] ).toBe( false )
            expect( 'action' in errors['slow'] ).toBe( false )
            expect( Object.keys( errors['note'] ) ).toEqual( [ 'code', 'severity', 'message', 'detail' ] )
            expect( 'action' in errors['note'] ).toBe( false )
        } )


        test.each( [
            [ 'empty object', {} ],
            [ 'null', null ],
            [ 'undefined', undefined ],
            [ 'array', [ 'GEO-001' ] ],
            [ 'string', 'GEO-001' ]
        ] )( 'ENVM-054 for situations as %s', ( _label, situations ) => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.assign( { situations } ) } )

            expectSingle( { error, code: 'ENVM-054' } )
            expect( error.message ).toBe( 'ENVM-054: situations must be a non-empty plain object (situation -> error code)' )
        } )


        test( 'ENVM-050 for an unknown code inside the situations', () => {
            const { errorManager } = createErrorManager()
            const { error } = catchError( { fn: () => errorManager.assign( { situations: { a: 'GEO-001', b: 'GEO-404' } } ) } )

            expectSingle( { error, code: 'ENVM-050', values: { code: 'GEO-404' } } )
        } )
    } )


    describe( 'strict views', () => {
        const createViews = () => {
            const schema = createMain( {
                requiredLibraries: [ 'lodash', 'fnLib', 'classLib', 'instLib', 'pathLib' ],
                sharedLists: [ { ref: 'evmChains', version: '1.0.0' } ]
            } )

            class Greeter { hello() { return 'hi' } }
            const lodash = { chunk: () => 'chunked', VERSION: '1' }
            const fnLib = () => 'called'
            const instLib = new Greeter()
            const libraries = { lodash, fnLib, classLib: Greeter, instLib, pathLib: nodePath, undeclared: { x: 1 } }
            const sharedLists = { evmChains: [ 'eth', 'bsc' ], undeclared: [ 'x' ] }
            const config = createConfig( {
                resources: { poi: 'a.db' },
                settings: { level: 3, nested: { deep: { value: 1 } }, list: [ { x: 1 } ] }
            } )
            const managers = initWith( { config, schema, sharedLists, libraries } )

            return { managers, fixtures: { lodash, fnLib, instLib, Greeter, sharedLists } }
        }


        test( 'libraries top level: unknown name throws ENVM-060 with path and declared names only', () => {
            const { managers } = createViews()
            const view = managers['librariesManager'].import()
            const { error } = catchError( { fn: () => view['nope'] } )

            expectSingle( {
                error,
                code: 'ENVM-060',
                values: { name: 'nope', path: 'requiredLibraries', available: 'lodash, fnLib, classLib, instLib, pathLib' }
            } )
            expect( error.message )
                .toBe( "ENVM-060: unknown name 'nope' in requiredLibraries (available: lodash, fnLib, classLib, instLib, pathLib)" )
        } )


        test( 'only declared libraries are visible even if more are injected', () => {
            const { managers } = createViews()
            const view = managers['librariesManager'].import()
            const { error } = catchError( { fn: () => view['undeclared'] } )

            expect( error.code ).toBe( 'ENVM-060' )
            expect( error.findings[ 0 ]['values']['name'] ).toBe( 'undeclared' )
            expect( 'undeclared' in view ).toBe( false )
            expect( Object.keys( view ) ).toEqual( [ 'lodash', 'fnLib', 'classLib', 'instLib', 'pathLib' ] )
        } )


        test( 'a single library export: unknown export throws ENVM-060 with the library path', () => {
            const { managers } = createViews()
            const lodash = managers['librariesManager'].import()['lodash']

            expect( lodash['chunk']() ).toBe( 'chunked' )
            const { error } = catchError( { fn: () => lodash['chunck'] } )

            expectSingle( {
                error,
                code: 'ENVM-060',
                values: { name: 'chunck', path: 'requiredLibraries.lodash', available: 'chunk, VERSION' }
            } )
        } )


        test( 'a module namespace library is wrapped and checks export names', () => {
            const { managers } = createViews()
            const pathLib = managers['librariesManager'].import()['pathLib']

            expect( pathLib['join']( 'a', 'b' ) ).toBe( join( 'a', 'b' ) )
            const { error } = catchError( { fn: () => pathLib['joinn'] } )

            expect( error.code ).toBe( 'ENVM-060' )
            expect( error.findings[ 0 ]['values']['path'] ).toBe( 'requiredLibraries.pathLib' )
        } )


        test( 'a library that is a function or a class is passed through unchanged', () => {
            const { managers, fixtures } = createViews()
            const view = managers['librariesManager'].import()

            expect( view['fnLib'] ).toBe( fixtures.fnLib )
            expect( view['fnLib']() ).toBe( 'called' )
            expect( view['classLib'] ).toBe( fixtures.Greeter )
            expect( () => view['classLib']['unknownStatic'] ).not.toThrow()
        } )


        test( 'a library that is a class instance (not plain) is passed through unchanged', () => {
            const { managers, fixtures } = createViews()
            const view = managers['librariesManager'].import()

            expect( view['instLib'] ).toBe( fixtures.instLib )
            expect( view['instLib']['hello']() ).toBe( 'hi' )
            expect( view['instLib']['whatever'] ).toBeUndefined()
        } )


        test( 'shared lists: unknown ref throws ENVM-060, only declared refs are visible', () => {
            const { managers, fixtures } = createViews()
            const view = managers['sharedListsManager'].import()

            expect( view['evmChains'] ).toBe( fixtures.sharedLists['evmChains'] )
            const { error } = catchError( { fn: () => view['undeclared'] } )

            expectSingle( { error, code: 'ENVM-060', values: { name: 'undeclared', path: 'sharedLists', available: 'evmChains' } } )
            expect( error.message ).toBe( "ENVM-060: unknown name 'undeclared' in sharedLists (available: evmChains)" )
        } )


        test( 'resources: unknown name throws ENVM-060 with path resources', () => {
            const { managers } = createViews()
            const view = managers['resourcesManager'].import()
            const { error } = catchError( { fn: () => view['other'] } )

            expectSingle( { error, code: 'ENVM-060', values: { name: 'other', path: 'resources', available: 'poi' } } )
        } )


        test( 'settings: unknown name throws ENVM-060 on every nesting level with the full path', () => {
            const { managers } = createViews()
            const settings = managers['settingsManager'].import()

            expect( settings['level'] ).toBe( 3 )
            expect( settings['nested']['deep']['value'] ).toBe( 1 )

            const top = catchError( { fn: () => settings['nope'] } ).error
            expectSingle( { error: top, code: 'ENVM-060', values: { name: 'nope', path: 'settings', available: 'level, nested, list' } } )

            const deep = catchError( { fn: () => settings['nested']['deep']['nope'] } ).error
            expectSingle( { error: deep, code: 'ENVM-060', values: { name: 'nope', path: 'settings.nested.deep', available: 'value' } } )

            const inList = catchError( { fn: () => settings['list'][ 0 ]['nope'] } ).error
            expectSingle( { error: inList, code: 'ENVM-060', values: { name: 'nope', path: 'settings.list.0', available: 'x' } } )
            expect( deep.message ).toBe( "ENVM-060: unknown name 'nope' in settings.nested.deep (available: value)" )
        } )


        test( 'settings: an empty settings object lists "none"', () => {
            const { settingsManager } = initWith( { config: createConfig() } )
            const { error } = catchError( { fn: () => settingsManager.import()['x'] } )

            expectSingle( { error, code: 'ENVM-060', values: { name: 'x', path: 'settings', available: 'none' } } )
        } )


        test( 'no declared libraries or lists: every name throws with "none"', () => {
            const { librariesManager, sharedListsManager } = initWith( { config: createConfig(), libraries: { a: {} }, sharedLists: { b: [] } } )

            expect( catchError( { fn: () => librariesManager.import()['a'] } ).error.findings[ 0 ]['values']['available'] ).toBe( 'none' )
            expect( catchError( { fn: () => sharedListsManager.import()['b'] } ).error.findings[ 0 ]['values']['available'] ).toBe( 'none' )
        } )


        test( 'symbols, "then" and "toJSON" are allowed through without throwing', () => {
            const { managers } = createViews()
            const view = managers['settingsManager'].import()

            expect( view[ Symbol.iterator ] ).toBeUndefined()
            expect( view[ Symbol.toPrimitive ] ).toBeUndefined()
            expect( view['then'] ).toBeUndefined()
            expect( view['toJSON'] ).toBeUndefined()
        } )


        test( 'names found with `in` on the object, including the prototype chain, are allowed', () => {
            const { managers } = createViews()
            const view = managers['settingsManager'].import()

            expect( typeof view['hasOwnProperty'] ).toBe( 'function' )
            expect( typeof view['toString'] ).toBe( 'function' )
            expect( view['constructor'] ).toBe( Object )
            expect( () => view['__proto__'] ).not.toThrow()
        } )


        test( 'array views allow array members (length, map) and indexes', () => {
            const { managers } = createViews()
            const list = managers['settingsManager'].import()['list']

            expect( list['length'] ).toBe( 1 )
            expect( list['map']( ( item ) => item['x'] ) ).toEqual( [ 1 ] )
        } )


        test( 'an await on a view does not hang or throw because of "then"', async () => {
            const { managers } = createViews()
            const view = managers['settingsManager'].import()
            const resolved = await view

            expect( resolved['level'] ).toBe( 3 )
        } )


        test( '`in`, Object.keys, Object.entries and JSON.stringify work on views', () => {
            const { managers } = createViews()
            const settings = managers['settingsManager'].import()
            const libraries = managers['librariesManager'].import()

            expect( 'level' in settings ).toBe( true )
            expect( 'nope' in settings ).toBe( false )
            expect( Object.keys( settings ) ).toEqual( [ 'level', 'nested', 'list' ] )
            expect( Object.entries( settings )[ 0 ] ).toEqual( [ 'level', 3 ] )
            expect( JSON.parse( JSON.stringify( settings ) ) ).toEqual( { level: 3, nested: { deep: { value: 1 } }, list: [ { x: 1 } ] } )
            expect( Object.keys( libraries ) ).toContain( 'lodash' )
        } )


        test( 'destructuring a known name works, destructuring an unknown name throws ENVM-060', () => {
            const { managers } = createViews()
            const settings = managers['settingsManager'].import()
            const { level } = settings

            expect( level ).toBe( 3 )
            expect( () => { const { missing } = settings } ).toThrow( 'ENVM-060' )
        } )


        test( 'views are frozen: assignment, new keys and delete throw in strict mode', () => {
            const { managers } = createViews()
            const settings = managers['settingsManager'].import()
            const resources = managers['resourcesManager'].import()
            const lists = managers['sharedListsManager'].import()
            const libraries = managers['librariesManager'].import()

            expect( () => { settings['level'] = 4 } ).toThrow( TypeError )
            expect( () => { settings['nested']['deep'] = {} } ).toThrow( TypeError )
            expect( () => { settings['list'].push( 1 ) } ).toThrow( TypeError )
            expect( () => { resources['poi'] = 'x' } ).toThrow( TypeError )
            expect( () => { lists['evmChains'] = [] } ).toThrow( TypeError )
            expect( () => { libraries['lodash'] = {} } ).toThrow( TypeError )
            expect( () => { delete settings['level'] } ).toThrow( TypeError )
            expect( settings['level'] ).toBe( 3 )
        } )


        test( 'import() returns the same view on every call', () => {
            const { managers } = createViews()

            expect( managers['settingsManager'].import() ).toBe( managers['settingsManager'].import() )
            expect( managers['librariesManager'].import() ).toBe( managers['librariesManager'].import() )
        } )


        test( 'the config object given to createManagers is not frozen or changed by the views', () => {
            const config = createConfig( { settings: { a: { b: 1 } } } )
            const { settingsManager } = initWith( { config } )
            settingsManager.import()

            expect( Object.isFrozen( config['settings'] ) ).toBe( false )
            expect( () => { config['settings']['a']['b'] = 2 } ).not.toThrow()
        } )
    } )
} )
