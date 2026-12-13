import { describe, test, expect } from '@jest/globals'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { HandlerFactory } from '../../../src/v4/task/HandlerFactory.mjs'


describe( 'HandlerFactory', () => {
    describe( 'create()', () => {
        test( 'creates null handlers when no handlersFn provided', () => {
            const { handlerMap } = HandlerFactory
                .create( {
                    handlersFn: null,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getStatus' ]
                } )

            expect( handlerMap['getStatus'] ).toBeDefined()
            expect( handlerMap['getStatus']['preRequest'] ).toBeNull()
            expect( handlerMap['getStatus']['postRequest'] ).toBeNull()
        } )


        test( 'creates handler map from factory function', () => {
            const factory = ( { sharedLists, libraries } ) => ( {
                getUser: {
                    postRequest: async ( { response } ) => {
                        return { response }
                    }
                }
            } )

            const { handlerMap } = HandlerFactory
                .create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getUser' ]
                } )

            expect( handlerMap['getUser'] ).toBeDefined()
            expect( typeof handlerMap['getUser']['postRequest'] ).toBe( 'function' )
            expect( handlerMap['getUser']['preRequest'] ).toBeNull()
        } )


        test( 'creates handler map with both pre and post handlers', () => {
            const factory = ( { sharedLists, libraries } ) => ( {
                getUser: {
                    preRequest: async ( { struct, payload } ) => ( { struct, payload } ),
                    postRequest: async ( { response } ) => ( { response } )
                }
            } )

            const { handlerMap } = HandlerFactory
                .create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getUser' ]
                } )

            expect( typeof handlerMap['getUser']['preRequest'] ).toBe( 'function' )
            expect( typeof handlerMap['getUser']['postRequest'] ).toBe( 'function' )
        } )


        test( 'sets null for routes without handlers', () => {
            const factory = ( { sharedLists, libraries } ) => ( {} )

            const { handlerMap } = HandlerFactory
                .create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getStatus' ]
                } )

            expect( handlerMap['getStatus']['preRequest'] ).toBeNull()
            expect( handlerMap['getStatus']['postRequest'] ).toBeNull()
        } )


        test( 'passes sharedLists and libraries to factory', () => {
            const testSharedLists = { chains: [ { id: 1 } ] }
            const testLibraries = { ethers: { version: '6.0' } }
            let receivedDeps = null

            const factory = ( deps ) => {
                receivedDeps = deps

                return {}
            }

            HandlerFactory
                .create( {
                    handlersFn: factory,
                    sharedLists: testSharedLists,
                    libraries: testLibraries,
                    routeNames: []
                } )

            expect( receivedDeps['sharedLists'] ).toBe( testSharedLists )
            expect( receivedDeps['libraries'] ).toBe( testLibraries )
        } )


        test( 'creates handler map with executeRequest handler', () => {
            const factory = ( { sharedLists, libraries } ) => ( {
                getUser: {
                    executeRequest: async ( { struct, payload } ) => {
                        return { response: { custom: true } }
                    }
                }
            } )

            const { handlerMap } = HandlerFactory
                .create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getUser' ]
                } )

            expect( typeof handlerMap['getUser']['executeRequest'] ).toBe( 'function' )
            expect( handlerMap['getUser']['preRequest'] ).toBeNull()
            expect( handlerMap['getUser']['postRequest'] ).toBeNull()
        } )


        test( 'sets executeRequest to null when not provided', () => {
            const factory = ( { sharedLists, libraries } ) => ( {
                getUser: {
                    postRequest: async ( { response } ) => ( { response } )
                }
            } )

            const { handlerMap } = HandlerFactory
                .create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getUser' ]
                } )

            expect( handlerMap['getUser']['executeRequest'] ).toBeNull()
        } )


        test( 'throws when handler key does not match any route', () => {
            const factory = ( { sharedLists, libraries } ) => ( {
                unknownRoute: {
                    preRequest: async ( { struct, payload } ) => ( { struct, payload } )
                }
            } )

            expect( () => {
                HandlerFactory.create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getUser' ]
                } )
            } ).toThrow( 'unknownRoute' )
        } )


        test( 'throws when factory returns non-object', () => {
            const factory = ( { sharedLists, libraries } ) => {
                return 'not an object'
            }

            expect( () => {
                HandlerFactory.create( {
                    handlersFn: factory,
                    sharedLists: {},
                    libraries: {},
                    routeNames: [ 'getUser' ]
                } )
            } ).toThrow( 'plain object' )
        } )
    } )

    describe( 'create() — main, environmentManager and freezing', () => {
        const resourcesFolder = join( tmpdir(), 'flowmcp-fake-resources' )
        const createMain = ( overrides = {} ) => ( {
            namespace: 'demo',
            tools: { getUser: { description: 'x' } },
            ...overrides
        } )
        const createConfig = ( overrides = {} ) => ( {
            errorCodes: { 'DEMO-001': { severity: 'ERROR', message: 'Failed', detail: ' for {name}' } },
            resources: { poi: 'osm/poi.duckdb' },
            settings: { limit: 5 },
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


        test( 'deep-freezes main', () => {
            const main = createMain( { requiredLibraries: [], nested: { list: [ { a: 1 } ] } } )

            HandlerFactory.create( {
                handlersFn: null,
                main,
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ],
                resourcesFolder
            } )

            expect( Object.isFrozen( main ) ).toBe( true )
            expect( Object.isFrozen( main['tools'] ) ).toBe( true )
            expect( Object.isFrozen( main['tools']['getUser'] ) ).toBe( true )
            expect( Object.isFrozen( main['nested']['list'][ 0 ] ) ).toBe( true )
            expect( () => { main['namespace'] = 'other' } ).toThrow( TypeError )
        } )


        test( 'handlersFn receives sharedLists, libraries and a working environmentManager', () => {
            const received = {}
            const sharedLists = { evmChains: [ 'eth' ] }
            const libraries = { lodash: { chunk: () => 1 } }
            const factory = ( args ) => {
                received['keys'] = Object.keys( args ).sort()
                received['sharedLists'] = args['sharedLists']
                received['libraries'] = args['libraries']
                received['environmentManager'] = args['environmentManager']

                return {}
            }
            const main = createMain( { requiredLibraries: [ 'lodash' ], sharedLists: [ { ref: 'evmChains', version: '1.0.0' } ] } )

            HandlerFactory.create( { handlersFn: factory, main, sharedLists, libraries, routeNames: [ 'getUser' ], resourcesFolder } )

            expect( received['keys'] ).toEqual( [ 'environmentManager', 'libraries', 'sharedLists' ] )
            expect( received['sharedLists'] ).toBe( sharedLists )
            expect( received['libraries'] ).toBe( libraries )
            expect( typeof received['environmentManager']['createManagers'] ).toBe( 'function' )

            const managers = received['environmentManager'].createManagers( { config: createConfig() } )

            expect( managers['librariesManager'].import()['lodash']['chunk']() ).toBe( 1 )
            expect( managers['sharedListsManager'].import()['evmChains'] ).toEqual( [ 'eth' ] )
            expect( managers['resourcesManager'].import()['poi'] ).toBe( join( resourcesFolder, 'osm', 'poi.duckdb' ) )
            expect( managers['settingsManager'].import()['limit'] ).toBe( 5 )
        } )


        test( 'handlers built from the managers work at call time', async () => {
            const factory = ( { environmentManager } ) => {
                const { errorManager } = environmentManager.createManagers( { config: createConfig() } )

                return {
                    getUser: {
                        preRequest: async ( { struct, payload } ) => {
                            errorManager.raise( { struct, code: 'DEMO-001', values: { name: 'bob' } } )

                            return { struct, payload }
                        }
                    }
                }
            }
            const { handlerMap } = HandlerFactory.create( {
                handlersFn: factory,
                main: createMain(),
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ],
                resourcesFolder
            } )
            const struct = { status: true, messages: [] }
            await handlerMap['getUser']['preRequest']( { struct, payload: {} } )

            expect( struct ).toEqual( { status: false, messages: [ 'DEMO-001: Failed for bob' ] } )
        } )


        test( 'a factory that never calls createManagers keeps working, even if main would fail createManagers', () => {
            const factory = () => ( { getUser: { postRequest: async ( { response } ) => ( { response } ) } } )
            const main = createMain( { requiredLibraries: [ 'missingLib' ] } )

            const { error } = catchError( { fn: () => HandlerFactory.create( {
                handlersFn: factory,
                main,
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ],
                resourcesFolder
            } ) } )

            expect( error ).toBeNull()
        } )


        test( 'without main or resourcesFolder (old call shape) create still works', () => {
            const factory = () => ( {} )
            const { error } = catchError( { fn: () => HandlerFactory.create( {
                handlersFn: factory,
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ]
            } ) } )

            expect( error ).toBeNull()
        } )


        test( 'an ENVM error from createManagers propagates with its code and findings', () => {
            const factory = ( { environmentManager } ) => {
                environmentManager.createManagers( { config: { errorCodes: {}, resources: {} } } )

                return {}
            }
            const { error } = catchError( { fn: () => HandlerFactory.create( {
                handlersFn: factory,
                main: createMain(),
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ],
                resourcesFolder
            } ) } )

            expect( error.code ).toBe( 'ENVM-002' )
            expect( error.findings ).toEqual( [ { code: 'ENVM-002', values: { key: 'settings' } } ] )
            expect( error.message ).toBe( "ENVM-002: config key missing 'settings'" )
        } )


        test( 'createManagers reports a library declared in main but not injected', () => {
            const factory = ( { environmentManager } ) => {
                environmentManager.createManagers( { config: createConfig( { resources: {} } ) } )

                return {}
            }
            const main = createMain( { requiredLibraries: [ 'lodash' ] } )
            const { error } = catchError( { fn: () => HandlerFactory.create( {
                handlersFn: factory,
                main,
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ],
                resourcesFolder
            } ) } )

            expect( error.code ).toBe( 'ENVM-021' )
            expect( error.findings ).toEqual( [ { code: 'ENVM-021', values: { library: 'lodash' } } ] )
        } )


        test( 'createManagers without main reports ENVM-005 only when createManagers is called', () => {
            const factory = ( { environmentManager } ) => {
                environmentManager.createManagers( { config: createConfig( { resources: {} } ) } )

                return {}
            }
            const { error } = catchError( { fn: () => HandlerFactory.create( {
                handlersFn: factory,
                sharedLists: {},
                libraries: {},
                routeNames: [ 'getUser' ]
            } ) } )

            expect( error.code ).toBe( 'ENVM-005' )
            expect( error.findings ).toEqual( [ { code: 'ENVM-005' } ] )
        } )
    } )
} )
