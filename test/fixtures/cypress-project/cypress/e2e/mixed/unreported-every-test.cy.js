// The test passes, but this spec file runs without the Allure writer (see cypress.config.js), so the thread produces no
// results, as when the Allure writer isn't set up properly
describe('Unreported', { retries: { runMode: 3 } }, () => {
    it('passes without producing a result', () => {
        expect(1).to.equal(1);
    });
});
