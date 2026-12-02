import { Buffer } from 'buffer'

import { WaxJS } from '@waxio/waxjs/dist'
import { APIClient, Serializer } from '@wharfkit/session'
import { JsonRpc } from 'eosjs'
import { config } from 'shared/util/config'
import { WalletType } from 'store/main/types'
import {
  WaxBag,
  WaxLand,
  WaxMiner,
  WaxTerms,
  WaxQuery,
  WaxPlayer,
  WaxResult,
  WaxResources,
  OnboardingData,
  PersistedWallet,
  WaxRequest,
} from 'store/wax/types'

import { Constants } from '../../shared/util/constants'

interface WaxOptions {
  getWalletId(): string
  getSessionKit(): any
  getCurrentSession(): any
  getCurrentWallet(): string

  getMiningRandomString(): string
  onTransactionError(error: unknown): void
}

// @ts-ignore
window.Buffer = Buffer

// persisted AW wallet
const persistedWallet = {
  set(wallet: PersistedWallet) {
    localStorage.setItem('aw', JSON.stringify(wallet))
  },
  get(): PersistedWallet {
    const save = localStorage.getItem('aw')

    if (save) {
      return JSON.parse(save)
    }

    return null
  },
  remove() {
    localStorage.removeItem('aw')
  },
}

