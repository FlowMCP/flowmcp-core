/**
 * FlowMCP — MIT License
 *
 * DISCLAIMER: This code orchestrates calls to third-party APIs. Each API has
 * its own Terms of Services. FlowMCP makes no representation about TOS
 * compliance, data licensing, or fitness for any purpose. Users are solely
 * responsible for reviewing and adhering to each API provider's terms.
 *
 * For more information, see LICENSE.md and DISCLAIMER.md in the repo root.
 */

class ResourceValidator {
    static #VALID_SOURCES = [ 'sqlite', 'markdown', 'http', 'duckdb' ]
    static #VALID_ORIGINS = [ 'inline', 'project', 'global' ]


    static validate( { resources } ) {
        const messages = []

        if( resources === undefined || resources === null ) {
            messages.push( 'resources: Missing export' )

            return { status: false, messages }
        }

        if( typeof resources !== 'object' || Array.isArray( resources ) ) {
            messages.push( 'resources: Must be a plain object' )

            return { status: false, messages }
        }

        const resourceNames = Object.keys( resources )

        if( resourceNames.length > 2 ) {
            messages.push( `resources: Maximum 2 resources allowed, got ${resourceNames.length}` )

            return { status: false, messages }
        }

        const namePattern = /^[a-z][a-zA-Z0-9]*$/

        resourceNames
            .forEach( ( resourceName ) => {
                if( !namePattern.test( resourceName ) ) {
                    messages.push( `resources.${resourceName}: Name must match pattern /^[a-z][a-zA-Z0-9]*$/ (camelCase)` )
                }
            } )

        if( messages.length > 0 ) {
            return { status: false, messages }
        }

        resourceNames
            .forEach( ( resourceName ) => {
                const resource = resources[ resourceName ]
                const prefix = `resources.${resourceName}`

                ResourceValidator.#validateSingleResource( { resource, prefix, messages } )
            } )

        const status = messages.length === 0

        return { status, messages }
    }


    static #validateSingleResource( { resource, prefix, messages } ) {
        const source = resource['source']

        if( source === undefined || source === null ) {
            messages.push( `${prefix}.source: Missing required field` )

            return
        }

        if( !ResourceValidator.#VALID_SOURCES.includes( source ) ) {
            messages.push( `${prefix}.source: Must be "sqlite", "markdown", "http", or "duckdb", got "${source}"` )
        }

        if( source === 'markdown' ) {
            ResourceValidator.#validateMarkdownResource( { resource, prefix, messages } )

            return
        }

        if( source === 'http' ) {
            ResourceValidator.#validateHttpResource( { resource, prefix, messages } )

            return
        }

