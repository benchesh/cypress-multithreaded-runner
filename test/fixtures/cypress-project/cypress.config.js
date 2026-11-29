const fs = require('fs');
const path = require('path');
const { defineConfig } = require('cypress');
const { FileSystemWriter } = require('allure-js-commons/sdk/reporter');
const allureWriter = require('../../../allure/writer');
const readComputedLabel = require('./cypress/plugins/computedLabel');

// the file in which the countRuns task keeps count for a key (see cypress/support/runCount.js)
const runCountFile = (markerDir, key) => path.join(markerDir, key.replace(/[^\w.-]+/g, '_'));

const readRunCount = (file) => (fs.existsSync(file) ? Number(fs.readFileSync(file, 'utf8')) : 0);

module.exports = defineConfig({
    e2e: {
        supportFile: 'cypress/support/e2e.js',
        specPattern: 'cypress/e2e/**/*.cy.js',
        video: false,
        // Cypress takes a screenshot when a test fails, which Allure attaches to the test. Tests set CMR_SCREENSHOTS_DIR
        // so that each scenario keeps its own screenshots. Cypress would otherwise clear the screenshots of every
        // thread each time one starts
        screenshotOnRunFailure: true,
        ...(process.env.CMR_SCREENSHOTS_DIR ? { screenshotsFolder: process.env.CMR_SCREENSHOTS_DIR } : {}),
        trashAssetsBeforeRuns: false,
        setupNodeEvents(on, config) {
            const runs = (specName) => [].concat(config.specPattern || []).some((spec) => path.basename(String(spec)) === specName);

            if (runs('unreported-every-test.cy.js')) {
                // runs without the Allure writer, so the thread produces no results, as when it isn't set up properly. The
                // browser half of allure-cypress (in the support file) still sends each result to these tasks, which ignore them
                on('task', {
                    reportAllureCypressSpecMessages: () => null,
                    reportFinalAllureCypressSpecMessages: () => null,
                });
            } else if (runs('unreported-one-test.cy.js')) {
                // one test's result is dropped before it's written, as though it went missing
                const writer = new FileSystemWriter({ resultsDir: config.env.allureResults });
                const writeResult = writer.writeResult.bind(writer);

                writer.writeResult = (result) => {
                    if (result.name !== 'passes, but its result goes missing') {
                        writeResult(result);
                    }
                };

                allureWriter(on, config, { writer });
            } else {
                allureWriter(on, config);
            }

            // only known once setupNodeEvents has run, like a value read from a .env file. The titles of the tests in
            // cypress/e2e/computed-titles include it, so test discovery has to run setupNodeEvents to know them
            config.expose = { ...config.expose, computedLabel: readComputedLabel() };

            on('task', {
                // how many times it's been called for a key (see cypress/support/runCount.js), including this time
                countRuns({ markerDir, key }) {
                    const file = runCountFile(markerDir, key);
                    const count = readRunCount(file) + 1;

                    fs.mkdirSync(markerDir, { recursive: true });
                    fs.writeFileSync(file, String(count));

                    return count;
                },
                // how many times countRuns has been called for each key, without counting this as a call
                readRuns({ markerDir, keys }) {
                    return keys.map((key) => readRunCount(runCountFile(markerDir, key)));
                },
            });

            return config;
        },
    },
});