export const api = (() => {
  let waxClient: WaxJS = null
  let wharfClient: any = null
  let options: WaxOptions = null

  return {
    initialize(_options: WaxOptions) {
      options = _options
    },

    async getWaxApiUrl() {
      return config.WaxApiUrl
    },

    /////////////////////////// TRANSACT /////////////////////////////
    async executeTransactWax(actions: any[]) {
      try {
        const result = await this.executeTransactCore(actions)
        return result
      } catch (error: unknown) {
        options.onTransactionError(error)
        return null
      }
    },
    async executeTransactWharf(request: WaxRequest) {
      try {
        let result

        let currentSession = await options?.getCurrentSession()

        if (currentSession?.session) {
          currentSession = currentSession.session
        }

        if (currentSession) {
          const transactOptions = {
            blocksBehind: 3,
            expireSeconds: 1200,
          }

          if (request.length > 1)
            result = await currentSession.transact({ actions: request }, transactOptions)
          else result = await currentSession.transact({ actions: request }, transactOptions)
        }
        return result
      } catch (error: unknown) {
        options.onTransactionError(error)
        return null
      }
    },
    async executeTransactRQ(actions: any[]) {
      return this.executeTransactCore(actions)
    },

    async executeTransactFinal(request: WaxRequest) {
      let result

      result = await api.executeTransactWharf(request)

      return result
    },

    ///////////////////////// LOGIN ////////////////////////////////////
    async tryAutoLogin() {
      let userAccount: string
      const waxApiUrl: string = await api.getWaxApiUrl()
      // const wallet: PersistedWallet = persistedWallet.get()
      const demoPubKeys: string[] = [config.DemoUserPublicKey]
      const demoUserAccount: string = config.DemoUserWaxAccount
      const currentWallet: string = localStorage.getItem('aw_currentWallet')
      const wharfSession: any = JSON.parse(localStorage.getItem('wharf--session'))

      // DEMO USER
      if (
        currentWallet === 'demo' ||
        !currentWallet ||
        currentWallet === undefined ||
        !wharfSession ||
        wharfSession === null ||
        wharfSession === undefined
      ) {
        waxClient = new WaxJS({
          pubKeys: demoPubKeys,
          rpcEndpoint: waxApiUrl,
          userAccount: demoUserAccount,
        })

        await waxClient.login()

        const walletDemo: PersistedWallet = {
          pubKeys: demoPubKeys,
          userAccount: demoUserAccount,
        }

        persistedWallet.set(walletDemo)

        userAccount = demoUserAccount
      } else if (currentWallet) {
        // LOGGED IN USER
        // Wax wallet
        // if (wallet && currentWallet === WalletType.WAX) {
        //   waxClient = new WaxJS({
        //     rpcEndpoint: waxApiUrl,
        //     pubKeys: wallet.pubKeys,
        //     returnTempAccounts: true,
        //     userAccount: wallet.userAccount,
        //   })
        //   userAccount = wallet.userAccount
        // }
        // Other wallets
        if (
          currentWallet === WalletType.WOMBAT ||
          currentWallet === WalletType.ANCHOR ||
          currentWallet === WalletType.WAX
        ) {
          wharfClient = new APIClient({
            url: config.WaxApiUrl,
          })

          localStorage.setItem('aw_currentWallet', currentWallet)

          userAccount = wharfSession?.actor
        }
      }

      return userAccount
    },
    async loginWombat() {
      const wharfSession = JSON.parse(localStorage.getItem('wharf--session'))
      const walletId = wharfSession?.actor

      wharfClient = new APIClient({
        url: config.WaxApiUrl,
      })

      localStorage.setItem('aw_currentWallet', WalletType.WOMBAT)

      return walletId
    },
    async loginAnchor() {
      const wharfSession = JSON.parse(localStorage.getItem('wharf--session'))
      const walletId = wharfSession?.actor

      wharfClient = new APIClient({
        url: config.WaxApiUrl,
      })

      localStorage.setItem('aw_currentWallet', WalletType.ANCHOR)

      return walletId
    },
    async loginWax() {
      // const waxApiUrl = await api.getWaxApiUrl()

      const wharfSession = JSON.parse(localStorage.getItem('wharf--session'))
      const walletId = wharfSession?.actor

      wharfClient = new APIClient({
        url: config.WaxApiUrl,
      })

      // waxClient = new WaxJS({
      //   rpcEndpoint: waxApiUrl,
      //   tryAutoLogin: true,
      //   returnTempAccounts: true,
      // })

      // const result = await waxClient.login()

      // const walletId: string = typeof result === 'string' ? result : undefined

      if (!walletId) {
        return null
      }

      const wallet: PersistedWallet = {
        userAccount: walletId,
        pubKeys: waxClient.pubKeys,
      }

      persistedWallet.set(wallet)

      localStorage.setItem('aw_currentWallet', WalletType.WAX)

      return walletId
    },
    async logout() {
      localStorage.setItem('aw_currentWallet', 'demo')
      persistedWallet.remove()
      waxClient = null
      wharfClient = null
    },

    //   let userAccount: string
    //   const waxApiUrl: string = await api.getWaxApiUrl()
    //   const wallet: PersistedWallet = persistedWallet.get()

    //   // Normal user account
    //   if (wallet && wallet?.userAccount !== config.DemoUserWaxAccount) {
    //     waxClient = new WaxJS({
    //       rpcEndpoint: waxApiUrl,
    //       pubKeys: wallet.pubKeys,
    //       userAccount: wallet.userAccount,
    //       returnTempAccounts: true,
    //     })
    //     userAccount = wallet.userAccount
    //   } else {
    //     // Demo user account
    //     const demoUserAccount: string = config.DemoUserWaxAccount
    //     const demoPubKeys: string[] = [config.DemoUserPublicKey]

    //     waxClient = new WaxJS({
    //       rpcEndpoint: waxApiUrl,
    //       pubKeys: demoPubKeys,
    //       userAccount: demoUserAccount,
    //     })

    //     await waxClient.login()

    //     const walletDemo: PersistedWallet = {
    //       userAccount: demoUserAccount,
    //       pubKeys: demoPubKeys,
    //     }

    //     persistedWallet.set(walletDemo)

    //     userAccount = demoUserAccount
    //   }
    //   return userAccount
    // },
    async login() {
      const waxApiUrl = await api.getWaxApiUrl()

      waxClient = new WaxJS({
        rpcEndpoint: waxApiUrl,
        tryAutoLogin: false,
        returnTempAccounts: true,
      })

      const result = await waxClient.login()

      const walletId: string = typeof result === 'string' ? result : undefined

      if (!walletId) {
        return null
      }

      const wallet: PersistedWallet = {
        userAccount: walletId,
        pubKeys: waxClient.pubKeys,
      }

      persistedWallet.set(wallet)

      return walletId
    },
    async isAccountValidated(): Promise<boolean | null> {
      try {
        if (!options || !options?.getWalletId()) return null
        try {
          if (waxClient?.api) await waxClient.api.rpc.get_account(options.getWalletId())
          else if (wharfClient) await wharfClient.v1.chain.get_account(options.getWalletId())
          return true
        } catch (e) {
          return false
        }
      } catch (error) {
        return false
      }
    },

    ///////////////////////// READ ////////////////////////////////////

    async getTerms() {
      if (!options || !options?.getWalletId()) return null

      const query: WaxQuery = {
        table: Constants.CONTRACT_TABLE_USERTERMS,
        scope: Constants.CONTRACT_FEDERATION,
        code: Constants.CONTRACT_FEDERATION,
        upper_bound: options.getWalletId(),
        lower_bound: options.getWalletId(),
        limit: 1,
      }

      let result: WaxResult

      const rpc = new JsonRpc(config.WaxFetchApiUrl, { fetch })
      if (rpc) result = await rpc.get_table_rows(query)
      else if (waxClient?.api) result = await waxClient.api.rpc.get_table_rows(query)
      else if (wharfClient) result = await wharfClient.v1.chain.get_table_rows(query)

      return <WaxTerms>result?.rows?.[0] ?? null
    },
    async getPlayer(walletId: string) {
      if (!options || !options?.getWalletId()) return null

      const query: WaxQuery = {
        table: Constants.CONTRACT_TABLE_PLAYERS,
        scope: Constants.CONTRACT_FEDERATION,
        code: Constants.CONTRACT_FEDERATION,
        upper_bound: walletId,
        lower_bound: walletId,
        limit: 10,
      }

      let result: WaxResult

      const rpc = new JsonRpc(config.WaxFetchApiUrl, { fetch })
      if (rpc) result = await rpc.get_table_rows(query)
      else if (waxClient?.api) result = await waxClient.api.rpc.get_table_rows(query)
      else if (wharfClient) result = await wharfClient.v1.chain.get_table_rows(query)

      return <WaxPlayer>result.rows?.[0] ?? null
    },
    async getMiner() {
      if (!options || !options?.getWalletId()) {
        return null
      }

      const query: WaxQuery = {
        table: Constants.CONTRACT_TABLE_MINERS,
        scope: Constants.CONTRACT_M_FEDERATION,
        code: Constants.CONTRACT_M_FEDERATION,
        upper_bound: options.getWalletId(),
        lower_bound: options.getWalletId(),
      }

      let result: WaxResult

      const rpc = new JsonRpc(config.WaxFetchApiUrl, { fetch })
      if (rpc) result = await rpc.get_table_rows(query)
      else if (waxClient?.api) result = await waxClient.api.rpc.get_table_rows(query)
      else if (wharfClient) result = await wharfClient.v1.chain.get_table_rows(query)

      return <WaxMiner>result?.rows?.[0] ?? null
    },

    async getBag() {
      if (!options || !options?.getWalletId()) return null

      const query: WaxQuery = {
        table: Constants.CONTRACT_TABLE_BAGS,
        scope: Constants.CONTRACT_M_FEDERATION,
        code: Constants.CONTRACT_M_FEDERATION,
        upper_bound: options.getWalletId(),
        lower_bound: options.getWalletId(),
      }

      let result: WaxResult

      const rpc = new JsonRpc(config.WaxFetchApiUrl, { fetch })
      if (rpc) result = await rpc.get_table_rows(query)
      else if (waxClient?.api) result = await waxClient.api.rpc.get_table_rows(query)
      else if (wharfClient) result = await wharfClient.v1.chain.get_table_rows(query)

      return <WaxBag>result?.rows?.[0] ?? null
    },
    async getLand(landId: string) {
      if (!options || !options?.getWalletId() || !landId) return null

      const query: WaxQuery = {
        table: Constants.CONTRACT_TABLE_LANDREGS,
        scope: Constants.CONTRACT_FEDERATION,
        code: Constants.CONTRACT_FEDERATION,
        upper_bound: landId,
        lower_bound: landId,
      }

      let result: WaxResult

      const rpc = new JsonRpc(config.WaxFetchApiUrl, { fetch })
      if (rpc) result = await rpc.get_table_rows(query)
      else if (waxClient?.api) result = await waxClient.api.rpc.get_table_rows(query)
      else if (wharfClient) result = await wharfClient.v1.chain.get_table_rows(query)

      return <WaxLand>result?.rows?.[0] ?? null
    },
    async getResources() {
      if (!options || !options?.getWalletId()) return null
      let resources: WaxResources
      let account: any

      try {
        if (waxClient?.api) {
          account = await waxClient.api.rpc.get_account(options.getWalletId())
        } else if (wharfClient) {
          const unparsedAccount = await wharfClient.v1.chain.get_account(options.getWalletId())
          account = Serializer.objectify(unparsedAccount)
        }

        resources = {
          usedCPU: account.cpu_limit.used,
          usedNET: account.net_limit.used,
          usedRAM: account.ram_usage,

          stakedCPU: parseFloat(account.total_resources.cpu_weight.split(' WAX')[0]),
          stakedNET: parseFloat(account.total_resources.net_weight.split(' WAX')[0]),
          stakedRAM: account.total_resources.ram_bytes,

          availableCPU: account.cpu_limit.available,
          availableNET: account.net_limit.available,

          totalCPU: account.cpu_limit.max,
          totalNET: account.net_limit.max,
          totalRAM: account.ram_quota,

          currentTotalCPU:
            account.cpu_limit.available !== 0 ? account.cpu_limit.available : account.cpu_limit.max,
          currentTotalNET:
            account.net_limit.available !== 0 ? account.net_limit.available : account.net_limit.max,

          percCPU: (account.cpu_limit.used / account.cpu_limit.max) * 100,
          percNET: (account.net_limit.used / account.net_limit.max) * 100,
          percRAM: (account.ram_usage / account.ram_quota) * 100,
        }

        return resources ?? null
      } catch (error) {
        return null
      }
    },

    ///////////////////////// WRITE ////////////////////////////////////
    async setTag(tag: string) {
      if (!options || !options?.getWalletId()) return

      const request: WaxRequest = [
        {
          account: Constants.CONTRACT_FEDERATION,
          name: Constants.CONTRACT_FEDERATION_ACTION_SETTAG,
          authorization: [
            {
              actor: options.getWalletId(),
              permission: 'active',
            },
          ],
          data: {
            account: options.getWalletId(),
            tag,
          },
        },
      ]

      await this.executeTransactFinal(request)
    },
    async claimMine() {
      if (!options || !options?.getWalletId()) return null

      const request: WaxRequest = [
        {
          account: Constants.CONTRACT_M_FEDERATION,
          name: Constants.CONTRACT_M_FEDERATION_ACTION_MINE,
          authorization: [
            {
              actor: options.getWalletId(),
              permission: 'active',
            },
          ],
          data: {
            miner: options.getWalletId(),
            nonce: options.getMiningRandomString(),
          },
        },
      ]

      const result = await this.executeTransactFinal(request)

      return result
    },
    async executeOnboarding(onboarding: OnboardingData) {
      if (!options || !options?.getWalletId()) return
      const agreeTermsRequest = {
        account: Constants.CONTRACT_FEDERATION,
        name: Constants.CONTRACT_FEDERATION_ACTION_AGREETERMS,
        authorization: [
          {
            actor: options.getWalletId(),
            permission: 'active',
          },
        ],
        data: {
          account: options.getWalletId(),
          terms_id: 1,
          terms_hash: 'e2e07b7d7ece0d5f95d0144b5886ff74272c9873d7dbbc79bc56f047098e43ad',
        },
      }
      const setAvatarRequest = {
        account: Constants.CONTRACT_FEDERATION,
        name: Constants.CONTRACT_FEDERATION_ACTION_SETAVATAR,
        authorization: [
          {
            actor: options.getWalletId(),
            permission: 'active',
          },
        ],
        data: {
          account: options.getWalletId(),
          avatar_id: onboarding.avatarId,
        },
      }
      const setTagRequest = {
        account: Constants.CONTRACT_FEDERATION,
        name: Constants.CONTRACT_FEDERATION_ACTION_SETTAG,
        authorization: [
          {
            actor: options.getWalletId(),
            permission: 'active',
          },
        ],
        data: {
          account: options.getWalletId(),
          tag: onboarding.tagId,
        },
      }
      const setLandRequest = {
        account: Constants.CONTRACT_M_FEDERATION,
        name: Constants.CONTRACT_FEDERATION_ACTION_SETLAND,
        authorization: [
          {
            actor: options.getWalletId(),
            permission: 'active',
          },
        ],
        data: {
          account: options.getWalletId(),
          land_id: onboarding.landId,
        },
      }
      const registerUserRequest = {
        account: Constants.CONTRACT_USER_POINTS,
        name: Constants.CONTRACT_USER_POINTS_ACTION_REGUSER,
        authorization: [
          {
            actor: options.getWalletId(),
            permission: 'active',
          },
        ],
        data: {
          user: options.getWalletId(),
        },
      }
      const requests: WaxRequest = [agreeTermsRequest]
      if (Number(onboarding.avatarId) === 1 || Number(onboarding.avatarId) === 2) {
        requests.push({
          account: Constants.CONTRACT_EOSIO,
          name: Constants.CONTRACT_EOSIO_BUY_RAM_BYTES,
          authorization: [
            {
              actor: options.getWalletId(),
              permission: 'active',
            },
          ],
          data: {
            payer: options.getWalletId(),
            receiver: 'mint.worlds',
            bytes: 304,
          },
        })
      }
      requests.push(setAvatarRequest)
      requests.push(registerUserRequest)
      requests.push(setLandRequest)
      requests.push(setTagRequest)

      await this.executeTransactFinal(requests)
    },
    async claimNFTPts() {
      if (!options || !options?.getWalletId()) return

      const request: WaxRequest = [
        {
          account: Constants.CONTRACT_M_FEDERATION,
          name: Constants.CONTRACT_M_FEDERATION_ACTION_CLAIMNFTPTS,
          authorization: [
            {
              actor: options.getWalletId(),
              permission: 'active',
            },
          ],
          data: {
            miner: options.getWalletId(),
          },
        },
      ]

      await this.executeTransactFinal(request)
    },
  }
})()
