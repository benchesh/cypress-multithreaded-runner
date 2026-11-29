// Tests that behave differently each time they run: to simulate flaky tests, crashes, and spec files that only
// pass when they're retried. Also lets a spec file wait until others are running alongside it. Runs are counted across Cypress retries, restarts of the thread and re-runs of the
// spec file. The retryMarker env value is a directory, in which the countRuns task (see cypress.config.js) keeps count

/**
 * How many times this has been called for `key`, including this time
 */
export const countRuns = (key) => cy.env(['retryMarker']).then(({ retryMarker }) => cy.task('countRuns', { markerDir: retryMarker, key: `${Cypress.spec.relative}:${key}` }));

const STARTED = 'started';

/**
 * Records that the current spec file has started running its tests (see waitForSpecsToStart)
 */
export const markSpecStarted = () => countRuns(STARTED);

/**
 * Waits until each of `specs` (paths relative to the project, like Cypress.spec.relative) has started running as many
 * times as the current spec file has, so that they're running at the same time as it. They have to call
 * markSpecStarted. Gives up after `timeout` ms, so that a spec file that never starts can't keep this one waiting forever
 */
export const waitForSpecsToStart = (specs, timeout = 90 * 1000) => {
    const deadline = Date.now() + timeout;
    const keys = specs.map((spec) => `${spec}:${STARTED}`);

    return markSpecStarted().then((runNo) => {
        const check = () => cy.env(['retryMarker'])
            .then(({ retryMarker }) => cy.task('readRuns', { markerDir: retryMarker, keys }, { log: false }))
            .then((counts) => {
                if (counts.some((count) => count < runNo) && Date.now() < deadline) {
                    cy.wait(250, { log: false }).then(check);
                }
            });

        check();
    });
};

/**
 * Fails the first `count` times the test runs, and passes after that. The failure is an assertion error, so
 * Allure records the test as failed rather than broken
 */
export const failOnFirstRuns = (count) => {
    countRuns(Cypress.currentTest.titlePath.join(' > ')).then((runNo) => {
        expect(runNo, `run number (this test fails for the first ${count})`).to.be.greaterThan(count);
    });
};
