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

import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'


class ManagerErrors {
    static #errorCodes = {
        'ENVM-001': { severity: 'ERROR', message: 'config must be a plain object' },
        'ENVM-002': { severity: 'ERROR', message: 'config key missing', detail: " '{key}'" },
        'ENVM-003': { severity: 'ERROR', message: 'config key not allowed', detail: " '{key}' (allowed: {allowed})" },
        'ENVM-004': { severity: 'ERROR', message: 'config is not JSON', detail: ' at {path} ({found})' },
        'ENVM-005': { severity: 'ERROR', message: 'schema must be the main object with a namespace' },
        'ENVM-010': { severity: 'ERROR', message: 'errorCodes must be a non-empty plain object' },
        'ENVM-011': { severity: 'ERROR', message: 'error code has an invalid format', detail: " '{code}' (expected {prefix}-NNN or {prefix}-GROUP-NNN)" },
        'ENVM-012': { severity: 'ERROR', message: 'error code entry must be a plain object', detail: " '{code}'" },
        'ENVM-013': { severity: 'ERROR', message: 'severity must be ERROR, WARNING or INFO', detail: " '{code}' (got {severity})" },
        'ENVM-014': { severity: 'ERROR', message: 'message must be a non-empty string', detail: " '{code}'" },
        'ENVM-015': { severity: 'ERROR', message: 'field must be a non-empty string', detail: " '{code}.{field}'" },
        'ENVM-016': { severity: 'ERROR', message: 'field not allowed in an error code entry', detail: " '{code}.{field}' (allowed: {allowed})" },
        'ENVM-017': { severity: 'ERROR', message: 'message must not contain placeholders, use detail or action', detail: " '{code}'" },
        'ENVM-018': { severity: 'ERROR', message: 'malformed placeholder, expected {name}', detail: " '{code}.{field}'" },
        'ENVM-020': { severity: 'ERROR', message: 'main.requiredLibraries must be an array of library names' },
        'ENVM-021': { severity: 'ERROR', message: 'required library not injected', detail: " '{library}'" },
        'ENVM-030': { severity: 'ERROR', message: 'main.sharedLists must be an array of { ref, version }' },
        'ENVM-031': { severity: 'ERROR', message: 'shared list declared in main but not injected', detail: " '{ref}'" },
        'ENVM-040': { severity: 'ERROR', message: 'resources must be a plain object (name -> file inside the resources folder)' },
        'ENVM-041': { severity: 'ERROR', message: 'resource name must be a valid identifier', detail: " '{name}'" },
        'ENVM-042': { severity: 'ERROR', message: 'resource file must be a relative path inside the resources folder', detail: " '{name}' -> '{file}'" },
        'ENVM-043': { severity: 'ERROR', message: 'resources folder not provided by the loader (absolute path expected)' },
        'ENVM-045': { severity: 'ERROR', message: 'settings must be a plain object' },
        'ENVM-050': { severity: 'ERROR', message: 'unknown error code', detail: " '{code}'" },
        'ENVM-051': { severity: 'ERROR', message: 'placeholder without a value', detail: " '{placeholder}' in {code}" },
        'ENVM-052': { severity: 'ERROR', message: 'value without a placeholder', detail: " '{key}' in {code}" },
        'ENVM-053': { severity: 'ERROR', message: 'struct must be an object with a messages array' },
        'ENVM-054': { severity: 'ERROR', message: 'situations must be a non-empty plain object (situation -> error code)' },
        'ENVM-060': { severity: 'ERROR', message: 'unknown name', detail: " '{name}' in {path} (available: {available})" }
    }


    static fail( { findings } ) {
        const texts = findings
            .map( ( { code, values } ) => {
                const { message, detail } = ManagerErrors.#errorCodes[ code ]
                if( detail === undefined ) { return `${ code }: ${ message }` }
                const filled = Object.entries( values )
                    .reduce( ( text, [ key, value ] ) => text.replaceAll( `{${ key }}`, String( value ) ), detail )

                return `${ code }: ${ message }${ filled }`
            } )
        const error = new Error( texts.join( '; ' ) )
        error.code = findings[ 0 ].code
        error.findings = findings

        throw error
    }


    static plain( { value } ) {
        if( value === null || typeof value !== 'object' || Array.isArray( value ) === true ) { return { plain: false } }
        const prototype = Object.getPrototypeOf( value )

        return { plain: prototype === Object.prototype || prototype === null }
    }
}


