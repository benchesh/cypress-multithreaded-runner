// Both tests pass, but only the first produces a result. The second's is dropped before it's written (see
// cypress.config.js), as though it went missing
describe('Partly unreported', { retries: { runMode: 3 } }, () => {
    it('produces a result', () => {
        expect(1).to.equal(1);
    });

    it('passes, but its result goes missing', () => {
        expect(1).to.equal(1);
    });
});
