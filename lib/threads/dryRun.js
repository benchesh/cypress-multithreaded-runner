// The dryRun option: threads are simulated rather than run. Instead of Cypress, each thread is given a stand-in
// process, which writes a placeholder result for each of the spec file's tests (where allure-cypress would write its
// results) and then reports that every spec passed, so that the rest of the run, and every report, goes ahead as usual

const { EventEmitter } = require('events');
const { pluralise } = require('../util/format');

const PLACEHOLDER_MESSAGE = 'This is a placeholder result, as this was a dry run (dryRun), so the spec file wasn\'t run. Added by Cypress Multithreaded Runner.';

/**
 * A placeholder result for each test: every test passes, except tests that are skipped anyway (e.g. with `it.skip`)
 *
 * @param {object[]} tests discovered tests
 * @returns {Array<{test: object, status: string, message: string}>}
 */
const placeholderResults = (tests) => tests.map((test) => ({
    test,
    status: test.pending ? 'skipped' : 'passed',
    message: PLACEHOLDER_MESSAGE,
}));

/**
 * Stands in for a Cypress instance (see CypressProcess). Emits `output` (string) for every chunk of output, then `exit` once
 */
class DryRunProcess extends EventEmitter {
    /**
     * @param {object} options
     * @param {import('./Thread').Thread} options.thread
     * @param {() => number} options.writeResults writes the thread's placeholder results, returning how many it wrote
     */
    constructor({ thread, writeResults }) {
        super();

        this.exited = false;

        // on the next tick, as with a real process, so that the thread pool is listening by then
        setImmediate(() => {
            if (this.exited) {
                return;
            }

            this.emit('output', '  (Run Starting)\n');

            const count = writeResults();

            this.emit('output', `\n  Dry run: "${thread.spec}" wasn't run. ${pluralise(count, 'placeholder result was', 'placeholder results were')} written instead.\n\n  (Run Finished)\n\n    ✔  All specs passed!\n`);
            this.exit(0);
        });
    }

    exit(code) {
        if (this.exited) {
            return;
        }

        this.exited = true;
        this.emit('exit', code);
    }

    kill() {
        setImmediate(() => this.exit(null));
    }
}

module.exports = {
    DryRunProcess,
    placeholderResults,
    PLACEHOLDER_MESSAGE,
};
