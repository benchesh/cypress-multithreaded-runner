const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveThreadOutcomes, assumedPassedOutcomes, computeTestStats, hasFailures } = require('../../lib/report/testOutcomes');
const { Thread, Outcome } = require('../../lib/threads/Thread');
const { normaliseSettings } = require('../../lib/config/settings');

const settings = normaliseSettings({});

const discovered = (fullTitle, overrides = {}) => ({
    titlePath: fullTitle.split(' ').slice(0, -1),
    title: fullTitle.split(' ').pop(),
    fullTitle,
    tags: [],
    pending: false,
    grepIncluded: true,
    ...overrides,
});

const createThread = (outcome, results = []) => {
    const thread = new Thread({ threadNo: 1, phase: { phaseNo: 1 }, spec: 'a.cy.js' });
    thread.outcome = outcome;
    thread.results = results.map(([fullTitle, status, attempt = 1, start = 0]) => ({ fullTitle, status, attempt, start }));
    thread.hasResults = results.length > 0;
    return thread;
};

const discovery = (tests, estimated = false) => ({ spec: 'a.cy.js', tests, estimated, error: null });

describe('resolveThreadOutcomes', () => {
    it('uses the latest result of each test and counts failed attempts', () => {
        const thread = createThread(Outcome.PASSED, [
            ['S flaky', 'failed', 1, 10],
            ['S flaky', 'passed', 1, 20],
            ['S stable', 'passed', 1, 5],
        ]);

        const { tests, missing } = resolveThreadOutcomes(thread, discovery([discovered('S flaky'), discovered('S stable')]), settings);

        assert.deepEqual(tests.map((t) => [t.fullTitle, t.status, t.failedAttempts, t.origin]), [
            ['S flaky', 'passed', 1, 'result'],
            ['S stable', 'passed', 0, 'result'],
        ]);
        assert.deepEqual(missing, []);
    });

    it('prefers results from later attempts (retryAllFailedSpecs)', () => {
        const thread = createThread(Outcome.PASSED, [
            ['S test', 'failed', 1, 100],
            ['S test', 'passed', 2, 50],
        ]);

        thread.attempts = 2;

        const { tests } = resolveThreadOutcomes(thread, discovery([discovered('S test')]), settings);

        assert.deepEqual(tests.map((t) => [t.status, t.failedAttempts]), [['passed', 1]]);
    });

    it('counts failed results separately for each attempt of the thread (retryAllFailedSpecs)', () => {
        const thread = createThread(Outcome.FAILED, [
            ['S flaky', 'failed', 1, 1],
            ['S flaky', 'failed', 1, 2],
            ['S flaky', 'passed', 1, 3],
            ['S broken', 'broken', 1, 4],
            ['S flaky', 'failed', 3, 5],
            ['S flaky', 'passed', 3, 6],
            ['S broken', 'broken', 3, 7],
        ]);
        thread.attempts = 3; // the 2nd attempt didn't produce any results (e.g. its phase was stopped)

        const { tests } = resolveThreadOutcomes(thread, discovery([discovered('S flaky'), discovered('S broken')]), settings);

        assert.deepEqual(tests.map((t) => [t.fullTitle, t.failedAttempts, t.failedAttemptsByThreadAttempt]), [
            ['S flaky', 3, [2, 0, 1]],
            ['S broken', 2, [1, 0, 1]],
        ]);
    });

    it('fills in tests that did not produce a result when the thread crashed or timed out', () => {
        [Outcome.CRASHED, Outcome.TIMED_OUT, Outcome.ABORTED].forEach((outcome) => {
            const thread = createThread(outcome, [['S first', 'passed']]);

            const { tests, missing } = resolveThreadOutcomes(thread, discovery([
                discovered('S first'),
                discovered('S second'),
                discovered('S pending', { pending: true }),
                discovered('S not grepped', { grepIncluded: false }),
            ]), settings);

            assert.deepEqual(missing.map((m) => [m.test.fullTitle, m.status]), [['S second', 'broken'], ['S pending', 'skipped']], outcome);
            assert.match(missing[0].message, /Added by Cypress Multithreaded Runner/);
            assert.deepEqual(tests.map((t) => [t.fullTitle, t.status, t.origin, Boolean(t.notRun)]), [
                ['S first', 'passed', 'result', false],
                ['S second', 'broken', 'filled', false],
                ['S pending', 'skipped', 'filled', false],
            ], outcome);
        });
    });

    it('fills in tests from stopped phases as failed, flagging them as not run (but leaving pending tests skipped)', () => {
        [Outcome.STOPPED, Outcome.NOT_RUN].forEach((outcome) => {
            const { tests, missing } = resolveThreadOutcomes(createThread(outcome), discovery([
                discovered('S test'),
                discovered('S pending', { pending: true }),
            ]), settings);

            assert.deepEqual(missing.map((m) => m.status), ['failed', 'skipped']);
            assert.match(missing[0].message, /This test didn't run because a thread in an earlier phase failed, so threads in subsequent phases were stopped/);
            assert.deepEqual(tests.map((t) => [t.status, Boolean(t.notRun)]), [['failed', true], ['skipped', false]]);
        });
    });

    it('fills in every test as unknown when Cypress finished running the thread but it produced no results (leaving pending tests skipped)', () => {
        [Outcome.PASSED, Outcome.FAILED].forEach((outcome) => {
            const { tests, missing, unaccounted } = resolveThreadOutcomes(createThread(outcome), discovery([
                discovered('S test'),
                discovered('S pending', { pending: true }),
                discovered('S not grepped', { grepIncluded: false }),
            ]), settings);

            assert.deepEqual(missing.map((m) => [m.test.fullTitle, m.status]), [['S test', 'unknown'], ['S pending', 'skipped']], outcome);
            assert.match(missing[0].message, /^This test didn't produce a result, so its result is unknown\. Cypress finished running thread #1, but none of its tests produced a result/);
            assert.match(missing[1].message, /^This test is pending\. /);
            assert.deepEqual(tests.map((t) => [t.status, t.origin, Boolean(t.notRun)]), [['unknown', 'filled', false], ['skipped', 'filled', false]], outcome);
            assert.deepEqual(unaccounted, []);
        });
    });

    it('fills in a test without a result as unknown when every other result belongs to a test found in the spec file', () => {
        // grep leaves "S c" out, but it still belongs to the spec file
        const { tests, missing, unaccounted } = resolveThreadOutcomes(
            createThread(Outcome.FAILED, [['S a', 'failed'], ['S c', 'skipped']]),
            discovery([discovered('S a'), discovered('S b'), discovered('S c', { grepIncluded: false })]),
            settings,
        );

        assert.deepEqual(missing.map((m) => [m.test.fullTitle, m.status]), [['S b', 'unknown']]);
        assert.match(missing[0].message, /^This test didn't produce a result, so its result is unknown\. Cypress finished running thread #1, and its other tests produced results, but this test's result is missing\./);
        assert.deepEqual(tests.map((t) => [t.fullTitle, t.status, t.origin]), [['S a', 'failed', 'result'], ['S c', 'skipped', 'result'], ['S b', 'unknown', 'filled']]);
        assert.deepEqual(unaccounted, []);
    });

    it('does not fill in tests without a result when the thread produced a result for a test not found in the spec file, but reports them as unaccounted', () => {
        // most likely the same test, with a title that's only known at runtime
        const { tests, missing, unaccounted } = resolveThreadOutcomes(
            createThread(Outcome.PASSED, [['S a', 'passed'], ['S b at 10:42', 'passed']]),
            discovery([discovered('S a'), discovered('S b')]),
            settings,
        );

        assert.deepEqual(missing, []);
        assert.deepEqual(unaccounted.map((t) => t.fullTitle), ['S b']);
        assert.equal(tests.length, 2);
    });

    it('matches estimated discoveries by title alone', () => {
        const thread = createThread(Outcome.CRASHED, [['Some Suite first', 'passed']]);
        const estimated = discovery([
            { titlePath: [], title: 'first', fullTitle: 'first', tags: [], pending: false, grepIncluded: true },
            { titlePath: [], title: 'second', fullTitle: 'second', tags: [], pending: false, grepIncluded: true },
        ], true);

        assert.deepEqual(resolveThreadOutcomes(thread, estimated, settings).missing.map((m) => m.test.title), ['second']);
    });
});

describe('assumedPassedOutcomes', () => {
    it('records every grep-included test as passed, except pending tests, which are skipped', () => {
        const outcomes = assumedPassedOutcomes(discovery([
            discovered('S a'),
            discovered('S b', { pending: true }),
            discovered('S c', { grepIncluded: false }),
        ]));

        assert.deepEqual(outcomes.map((o) => [o.fullTitle, o.status, o.origin, o.assumedPassed]), [
            ['S a', 'passed', 'assumed', true],
            ['S b', 'skipped', 'assumed', false],
        ]);
    });
});

describe('computeTestStats', () => {
    const outcome = (status, extra = {}) => ({ fullTitle: 'x', status, failedAttempts: 0, origin: 'result', ...extra });

    it('calculates the success percentage from tests, excluding intentionally skipped tests', () => {
        const stats = computeTestStats([
            outcome('passed'),
            outcome('passed'),
            outcome('passed', { origin: 'assumed', assumedPassed: true }),
            outcome('skipped', { origin: 'assumed', assumedPassed: false }),
            outcome('failed'),
            outcome('broken', { origin: 'filled' }),
            outcome('skipped'),
            outcome('failed', { notRun: true, origin: 'filled' }),
            outcome('unknown', { origin: 'filled' }),
        ]);

        assert.deepEqual(stats, {
            total: 9,
            passed: 3,
            failed: 2,
            broken: 1,
            skipped: 2,
            unknown: 1,
            notRun: 1,
            filledIn: 3,
            filledInAs: { broken: 1, failed: 1, unknown: 1 },
            assumedPassed: 1,
            // as on the Allure report's overview, only the tests that passed, failed or were broken are counted: 3 passed
            // of 6, leaving out the 2 skipped tests and the unknown one. The test assumed to have passed previously counts
            // as passed
            countedTowardsPercentage: 6,
            successPercentage: 50,
        });
    });

    it('rounds down to two decimal places, exactly as the Allure report does, and handles no tests', () => {
        const stats = (passed, failed) => computeTestStats([...Array(passed).fill(outcome('passed')), ...Array(failed).fill(outcome('failed'))]);

        assert.equal(stats(2, 1).successPercentage, 66.66);
        // floating point rounding makes Allure show 28.99% rather than 29%, so the runner does too
        assert.equal(stats(29, 71).successPercentage, 28.99);
        assert.equal(computeTestStats([outcome('skipped'), outcome('unknown')]).successPercentage, 0);
        assert.equal(computeTestStats([]).successPercentage, 0);
    });

    it('hasFailures', () => {
        assert.equal(hasFailures([outcome('passed'), outcome('skipped')]), false);
        assert.equal(hasFailures([outcome('unknown')]), true);
        assert.equal(hasFailures([outcome('failed', { notRun: true })]), true);
    });
});
