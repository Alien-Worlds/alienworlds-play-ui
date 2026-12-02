import { DateTime } from 'luxon'
import { catchError, pipe, wait, waitUntil } from 'overmind'
import { matchPath } from 'react-router-dom'
import { router } from 'routes'
import { useAssetsStore } from 'shared/store/assetsStore'
import { useOverlayMessagesStore } from 'shared/store/overlayMessagesStore'
import { collectEvent } from 'shared/util/analytics'
import { initializeOrReloadAssets } from 'store/atomic/actions'
import { toastErrorMessage, toastMessage } from 'store/main/actions'
import { executeAfter, shouldExecute } from 'store/main/helpers'
import { PagePath } from 'store/main/types'

import { OnboardingData } from './types'
import { Context } from '..'
import { Constants } from '../../shared/util/constants'

export const onInitializeOvermind = async ({ state, effects }: Context) => {
  effects.wax.api.initialize({
    getWalletId() {
      return state.wax.walletId
    },
    getCurrentWallet() {
      return state.main.currentWallet
    },

    getCurrentSession() {
      return state.main.currentSession
    },
    getSessionKit() {
      return state.main.sessionKit
    },
    getMiningRandomString() {
      return state.main.miningRandomString
    },
    onTransactionError(error: unknown) {
      state.wax.lastTransactionError = error?.toString()
    },
  })
}

export const initializeOrReloadResources = pipe(
  async ({ state, effects }: Context) => {
    const { pathname } = router.state.location
    if (matchPath(PagePath.Onboarding, pathname)) {
      return
    }

    if (!state.wax.isLoggedIn) {
      state.wax.resources = null
    }

    if (
      !shouldExecute(
        state.main.syncAi.resources,
        state.main.isFocusedWindow && state.wax.isLoggedIn
      )
    ) {
      return
    }

    state.main.syncAi.resources.isInProgress = true

    state.wax.resources = await effects.wax.api.getResources()

    executeAfter(state.main.syncAi.resources, DateTime.now().plus({ minutes: 5 }))
  },
  catchError(({ state }: Context, error) => {
    console.error(error)
    state.main.syncAi.resources.isInProgress = false
  })
)

export const initializeOrReloadTerms = pipe(
  async ({ state }: Context) => {
    if (
      !shouldExecute(state.main.syncAi.terms, state.main.isFocusedWindow && state.wax.isLoggedIn)
    ) {
      return
    }

    state.main.syncAi.terms.isInProgress = true

    executeAfter(state.main.syncAi.terms, DateTime.now().plus({ minutes: 120 }))
  },
  catchError(({ state }: Context, error) => {
    console.error(error)
    state.main.syncAi.terms.isInProgress = false
  })
)

export const setTag = pipe(
  async ({ state, effects }: Context, tag: string) => {
    state.wax.isSettingTag = true
    await effects.wax.api.setTag(tag)

    if (state.wax.lastTransactionError) {
      toastErrorMessage(state.wax.lastTransactionError)
      state.wax.lastTransactionError = null
      return
    }

    state.wax.currentTag = tag
    executeAfter(state.main.syncAi.avatar, DateTime.now().plus({ seconds: 15 }))
    state.wax.isSettingTag = false
  },
  catchError(({ state }: Context, error) => {
    state.wax.isSettingTag = false
    console.error(error)
  })
)

export const setOnboarding = pipe(
  ({ state }: Context, onboarding: OnboardingData) => {
    state.wax.onboarding = onboarding
    state.wax.currentTag = onboarding.tagId
  },
  catchError((_: Context, error) => {
    console.error(error)
  })
)