class StrictView {
    static #protocolNames = [ 'then', 'toJSON' ]


    static create( { values, path, deep } ) {
        const { plain } = ManagerErrors.plain( { value: values } )
        const isContainer = plain === true || Array.isArray( values ) === true
        if( isContainer === false ) { return { view: values } }

        const target = Array.isArray( values ) === true ? [] : {}
        Object.entries( values )
            .forEach( ( [ key, item ] ) => {
                target[ key ] = deep === true
                    ? StrictView.create( { values: item, path: `${ path }.${ key }`, deep } ).view
                    : item
            } )
        Object.freeze( target )

        const view = new Proxy( target, {
            get: ( object, name ) => {
                const known = typeof name === 'symbol' || name in object || StrictView.#protocolNames.includes( name )
                if( known === true ) { return Reflect.get( object, name ) }
                const available = Object.keys( object )
                ManagerErrors.fail( { findings: [ { code: 'ENVM-060', values: {
                    name, path, available: available.length === 0 ? 'none' : available.join( ', ' )
                } } ] } )
            }
        } )

        return { view }
    }
}


// Values filled into an error text pass through #redact: the resources folder is
// replaced by <resources> and the home directory by ~, so a message never hands the
// local directory layout (and the user name inside it) to the caller. The home
// directory catches paths a driver reports after resolving a symbolic link.
class ErrorManager {
    static #folderToken = '<resources>'
    static #homeToken = '~'
    static #home = homedir()

    #errorCodes
    #resourcesFolder


    constructor( { errorCodes, resourcesFolder } ) {
        this.#errorCodes = errorCodes
        this.#resourcesFolder = resourcesFolder
    }


    text( { code, values } ) {
        const { message, detail } = this.#entry( { code } )
        const { filled } = ErrorManager.#fill( { code, template: detail === undefined ? '' : detail, values, redact: ( { value } ) => this.#redact( { value } ) } )

        return { text: `${ code }: ${ message }${ filled }` }
    }


    raise( { struct, code, values } ) {
        const validStruct = struct !== null && typeof struct === 'object' && Array.isArray( struct.messages ) === true
        if( validStruct === false ) { ManagerErrors.fail( { findings: [ { code: 'ENVM-053' } ] } ) }
        const { severity } = this.#entry( { code } )
        const { text } = this.text( { code, values } )
        if( severity === 'ERROR' ) { struct.status = false }
        struct.messages.push( text )

        return { struct }
    }


    assign( { situations } ) {
        const { plain } = ManagerErrors.plain( { value: situations } )
        if( plain === false || Object.keys( situations ).length === 0 ) { ManagerErrors.fail( { findings: [ { code: 'ENVM-054' } ] } ) }

        const errors = Object.entries( situations )
            .reduce( ( acc, [ situation, code ] ) => {
                const entry = this.#entry( { code } )
                const error = { code, severity: entry.severity, message: entry.message }
                if( entry.detail !== undefined ) { error.detail = entry.detail }
                if( entry.action !== undefined ) { error.action = entry.action }
                acc[ situation ] = error

                return acc
            }, {} )

        return { errors }
    }


    #entry( { code } ) {
        const known = typeof code === 'string' && Object.hasOwn( this.#errorCodes, code ) === true
        if( known === false ) { ManagerErrors.fail( { findings: [ { code: 'ENVM-050', values: { code: String( code ) } } ] } ) }

        return this.#errorCodes[ code ]
    }


