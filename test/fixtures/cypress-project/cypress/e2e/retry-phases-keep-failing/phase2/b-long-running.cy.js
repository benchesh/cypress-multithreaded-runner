import { markSpecStarted } from '../../../support/runCount';

// Runs for far longer than phase 1's failing spec file, so it's always still running (or yet to start) when that fails
describe('Keeps failing: phase 2 spec B', () => {
    it('runs for a long time', () => {
        markSpecStarted();
        cy.wait(120000);
    });
});