export const executeOnboarding = pipe(
  async ({ state, effects }: Context) => {
    if (
      state.wax.onboarding &&
      state.wax.onboarding.avatarId &&
      state.wax.onboarding.landId &&
      state.wax.onboarding.tagId
    ) {
      // Execute Onboarding for pre-validated accounts
      if (state.wax.isValidated) {
        useOverlayMessagesStore.getState().setLoadingMessage('Onboarding in progress!')

        await effects.wax.api.executeOnboarding(state.wax.onboarding)

        if (state.wax.lastTransactionError) {
          toastErrorMessage(state.wax.lastTransactionError)
          state.wax.isOnboardingPending = true
          state.wax.lastTransactionError = null
          return
        }
        state.wax.isOnboardingPending = false
        collectEvent({ name: Constants.GA_FIRST_VISIT })
      } else {
        // Pause Onboarding for temporary (not validated) accounts
        state.wax.isOnboardingPending = true
        useOverlayMessagesStore
          .getState()
          .setLoadingMessage('Please validate your WAX account to complete the Onboarding process!')
      }
    }
  },
  // Wait until temporary account has been validated by the user
  waitUntil((state: any) => state.wax.isValidated === true),
  async ({ state, effects, actions }: Context) => {
    // Restart Onboarding when account has been validated
    if (state.wax.isOnboardingPending) {
      useOverlayMessagesStore
        .getState()
        .setLoadingMessage('Account has been validated, please login to your account!')

      // timeout needed for the user to read the action to execute (login)
      await new Promise((resolve) => setTimeout(resolve, 10000))

      await effects.wax.api.logout()

      // timeout needed for the user to read the action to execute (login)
      await new Promise((resolve) => setTimeout(resolve, 2000))

      const currentWallet = localStorage.getItem('aw_currentWallet')

      await actions.main.selectWallet(currentWallet)

      // timeout needed for the new account information to be available on wax instance after activation
      await new Promise((resolve) => setTimeout(resolve, 10000))

      useOverlayMessagesStore
        .getState()
        .setLoadingMessage('Account validated, executing Onboarding...')

      // timeout needed for the user to read the action to execute (onboarding)
      await new Promise((resolve) => setTimeout(resolve, 10000))

      // Execute Onboarding for temporary accounts just validated
      await effects.wax.api.executeOnboarding(state.wax.onboarding)

      // set flag to show 'Retry Onboarding' button
      await new Promise((resolve) => setTimeout(resolve, 5000))
      state.wax.showOnboardingRetry = true

      if (state.wax.lastTransactionError) {
        toastErrorMessage(state.wax.lastTransactionError)
        state.wax.lastTransactionError = null
        return
      }

      state.wax.isOnboardingPending = false
      collectEvent({ name: Constants.GA_FIRST_VISIT })
    }
  },
  async ({ state, effects }: Context) => {
    if (state.wax.isOnboardingPending) {
      useOverlayMessagesStore
        .getState()
        .setLoadingMessage('Onboarding has failed, please validate your WAX account and try again!')
      await effects.wax.api.logout()
      return
    }

    state.wax.showOnboardingRetry = false

    // Onboarding successful
    useOverlayMessagesStore.getState().setLoadingMessage('Onboarding completed!')

    await new Promise((resolve) => setTimeout(resolve, 5000))
  },
  // Wait until onboarding is not pending
  waitUntil((state: any) => state.wax.isOnboardingPending === false),
  initializeOrReloadAssets,
  wait(2000),
  async ({ state }: Context) => {
    // Navigate to Mining page if Onboarding was completed successfully
    state.wax.onboarding = null
    useOverlayMessagesStore.getState().setLoadingMessage(null)
    state.wax.isOnboardingPending = false
    router.navigate(PagePath.Tools)
    useAssetsStore.getState().setTriggerFilterAndSortAssets(true)
  },

  catchError(({ state, effects }: Context, error) => {
    // Return to Home page if Onboarding failed for activated or temporary accounts
    state.wax.onboarding = null
    useOverlayMessagesStore.getState().setLoadingMessage(null)
    state.wax.isOnboardingPending = false
    state.wax.showOnboardingRetry = false
    effects.wax.api.logout()
    router.navigate(PagePath.Home)
    console.error(error)
  })
)

export const claimNftPts = pipe(
  async ({ state, effects }: Context) => {
    await effects.wax.api.claimNFTPts()

    if (state.wax.lastTransactionError) {
      toastErrorMessage(state.wax.lastTransactionError)
      state.wax.lastTransactionError = null
      return
    }

    toastMessage('Shards claimed successfully.')

    executeAfter(state.main.syncAi.assets, DateTime.now().plus({ seconds: 15 }))
  },
  catchError((_: Context, error) => {
    console.error(error)
  })
)

export const trySetInitialBag = pipe(
  () => {
    const tools = useAssetsStore
      .getState()
      .assets.filter((asset) => asset.schema.schema_name === 'tool.worlds')
    // Take first item from player's collection. Just first one (probably initial shovel), no more.
    useAssetsStore.getState().setBag([tools[0]?.asset_id])
  },
  catchError((_: Context, error) => {
    console.error(error)
  })
)