        const extension = source === 'duckdb' ? '.duckdb' : '.db'
        ResourceValidator.#validateSqliteResource( { resource, prefix, messages, extension } )
    }


    static #validateHttpResource( { resource, prefix, messages } ) {
        if( resource['description'] === undefined || resource['description'] === null ) {
            messages.push( `${prefix}.description: Missing required field` )
        } else if( typeof resource['description'] !== 'string' || resource['description'].trim() === '' ) {
            messages.push( `${prefix}.description: Must be a non-empty string` )
        }

        if( resource['path'] === undefined || resource['path'] === null ) {
            messages.push( `${prefix}.path: Missing required field` )
        } else if( typeof resource['path'] !== 'string' || resource['path'].trim() === '' ) {
            messages.push( `${prefix}.path: Must be a non-empty string` )
        }

        ResourceValidator.#validateQueries( { queries: resource['queries'], prefix, messages } )
    }


    static #validateMarkdownResource( { resource, prefix, messages } ) {
        if( resource['origin'] === undefined || resource['origin'] === null ) {
            messages.push( `${prefix}.origin: Missing required field` )
        } else if( !ResourceValidator.#VALID_ORIGINS.includes( resource['origin'] ) ) {
            messages.push( `${prefix}.origin: Must be "inline", "project", or "global", got "${resource['origin']}"` )
        }

        if( resource['name'] === undefined || resource['name'] === null ) {
            messages.push( `${prefix}.name: Missing required field` )
        } else if( typeof resource['name'] !== 'string' || resource['name'].trim() === '' ) {
            messages.push( `${prefix}.name: Must be a non-empty string` )
        } else if( !resource['name'].endsWith( '.md' ) ) {
            messages.push( `${prefix}.name: Must end with ".md", got "${resource['name']}"` )
        }

        if( resource['description'] === undefined || resource['description'] === null ) {
            messages.push( `${prefix}.description: Missing required field` )
        } else if( typeof resource['description'] !== 'string' || resource['description'].trim() === '' ) {
            messages.push( `${prefix}.description: Must be a non-empty string` )
        }

        if( resource['queries'] !== undefined ) {
            messages.push( `${prefix}.queries: Markdown resources must not have a queries field` )
        }

        if( resource['mode'] !== undefined ) {
            messages.push( `${prefix}.mode: Markdown resources must not have a mode field` )
        }
    }


    static #validateSqliteResource( { resource, prefix, messages, extension } ) {
        if( resource['description'] === undefined || resource['description'] === null ) {
            messages.push( `${prefix}.description: Missing required field` )
        } else if( typeof resource['description'] !== 'string' || resource['description'].trim() === '' ) {
            messages.push( `${prefix}.description: Must be a non-empty string` )
        }

        if( resource['lifecycle'] !== undefined ) {
            const validLifecycles = [ 'persistent', 'transient' ]

            if( !validLifecycles.includes( resource['lifecycle'] ) ) {
                messages.push( `${prefix}.lifecycle: Must be "persistent" or "transient", got "${resource['lifecycle']}"` )
            }
        }

        if( resource['database'] === undefined || resource['database'] === null ) {
            messages.push( `${prefix}.database: Missing required field` )
        } else if( typeof resource['database'] !== 'string' ) {
            messages.push( `${prefix}.database: Must be type "string"` )
        } else if( !resource['database'].endsWith( extension ) ) {
            messages.push( `${prefix}.database: Must end with "${extension}", got "${resource['database']}"` )
        }

        ResourceValidator.#validateQueries( { queries: resource['queries'], prefix, messages } )
    }


    static #validateQueries( { queries, prefix, messages } ) {
        if( queries === undefined || queries === null ) {
            messages.push( `${prefix}.queries: Missing required field` )

            return
        }

        if( typeof queries !== 'object' || Array.isArray( queries ) ) {
            messages.push( `${prefix}.queries: Must be a plain object` )

            return
        }

        const queryNames = Object.keys( queries )

        if( queryNames.length > 7 ) {
            messages.push( `${prefix}.queries: Maximum 7 queries allowed, got ${queryNames.length}` )

            return
        }

        const queryNamePattern = /^[a-z][a-zA-Z0-9]*$/

        queryNames
            .forEach( ( queryName ) => {
                if( !queryNamePattern.test( queryName ) ) {
                    messages.push( `${prefix}.queries.${queryName}: Name must match pattern /^[a-z][a-zA-Z0-9]*$/ (camelCase)` )
                }

                const query = queries[ queryName ]
                const queryPrefix = `${prefix}.queries.${queryName}`

                ResourceValidator.#validateSingleQuery( { query, prefix: queryPrefix, messages } )
            } )
    }


    static #validateSingleQuery( { query, prefix, messages } ) {
        if( query['sql'] === undefined || query['sql'] === null ) {
            messages.push( `${prefix}.sql: Missing required field` )
        } else if( typeof query['sql'] !== 'string' || query['sql'].trim() === '' ) {
            messages.push( `${prefix}.sql: Must be a non-empty string` )
        } else {
            ResourceValidator.#validateSqlSecurity( { sql: query['sql'], prefix, messages } )
        }

        if( query['description'] === undefined || query['description'] === null ) {
            messages.push( `${prefix}.description: Missing required field` )
        } else if( typeof query['description'] !== 'string' ) {
            messages.push( `${prefix}.description: Must be type "string"` )
        }

        if( query['parameters'] === undefined ) {
            messages.push( `${prefix}.parameters: Missing required field` )
        } else if( !Array.isArray( query['parameters'] ) ) {
            messages.push( `${prefix}.parameters: Must be an array` )
        } else {
            query['parameters']
                .forEach( ( param, index ) => {
                    ResourceValidator.#validateParameter( {
                        param,
                        prefix: `${prefix}.parameters[${index}]`,
                        messages
                    } )
                } )
        }

        if( query['output'] === undefined || query['output'] === null ) {
            messages.push( `${prefix}.output: Missing required field` )
        } else if( typeof query['output'] !== 'object' || Array.isArray( query['output'] ) ) {
            messages.push( `${prefix}.output: Must be a plain object` )
        } else {
            ResourceValidator.#validateOutput( {
                output: query['output'],
                prefix: `${prefix}.output`,
                messages
            } )
        }
    }


    static #validateSqlSecurity( { sql, prefix, messages } ) {
        const trimmed = sql.trim()

        if( trimmed === '{{DYNAMIC_SQL}}' ) {
            return
        }

        if( !/^(SELECT|WITH)\b/i.test( trimmed ) ) {
            messages.push( `${prefix}.sql: Must begin with SELECT or WITH (CTE)` )
        }

        const blockedPatterns = [
            { pattern: /ATTACH\s+DATABASE/i, label: 'ATTACH DATABASE' },
            { pattern: /LOAD_EXTENSION/i, label: 'LOAD_EXTENSION' },
            { pattern: /PRAGMA/i, label: 'PRAGMA' },
            { pattern: /CREATE\s+(TABLE|INDEX|VIEW|TRIGGER)/i, label: 'CREATE' },
            { pattern: /ALTER\s+TABLE/i, label: 'ALTER TABLE' },
            { pattern: /DROP\s+(TABLE|INDEX|VIEW|TRIGGER)/i, label: 'DROP' },
            { pattern: /INSERT\s+INTO/i, label: 'INSERT INTO' },
            { pattern: /UPDATE\s+\w+\s+SET/i, label: 'UPDATE' },
            { pattern: /DELETE\s+FROM/i, label: 'DELETE FROM' }
        ]

        blockedPatterns
            .forEach( ( { pattern, label } ) => {
                if( pattern.test( sql ) ) {
                    messages.push( `${prefix}.sql: Blocked SQL pattern detected: ${label}` )
                }
            } )
    }


    static #validateParameter( { param, prefix, messages } ) {
        if( !param['position'] ) {
            messages.push( `${prefix}.position: Missing required field` )
        } else {
            const { position } = param

            if( !position['key'] ) {
                messages.push( `${prefix}.position.key: Missing required field` )
            }

            if( !position['value'] ) {
                messages.push( `${prefix}.position.value: Missing required field` )
            }

            if( position['location'] !== undefined ) {
                messages.push( `${prefix}.position.location: Resource parameters must not have a location field` )
            }
        }

        if( !param['z'] ) {
            messages.push( `${prefix}.z: Missing required field` )
        } else {
            const { z } = param

            if( !z['primitive'] ) {
                messages.push( `${prefix}.z.primitive: Missing required field` )
            }

            if( z['options'] !== undefined && !Array.isArray( z['options'] ) ) {
                messages.push( `${prefix}.z.options: Must be an array` )
            }
        }
    }


    static #validateOutput( { output, prefix, messages } ) {
        if( !output['mimeType'] ) {
            messages.push( `${prefix}.mimeType: Missing required field` )
        }

        if( !output['schema'] ) {
            messages.push( `${prefix}.schema: Missing required field` )
        } else if( typeof output['schema'] !== 'object' || Array.isArray( output['schema'] ) ) {
            messages.push( `${prefix}.schema: Must be a plain object` )
        }
    }
}


export { ResourceValidator }
