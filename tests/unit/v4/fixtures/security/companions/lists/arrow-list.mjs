// A shared list carrying logic: the arrow function is forbidden in list files (SEC201).
// The top-level throw proves a correct loader never runs the file.
const build = () => [ { alias: 'A' } ]

throw new Error( 'FIXTURE-EXECUTED ' + String( build().length ) )
