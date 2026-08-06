export interface UrgentTripModalPresentation {
  isRejectionModalVisible: boolean;
  shouldRenderOfferModal: boolean;
}

export const getUrgentTripModalPresentation = (
  showRejection: boolean,
  hasFollowUpModal = false,
): UrgentTripModalPresentation => ({
  isRejectionModalVisible: showRejection,
  shouldRenderOfferModal: !showRejection && !hasFollowUpModal,
});
