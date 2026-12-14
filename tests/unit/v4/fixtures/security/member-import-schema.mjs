export const main = {
    namespace: 'memberimport',
    name: 'MemberImport',
    description: 'A v4 schema whose handlers call manager methods named import.',
    version: '4.0.0',
    root: 'https://api.example.com',
    tools: {
        getStatus: {
            method: 'GET',
            path: '/status',
            description: 'Returns API status.',
            parameters: [],
            meta: {
                isReadOnly: true,
                isConcurrencySafe: true,
                isDestructive: false,
                searchHint: 'read status',
                aliases: [],
                alwaysLoad: false
            },
            tests: [
                { _description: 't1' },
                { _description: 't2' },
                { _description: 't3' }
            ]
        }
    }
}


export const handlers = ( { environmentManager } ) => {
    const config = { errorCodes: { 'MEMBERIMPORT-001': { severity: 'ERROR', message: 'unused' } }, resources: {}, settings: { label: 'status' } }
    const { settingsManager } = environmentManager
        .createManagers( { config } )
    const settings = settingsManager
        .import()

    return {
        getStatus: {
            executeRequest: async ( { struct } ) => {
                struct.data = { label: settings.label }

                return { struct }
            }
        }
    }
}
