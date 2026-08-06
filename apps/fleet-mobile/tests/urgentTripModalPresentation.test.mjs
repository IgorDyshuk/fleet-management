import assert from 'node:assert/strict';
import test from 'node:test';

import { getUrgentTripModalPresentation } from '../src/features/driver/components/urgentTripModalPresentation.ts';

test('urgent trip offer modal is not retained under the rejection modal', () => {
  assert.deepEqual(getUrgentTripModalPresentation(false), {
    isRejectionModalVisible: false,
    shouldRenderOfferModal: true,
  });

  assert.deepEqual(getUrgentTripModalPresentation(true), {
    isRejectionModalVisible: true,
    shouldRenderOfferModal: false,
  });

  assert.deepEqual(getUrgentTripModalPresentation(false, true), {
    isRejectionModalVisible: false,
    shouldRenderOfferModal: false,
  });
});