    #redact( { value } ) {
        const text = String( value )
        const folderGiven = typeof this.#resourcesFolder === 'string' && this.#resourcesFolder.length > 1
        const withoutFolder = folderGiven === true ? text.replaceAll( this.#resourcesFolder, ErrorManager.#folderToken ) : text
        const homeGiven = typeof ErrorManager.#home === 'string' && ErrorManager.#home.length > 1
        const redacted = homeGiven === true ? withoutFolder.replaceAll( ErrorManager.#home, ErrorManager.#homeToken ) : withoutFolder

        return { redacted }
    }


    static #fill( { code, template, values, redact } ) {
        const given = values === undefined ? {} : values
        const { plain } = ManagerErrors.plain( { value: given } )
        const keys = plain === true ? Object.keys( given ) : []
        const placeholders = [ ...template.matchAll( /\{([A-Za-z]+)\}/g ) ]
            .map( ( match ) => match[ 1 ] )
        const missing = placeholders
            .filter( ( placeholder ) => keys.includes( placeholder ) === false || given[ placeholder ] === undefined || given[ placeholder ] === null )
            .map( ( placeholder ) => ( { code: 'ENVM-051', values: { placeholder, code } } ) )
        const extra = keys
            .filter( ( key ) => placeholders.includes( key ) === false )
            .map( ( key ) => ( { code: 'ENVM-052', values: { key, code } } ) )
        const findings = [ missing, extra ].flat()
        if( findings.length > 0 ) { ManagerErrors.fail( { findings } ) }

        const filled = placeholders
            .reduce( ( text, placeholder ) => text.replaceAll( `{${ placeholder }}`, redact( { value: given[ placeholder ] } ).redacted ), template )

        return { filled }
    }
}


class LibrariesManager {
    #view


    constructor( { names, libraries } ) {
        const modules = names
            .reduce( ( acc, name ) => {
                const { view } = StrictView.create( { values: libraries[ name ], path: `requiredLibraries.${ name }`, deep: false } )
                acc[ name ] = view

                return acc
            }, {} )
        const { view } = StrictView.create( { values: modules, path: 'requiredLibraries', deep: false } )
        this.#view = view
    }


    import() {
        return this.#view
    }
}


class SharedListsManager {
    #view


    constructor( { refs, sharedLists } ) {
        const lists = refs
            .reduce( ( acc, ref ) => {
                acc[ ref ] = sharedLists[ ref ]

                return acc
            }, {} )
        const { view } = StrictView.create( { values: lists, path: 'sharedLists', deep: false } )
        this.#view = view
    }


    import() {
        return this.#view
    }
}


class ResourcesManager {
    #view


    constructor( { resources, resourcesFolder } ) {
        const paths = Object.entries( resources )
            .reduce( ( acc, [ name, file ] ) => {
                acc[ name ] = join( resourcesFolder, file )

                return acc
            }, {} )
        const { view } = StrictView.create( { values: paths, path: 'resources', deep: false } )
        this.#view = view
    }


    import() {
        return this.#view
    }
}


class SettingsManager {
    #view


    constructor( { settings } ) {
        const { view } = StrictView.create( { values: settings, path: 'settings', deep: true } )
        this.#view = view
    }


    import() {
        return this.#view
    }
}


class EnvironmentManager {
    static #configKeys = [ 'errorCodes', 'resources', 'settings' ]
    static #entryFields = [ 'severity', 'message', 'detail', 'action' ]
    static #severities = [ 'ERROR', 'WARNING', 'INFO' ]
    static #identifierPattern = /^[A-Za-z_$][A-Za-z0-9_$]*$/
    static #segmentPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

    #namespace
    #sharedLists
    #libraries
    #resourcesFolder
    #names
    #refs
    #findings


    constructor( { namespace, sharedLists, libraries, resourcesFolder, names, refs, findings } ) {
        this.#namespace = namespace
        this.#sharedLists = sharedLists
        this.#libraries = libraries
        this.#resourcesFolder = resourcesFolder
        this.#names = names
        this.#refs = refs
        this.#findings = findings
    }


    static create( { schema, sharedLists, libraries, resourcesFolder } ) {
        const { plain } = ManagerErrors.plain( { value: schema } )
        const usable = plain === true && typeof schema.namespace === 'string' && schema.namespace.length > 0
        const { findings: libraryFindings, names } = usable === true
            ? EnvironmentManager.#validateLibraries( { schema, libraries } )
            : { findings: [], names: [] }
        const { findings: listFindings, refs } = usable === true
            ? EnvironmentManager.#validateSharedLists( { schema, sharedLists } )
            : { findings: [], refs: [] }
        const schemaFindings = usable === true ? [] : [ { code: 'ENVM-005' } ]
        const findings = [ schemaFindings, libraryFindings, listFindings ].flat()
        const environmentManager = new EnvironmentManager( {
            namespace: usable === true ? schema.namespace : null,
            sharedLists, libraries, resourcesFolder, names, refs, findings
        } )

        return { environmentManager }
    }


