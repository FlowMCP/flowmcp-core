// v4 fixture declaring provider prompts in main.prompts (#107). Pipeline.load
// accepts it; PromptValidator checks and PromptLoader loads the prompt.
// Content files reused from ../../prompts.
export const main = {
    namespace: 'testprovider',
    name: 'TestProvider',
    description: 'A v4 schema with provider prompts.',
    version: '4.0.0',
    root: 'https://api.example.com',
    tags: [ 'test' ],
    tools: {
        getContractAbi: {
            method: 'GET',
            path: '/api/abi',
            description: 'Returns the contract ABI.',
            parameters: [
                {
                    position: { key: 'address', value: '{{USER_PARAM}}', location: 'query' },
                    z: { primitive: 'string()', options: [ 'min(1)' ] }
                }
            ],
            tests: [
                { _description: 'Test 1', address: '0x1234567890abcdef1234567890abcdef12345678' },
                { _description: 'Test 2', address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd' },
                { _description: 'Test 3', address: '0x0000000000000000000000000000000000000001' }
            ]
        }
    },
    prompts: {
        about: {
            name: 'about',
            version: 'flowmcp-prompt/1.0.0',
            namespace: 'testprovider',
            description: 'Overview of TestProvider — tools and workflows',
            dependsOn: [ 'getContractAbi' ],
            references: [],
            contentFile: '../../prompts/about.mjs'
        }
    }
}
