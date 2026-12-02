import { derived } from 'overmind'
import { config } from 'shared/util/config'
import { WaxResources, WaxTerms, OnboardingData } from 'store/wax/types'

type WaxState = {
  isLoggedIn: boolean
  /**
   * Identifies if the user is currently authenticating
   * null = not started
   * true = in progress
   * false = finished
   */
  isAuthenticating: boolean | null
  isValidated: boolean
  walletId: string
  isDemoUser: boolean
  isSettingTag: boolean
  currentTag: string
  isOnboardingPending: boolean
  showOnboardingRetry: boolean
  onboarding: OnboardingData

  resources: WaxResources
  terms: WaxTerms
  termsAccepted: boolean
  lastTransactionError: string
}

export const defaultState: WaxState = {
  isLoggedIn: derived((state: WaxState) => state.walletId !== null),
  isAuthenticating: null,
  isValidated: false,
  walletId: null,
  isDemoUser: derived((state: WaxState) => state.walletId === config.DemoUserWaxAccount),
  isSettingTag: false,
  currentTag: null,
  isOnboardingPending: false,
  showOnboardingRetry: false,
  onboarding: null,

  resources: null,
  terms: null,
  termsAccepted: derived(
    (state: WaxState) => state.terms !== null && state.terms.terms_id !== null
  ),
  lastTransactionError: null,
}

export const state: WaxState = {
  ...defaultState,
}
