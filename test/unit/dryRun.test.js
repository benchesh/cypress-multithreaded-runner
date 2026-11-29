const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { DryRunProcess, placeholderResults, PLACEHOLDER_MESSAGE } = require('../../lib/threads/dryRun');
const { ThreadPool } = require('../../lib/threads/ThreadPool');
const { LogPrinter } = require('../../lib/threads/LogPrinter');
const { Thread, Outcome } = require('../../lib/threads/Thread');
const { normaliseSettings } = require('../../lib/config/settings');

describe('dryRun', () => {
    it('gives every test a passing placeholder result, except tests that are skipped anyway', () => {
        const tests = [{ fullTitle: 'S a', pending: false }, { fullTitle: 'S b', pending: true }];

        assert.deepEqual(placeholderResults(tests), [
            { test: tests[0], status: 'passed', message: PLACEHOLDER_MESSAGE },
            { test: tests[1], status: 'skipped', message: PLACEHOLDER_MESSAGE },
        ]);
    });

    it('stands in for Cypress, so that the thread pool sees each thread start, write its results and pass', async () => {
        const threads = [1, 2, 3].map((threadNo) => new Thread({ threadNo, phase: { phaseNo: 1 }, spec: `spec${threadNo}.cy.js` }));
        const written = [];

        const pool = new ThreadPool({
            // a long threadDelay, which is cut short as each simulated thread starts straight away
            settings: normaliseSettings({ threadDelay: 30, maxConcurrentThreads: 2, threadInactivityTimeout: 0, threadTimeLimit: 0 }),
            phaseCount: 1,
            processFactory: (thread) => new DryRunProcess({
                thread,
                writeResults: () => {
                    written.push(thread.threadNo);
                    return 2;
                },
            }),
            printer: new LogPrinter({ logMode: 3, write: () => { }, log: () => { } }),
            resultsStore: { findCrashLogs: () => null, clear: () => { } },
            warn: () => { },
        });

        const started = Date.now();
        await pool.run(threads);

        assert.ok(Date.now() - started < 5000, 'the threads should start one after another without waiting for threadDelay');
        assert.deepEqual(threads.map((thread) => thread.outcome), [Outcome.PASSED, Outcome.PASSED, Outcome.PASSED]);
        assert.deepEqual(written, [1, 2, 3]);
        assert.match(threads[0].logs, /Dry run: "spec1\.cy\.js" wasn't run\. 2 placeholder results were written instead\./);
    });

    it('writes nothing when it is stopped before it starts', async () => {
        let wrote = false;
        const proc = new DryRunProcess({ thread: { spec: 'a.cy.js' }, writeResults: () => { wrote = true; return 0; } });
        const exited = new Promise((resolve) => proc.once('exit', resolve));

        proc.exit(null);

        assert.equal(await exited, null);
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(wrote, false);
    });
});
