/**
 * CAPFIT ID — Bootstrap & Public API (window.CapfitCustomer)
 */

(() => {
  'use strict';

  const C = window._CapfitCustomer;
  const { state } = C;

  function init() {
    if (window.CapfitAuth && typeof window.CapfitAuth.onAuthStateChanged === 'function') {
      window.CapfitAuth.onAuthStateChanged(user => {
        C.syncCustomerSession(user).catch(() => {});
      });
    } else {
      setTimeout(init, 300);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.CapfitCustomer = {
    syncSession: C.syncCustomerSession,
    clearSession: C.clearCustomerSessionState,
    getUser: () => state.userProfile,
    getFirebaseUser: () => state.currentUser,
    getStoreCustomer: () => state.storeCustomer,
    getOwnedStores: () => state.ownedStores,
    isOwner: () => state.isOwnerOfCurrentStore || state.ownedStores.length > 0,
    getDefaultAddress: C.getDefaultAddress,
    openAccountModal: C.openAccountModal,
    closeAccountModal: C.closeAccountModal,
    switchAuthMode: C.switchAuthMode,
    handleGoogleAuth: C.handleGoogleAuth,
    handleEmailAuth: C.handleEmailAuth,
    handleSignOut: C.handleSignOut,
    setTab: C.setTab,
    goToBackoffice: C.goToBackoffice,
    onCmInputChange: C.onCmInputChange,
    saveFitProfileForm: C.saveFitProfileForm,
    handleUploadSelfie: C.handleUploadSelfie,
    openCameraForSelfie: C.openCameraForSelfie,
    deleteSelfie: C.deleteSelfie,
    useSelfieInTryOn: C.useSelfieInTryOn,
    toggleNewAddressForm: C.toggleNewAddressForm,
    handleSaveAddress: C.handleSaveAddress,
    deleteAddress: C.deleteAddress,
    toggleWishlist: C.toggleWishlist,
    isWishlisted: C.isWishlisted,
    tryProductNow: C.tryProductNow,
    addProductToCart: C.addProductToCart,
    recordTryOnGeneration: C.recordTryOnGeneration
  };
})();
