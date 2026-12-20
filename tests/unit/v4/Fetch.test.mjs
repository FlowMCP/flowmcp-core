import { describe, test, expect, jest, afterEach } from '@jest/globals'
import { Fetch } from '../../../src/v4/task/Fetch.mjs'

const originalFetch = global.fetch


afterEach( () => {
    global.fetch = originalFetch
} )


const minimalMain = {
    namespace: 'test',
    name: 'Test',
    description: 'Test',
    version: '2.0.0',
    root: 'https://api.example.com',
    headers: { 'Accept': 'application/json' },
    tools: {
        getStatus: {
            method: 'GET',
            path: '/status',
            description: 'Returns status.',
            parameters: []
        },
        getUser: {
            method: 'GET',
            path: '/users/{{userId}}',
            description: 'Returns user.',
            parameters: [
                {
                    position: { key: 'userId', value: '{{USER_PARAM}}', location: 'insert' },
                    z: { primitive: 'string()', options: [] }
                }
            ]
        },
        searchUsers: {
            method: 'GET',
            path: '/users',
            description: 'Search users.',
            parameters: [
                {
                    position: { key: 'q', value: '{{USER_PARAM}}', location: 'query' },
                    z: { primitive: 'string()', options: [] }
                }
            ]
        },
        placeOrder: {
            method: 'POST',
            path: '/orders',
            description: 'Place an order.',
            parameters: [
                {
                    position: { key: 'symbol', value: '{{USER_PARAM}}', location: 'body' },
                    z: { primitive: 'string()', options: [] }
                },
                {
                    position: { key: 'take_profit', value: '{{USER_PARAM}}', location: 'body' },
                    z: { primitive: 'object()', options: [ 'optional()' ] }
                },
                {
                    position: { key: 'tags', value: '{{USER_PARAM}}', location: 'body' },
                    z: { primitive: 'array()', options: [ 'optional()' ] }
                },
                {
                    position: { key: 'quantity', value: '{{USER_PARAM}}', location: 'body' },
                    z: { primitive: 'number()', options: [ 'optional()' ] }
                },
                {
                    position: { key: 'reduce_only', value: '{{USER_PARAM}}', location: 'body' },
                    z: { primitive: 'boolean()', options: [ 'optional()' ] }
                }
            ]
        }
    }
}


