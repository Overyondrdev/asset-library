// Before every run: take the staging lock (the feedback twin is shared with its own suite), empty staging, give the test people their roles and load the sample library
// (scripts/seed-staging.mjs), so runs are repeatable.
import { loadFixture, resetStaging } from '../scripts/seed-staging.mjs';
import { claimLock, KEY } from './helpers.mjs';

export default async function globalSetup() {
  console.log('staging lock:', JSON.stringify(await claimLock()));
  console.log('staging reset:', JSON.stringify(await resetStaging(KEY)));
  console.log('sample library:', JSON.stringify(await loadFixture(KEY)));
}
