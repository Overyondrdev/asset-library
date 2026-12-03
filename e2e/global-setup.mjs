// Before every run: empty staging, give the test people their roles and load the sample library
// (scripts/seed-staging.mjs), so runs are repeatable.
import { loadFixture, resetStaging } from '../scripts/seed-staging.mjs';
import { KEY } from './helpers.mjs';

export default async function globalSetup() {
  console.log('staging reset:', JSON.stringify(await resetStaging(KEY)));
  console.log('sample library:', JSON.stringify(await loadFixture(KEY)));
}
