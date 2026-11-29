import { waitForSpecsToStart } from '../../../support/runCount';

// The last spec file in phase 1. It fails every time it runs, but only once phase 2's first two spec files are running
// their tests, so that its failure always stops them mid-run
describe('Keeps failing: phase 1 spec C', () => {
    it('always fails', () => {
        waitForSpecsToStart([
            'cypress/e2e/retry-phases-keep-failing/phase2/a-long-running.cy.js',
            'cypress/e2e/retry-phases-keep-failing/phase2/b-long-running.cy.js',
        ]).then(() => {
            expect('phase 1 spec C').to.equal('a spec file that passes');
        });
    });
});