    createManagers( { config } ) {
        const { findings: shapeFindings } = EnvironmentManager.#validateShape( { config } )
        const checkContent = shapeFindings.length === 0 && this.#namespace !== null
        const { findings: codeFindings } = checkContent === true
            ? EnvironmentManager.#validateErrorCodes( { errorCodes: config.errorCodes, namespace: this.#namespace } )
            : { findings: [] }
        const { findings: resourceFindings } = checkContent === true
            ? EnvironmentManager.#validateResources( { resources: config.resources, resourcesFolder: this.#resourcesFolder } )
            : { findings: [] }
        const findings = [ this.#findings, shapeFindings, codeFindings, resourceFindings ].flat()
        if( findings.length > 0 ) { ManagerErrors.fail( { findings } ) }

        const errorManager = new ErrorManager( { errorCodes: config.errorCodes, resourcesFolder: this.#resourcesFolder } )
        const librariesManager = new LibrariesManager( { names: this.#names, libraries: this.#libraries } )
        const sharedListsManager = new SharedListsManager( { refs: this.#refs, sharedLists: this.#sharedLists } )
        const resourcesManager = new ResourcesManager( { resources: config.resources, resourcesFolder: this.#resourcesFolder } )
        const settingsManager = new SettingsManager( { settings: config.settings } )

        return { errorManager, librariesManager, sharedListsManager, resourcesManager, settingsManager }
    }


    static #validateShape( { config } ) {
        const { plain: configPlain } = ManagerErrors.plain( { value: config } )
        if( configPlain === false ) { return { findings: [ { code: 'ENVM-001' } ] } }

        const keys = Object.keys( config )
        const missing = EnvironmentManager.#configKeys
            .filter( ( key ) => keys.includes( key ) === false )
            .map( ( key ) => ( { code: 'ENVM-002', values: { key } } ) )
        const extra = keys
            .filter( ( key ) => EnvironmentManager.#configKeys.includes( key ) === false )
            .map( ( key ) => ( { code: 'ENVM-003', values: { key, allowed: EnvironmentManager.#configKeys.join( ', ' ) } } ) )
        const { findings: jsonFindings } = EnvironmentManager.#jsonFindings( { value: config, path: 'config' } )
        const { plain: resourcesPlain } = ManagerErrors.plain( { value: config.resources } )
        const resourcesFindings = keys.includes( 'resources' ) === true && resourcesPlain === false ? [ { code: 'ENVM-040' } ] : []
        const { plain: settingsPlain } = ManagerErrors.plain( { value: config.settings } )
        const settingsFindings = keys.includes( 'settings' ) === true && settingsPlain === false ? [ { code: 'ENVM-045' } ] : []

        return { findings: [ missing, extra, jsonFindings, resourcesFindings, settingsFindings ].flat() }
    }


    static #validateErrorCodes( { errorCodes, namespace } ) {
        const { plain } = ManagerErrors.plain( { value: errorCodes } )
        if( plain === false || Object.keys( errorCodes ).length === 0 ) { return { findings: [ { code: 'ENVM-010' } ] } }

        const prefix = namespace.toUpperCase()
        const codePattern = new RegExp( `^${ prefix }(-[A-Z]+)*-\\d{3}$` )
        const findings = Object.entries( errorCodes )
            .flatMap( ( [ code, entry ] ) => {
                if( codePattern.test( code ) === false ) { return [ { code: 'ENVM-011', values: { code, prefix } } ] }
                const { plain: entryPlain } = ManagerErrors.plain( { value: entry } )
                if( entryPlain === false ) { return [ { code: 'ENVM-012', values: { code } } ] }

                const severity = EnvironmentManager.#severities.includes( entry.severity ) === true
                    ? []
                    : [ { code: 'ENVM-013', values: { code, severity: String( entry.severity ) } } ]
                const validMessage = typeof entry.message === 'string' && entry.message.trim().length > 0
                const message = validMessage === true ? [] : [ { code: 'ENVM-014', values: { code } } ]
                const messagePlaceholders = validMessage === true && /[{}]/.test( entry.message ) === true
                    ? [ { code: 'ENVM-017', values: { code } } ]
                    : []
                const textFields = [ 'detail', 'action' ]
                    .filter( ( field ) => entry[ field ] !== undefined )
                    .flatMap( ( field ) => {
                        const value = entry[ field ]
                        if( typeof value !== 'string' || value.trim().length === 0 ) { return [ { code: 'ENVM-015', values: { code, field } } ] }
                        const rest = value.replaceAll( /\{[A-Za-z]+\}/g, '' )

                        return /[{}]/.test( rest ) === true ? [ { code: 'ENVM-018', values: { code, field } } ] : []
                    } )
                const unknownFields = Object.keys( entry )
                    .filter( ( field ) => EnvironmentManager.#entryFields.includes( field ) === false )
                    .map( ( field ) => ( { code: 'ENVM-016', values: { code, field, allowed: EnvironmentManager.#entryFields.join( ', ' ) } } ) )

                return [ severity, message, messagePlaceholders, textFields, unknownFields ].flat()
            } )

        return { findings }
    }


    static #validateLibraries( { schema, libraries } ) {
        const names = schema.requiredLibraries === undefined ? [] : schema.requiredLibraries
        const wellFormed = Array.isArray( names ) === true && names.every( ( name ) => typeof name === 'string' && name.length > 0 )
        if( wellFormed === false ) { return { findings: [ { code: 'ENVM-020' } ], names: [] } }

        const { plain } = ManagerErrors.plain( { value: libraries } )
        const injected = plain === true ? libraries : {}
        const findings = names
            .filter( ( name ) => injected[ name ] === undefined || injected[ name ] === null )
            .map( ( library ) => ( { code: 'ENVM-021', values: { library } } ) )

        return { findings, names }
    }


    static #validateSharedLists( { schema, sharedLists } ) {
        const declared = schema.sharedLists === undefined ? [] : schema.sharedLists
        const wellFormed = Array.isArray( declared ) === true &&
            declared.every( ( entry ) => ManagerErrors.plain( { value: entry } ).plain === true && typeof entry.ref === 'string' )
        if( wellFormed === false ) { return { findings: [ { code: 'ENVM-030' } ], refs: [] } }

        const refs = declared.map( ( { ref } ) => ref )
        const { plain } = ManagerErrors.plain( { value: sharedLists } )
        const injected = plain === true ? sharedLists : {}
        const findings = refs
            .filter( ( ref ) => injected[ ref ] === undefined || injected[ ref ] === null )
            .map( ( ref ) => ( { code: 'ENVM-031', values: { ref } } ) )

        return { findings, refs }
    }


    static #validateResources( { resources, resourcesFolder } ) {
        const entries = Object.entries( resources )
        const names = entries
            .filter( ( [ name ] ) => EnvironmentManager.#identifierPattern.test( name ) === false )
            .map( ( [ name ] ) => ( { code: 'ENVM-041', values: { name } } ) )
        const files = entries
            .filter( ( [ , file ] ) => {
                const valid = typeof file === 'string' &&
                    file.split( '/' ).every( ( segment ) => EnvironmentManager.#segmentPattern.test( segment ) === true )

                return valid === false
            } )
            .map( ( [ name, file ] ) => ( { code: 'ENVM-042', values: { name, file: String( file ) } } ) )
        const folderGiven = typeof resourcesFolder === 'string' && isAbsolute( resourcesFolder ) === true
        const folder = entries.length > 0 && folderGiven === false ? [ { code: 'ENVM-043' } ] : []

        return { findings: [ names, files, folder ].flat() }
    }


    static #jsonFindings( { value, path } ) {
        if( value === null || typeof value === 'string' || typeof value === 'boolean' ) { return { findings: [] } }
        if( typeof value === 'number' ) {
            return { findings: Number.isFinite( value ) === true ? [] : [ { code: 'ENVM-004', values: { path, found: String( value ) } } ] }
        }
        if( Array.isArray( value ) === true ) {
            const findings = value
                .flatMap( ( item, index ) => EnvironmentManager.#jsonFindings( { value: item, path: `${ path }[${ index }]` } ).findings )

            return { findings }
        }
        const { plain } = ManagerErrors.plain( { value } )
        if( plain === true ) {
            const findings = Object.entries( value )
                .flatMap( ( [ key, item ] ) => EnvironmentManager.#jsonFindings( { value: item, path: `${ path }.${ key }` } ).findings )

            return { findings }
        }

        return { findings: [ { code: 'ENVM-004', values: { path, found: typeof value } } ] }
    }
}


export { EnvironmentManager }