describe( 'Fetch', () => {
    describe( 'execute()', () => {
        test( 'returns error when route not found', async () => {
            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: {},
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'nonExistent'
                } )

            expect( struct['status'] ).toBe( false )
            expect( struct['messages'][ 0 ] ).toContain( 'not found' )
        } )


        test( 'executes a simple GET request', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( { status: 'ok' } )
                } )

                return response
            } )

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: { getStatus: { preRequest: null, postRequest: null } },
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( true )
            expect( struct['data'] ).toEqual( { status: 'ok' } )
            expect( struct['dataAsString'] ).toBe( '{"status":"ok"}' )
            expect( global.fetch ).toHaveBeenCalledWith(
                'https://api.example.com/status',
                expect.objectContaining( { method: 'GET' } )
            )
        } )


        test( 'replaces insert parameters in URL', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( { id: '42', name: 'Alice' } )
                } )

                return response
            } )

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: { getUser: { preRequest: null, postRequest: null } },
                    userParams: { userId: '42' },
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getUser'
                } )

            expect( struct['status'] ).toBe( true )
            expect( global.fetch ).toHaveBeenCalledWith(
                'https://api.example.com/users/42',
                expect.objectContaining( { method: 'GET' } )
            )
        } )


        test( 'appends query parameters to URL', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( [] )
                } )

                return response
            } )

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: { searchUsers: { preRequest: null, postRequest: null } },
                    userParams: { q: 'alice' },
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'searchUsers'
                } )

            expect( struct['status'] ).toBe( true )
            expect( global.fetch ).toHaveBeenCalledWith(
                'https://api.example.com/users?q=alice',
                expect.objectContaining( { method: 'GET' } )
            )
        } )


        test( 'preserves a nested object body param (regression: [object Object] coercion)', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( {} )
                } )

                return response
            } )

            await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: {},
                    userParams: { symbol: 'MU', take_profit: { limit_price: '900' } },
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'placeOrder'
                } )

            const [ , opts ] = global.fetch.mock.calls[ 0 ]
            const sentBody = JSON.parse( opts['body'] )

            expect( sentBody['take_profit'] ).toEqual( { limit_price: '900' } )
            expect( sentBody['symbol'] ).toBe( 'MU' )
        } )


        test( 'preserves an array body param (regression: comma-join coercion)', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( {} )
                } )

                return response
            } )

            await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: {},
                    userParams: { symbol: 'MU', tags: [ 'a', 'b' ] },
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'placeOrder'
                } )

            const [ , opts ] = global.fetch.mock.calls[ 0 ]
            const sentBody = JSON.parse( opts['body'] )

            expect( sentBody['tags'] ).toEqual( [ 'a', 'b' ] )
        } )


        test( 'preserves number and boolean body params', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( {} )
                } )

                return response
            } )

            await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: {},
                    userParams: { symbol: 'MU', quantity: 3, reduce_only: true },
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'placeOrder'
                } )

            const [ , opts ] = global.fetch.mock.calls[ 0 ]
            const sentBody = JSON.parse( opts['body'] )

            expect( sentBody['quantity'] ).toBe( 3 )
            expect( sentBody['reduce_only'] ).toBe( true )
        } )


        test( 'sends a JSON Content-Type and omits absent optional body params', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( {} )
                } )

                return response
            } )

            await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: {},
                    userParams: { symbol: 'MU' },
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'placeOrder'
                } )

            const [ , opts ] = global.fetch.mock.calls[ 0 ]
            const sentBody = JSON.parse( opts['body'] )

            expect( opts['headers']['Content-Type'] ).toBe( 'application/json' )
            expect( sentBody ).toEqual( { symbol: 'MU' } )
            expect( Object.hasOwn( sentBody, 'take_profit' ) ).toBe( false )
        } )


        test( 'runs postRequest handler on response', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: true,
                    json: () => Promise.resolve( { raw: 'data' } )
                } )

                return response
            } )

            const handlerMap = {
                getStatus: {
                    preRequest: null,
                    postRequest: async ( { response, struct, payload } ) => {
                        const transformed = { ...response, processed: true }

                        return { response: transformed }
                    }
                }
            }

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( true )
            expect( struct['data']['processed'] ).toBe( true )
            expect( struct['data']['raw'] ).toBe( 'data' )
        } )


        test( 'handles HTTP error responses', async () => {
            global.fetch = jest.fn( () => {
                const response = Promise.resolve( {
                    ok: false,
                    status: 404,
                    statusText: 'Not Found'
                } )

                return response
            } )

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: { getStatus: { preRequest: null, postRequest: null } },
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( false )

            const hasHttpError = struct['messages']
                .some( ( msg ) => {
                    const match = msg.includes( '404' )

                    return match
                } )

            expect( hasHttpError ).toBe( true )
        } )


        test( 'handles network errors', async () => {
            global.fetch = jest.fn( () => {
                const rejection = Promise.reject( new TypeError( 'fetch failed' ) )

                return rejection
            } )

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap: { getStatus: { preRequest: null, postRequest: null } },
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( false )
            expect( struct['messages'].length ).toBeGreaterThan( 0 )
        } )


        test( 'skips HTTP fetch when executeRequest handler is present', async () => {
            global.fetch = jest.fn()

            const handlerMap = {
                getStatus: {
                    preRequest: null,
                    executeRequest: async ( { struct, payload } ) => {
                        const response = { price: 1234.56, chain: 'ethereum' }

                        return { response }
                    },
                    postRequest: null
                }
            }

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( true )
            expect( struct['data'] ).toEqual( { price: 1234.56, chain: 'ethereum' } )
            expect( global.fetch ).not.toHaveBeenCalled()
        } )


        test( 'passes userParams and serverParams to executeRequest', async () => {
            let receivedPayload = null

            const handlerMap = {
                getStatus: {
                    preRequest: null,
                    executeRequest: async ( { struct, payload } ) => {
                        receivedPayload = payload

                        return { response: { ok: true } }
                    },
                    postRequest: null
                }
            }

            await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: { feedName: 'ETH/USD' },
                    serverParams: { INFURA_API_KEY: 'abc123' },
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( receivedPayload['userParams'] ).toEqual( { feedName: 'ETH/USD' } )
            expect( receivedPayload['serverParams'] ).toEqual( { INFURA_API_KEY: 'abc123' } )
            expect( receivedPayload['url'] ).toContain( 'api.example.com' )
        } )


        test( 'runs postRequest after executeRequest', async () => {
            const handlerMap = {
                getStatus: {
                    preRequest: null,
                    executeRequest: async ( { struct, payload } ) => {
                        return { response: { raw: 'rpc-data' } }
                    },
                    postRequest: async ( { response } ) => {
                        return { response: { ...response, enriched: true } }
                    }
                }
            }

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( true )
            expect( struct['data']['raw'] ).toBe( 'rpc-data' )
            expect( struct['data']['enriched'] ).toBe( true )
        } )


        test( 'handles executeRequest errors gracefully', async () => {
            const handlerMap = {
                getStatus: {
                    preRequest: null,
                    executeRequest: async () => {
                        throw new Error( 'RPC call failed' )
                    },
                    postRequest: null
                }
            }

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( false )

            const hasExecError = struct['messages']
                .some( ( msg ) => {
                    const match = msg.includes( 'executeRequest' )

                    return match
                } )

            expect( hasExecError ).toBe( true )
        } )


        test( 'executeRequest can modify struct directly', async () => {
            const handlerMap = {
                getStatus: {
                    preRequest: null,
                    executeRequest: async ( { struct, payload } ) => {
                        struct['data'] = { directResult: true }

                        return { struct }
                    },
                    postRequest: null
                }
            }

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( true )
            expect( struct['data'] ).toEqual( { directResult: true } )
        } )


        test( 'handles preRequest handler errors gracefully', async () => {
            const handlerMap = {
                getStatus: {
                    preRequest: async () => {
                        throw new Error( 'PreRequest failed' )
                    },
                    postRequest: null
                }
            }

            const { struct } = await Fetch
                .execute( {
                    main: minimalMain,
                    handlerMap,
                    userParams: {},
                    serverParams: {},
                    timeout: 5000,
                    routeName: 'getStatus'
                } )

            expect( struct['status'] ).toBe( false )

            const hasPreError = struct['messages']
                .some( ( msg ) => {
                    const match = msg.includes( 'preRequest' )

                    return match
                } )

            expect( hasPreError ).toBe( true )
        } )
    } )


    describe( 'timeout (required, no default)', () => {
        const base = { main: minimalMain, userParams: {}, serverParams: {}, routeName: 'getStatus' }


        test( 'throws when timeout is missing', async () => {
            await expect( Fetch.execute( { ...base, handlerMap: {} } ) )
                .rejects.toThrow( "'timeout' is required (no default)" )
        } )


        test( 'throws when timeout is not a positive whole number', async () => {
            await expect( Fetch.execute( { ...base, handlerMap: {}, timeout: 0 } ) )
                .rejects.toThrow( "'timeout' must be a positive whole number" )
            await expect( Fetch.execute( { ...base, handlerMap: {}, timeout: 1.5 } ) )
                .rejects.toThrow( "'timeout' must be a positive whole number" )
            await expect( Fetch.execute( { ...base, handlerMap: {}, timeout: '100' } ) )
                .rejects.toThrow( "'timeout' must be a positive whole number" )
        } )


        test( 'a standard request receives the abort signal and ends with a timeout message', async () => {
            let seenSignal = null
            global.fetch = jest.fn( ( url, options ) => {
                seenSignal = options[ 'signal' ]

                return new Promise( () => {} )
            } )

            const startedAt = Date.now()
            const { struct } = await Fetch.execute( { ...base, handlerMap: {}, timeout: 50 } )

            expect( struct[ 'status' ] ).toBe( false )
            expect( struct[ 'messages' ] ).toEqual( [ 'Timeout: no answer within 50 ms' ] )
            expect( seenSignal ).not.toBe( null )
            expect( seenSignal.aborted ).toBe( true )
            expect( Date.now() - startedAt ).toBeLessThan( 2000 )
        } )


        test( 'a hanging executeRequest handler ends with a timeout message and sees the aborted signal', async () => {
            let seenSignal = null
            const handlerMap = {
                getStatus: {
                    executeRequest: async ( { payload } ) => {
                        seenSignal = payload[ 'signal' ]

                        return new Promise( () => {} )
                    }
                }
            }

            const { struct } = await Fetch.execute( { ...base, handlerMap, timeout: 50 } )

            expect( struct[ 'status' ] ).toBe( false )
            expect( struct[ 'messages' ] ).toEqual( [ 'Timeout: no answer within 50 ms' ] )
            expect( seenSignal.aborted ).toBe( true )
        } )


        test( 'an answer within the limit is unchanged and the signal stays open', async () => {
            let seenSignal = null
            global.fetch = jest.fn( async ( url, options ) => {
                seenSignal = options[ 'signal' ]

                return { ok: true, status: 200, json: async () => ( { ok: true } ) }
            } )

            const { struct } = await Fetch.execute( { ...base, handlerMap: {}, timeout: 5000 } )

            expect( struct[ 'status' ] ).toBe( true )
            expect( struct[ 'data' ] ).toEqual( { ok: true } )
            expect( seenSignal.aborted ).toBe( false )
        } )
    } )


    describe( 'stringifyResponseData()', () => {
        test( 'stringifies JSON data', () => {
            const { dataAsString } = Fetch
                .stringifyResponseData( { data: { key: 'value' } } )

            expect( dataAsString ).toBe( '{"key":"value"}' )
        } )


        test( 'handles null data', () => {
            const { dataAsString } = Fetch
                .stringifyResponseData( { data: null } )

            expect( dataAsString ).toBe( 'null' )
        } )
    } )
} )
