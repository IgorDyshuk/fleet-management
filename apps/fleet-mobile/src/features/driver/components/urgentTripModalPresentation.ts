export interface UrgentTripModalPresentation {
  isRejectionModalVisible: boolean;
  shouldRenderOfferModal: boolean;
}

export const getUrgentTripModalPresentation = (
  showRejection: boolean,
): UrgentTripModalPresentation => ({
  isRejectionModalVisible: showRejection,
  shouldRenderOfferModal: !showRejection,
});

