import { toLower } from 'lodash'
import { useSessionStore } from 'shared/store/sessionStore'
import { config } from 'shared/util/config'
import { Constants } from 'shared/util/constants'
import { getTableRows } from 'shared/wax/tables'
import { DacInfo, WhitelistPurpose, WhitelistStatusResponse } from 'store/wax/types'

/**
 * The syndicates reads that aren't GraphQL: the DAO API's election globals and the union
 * verification (whitelist). Ported from Overmind's `wax.api` effects, which also read nothing
 * without a wallet.
 */

const walletId = () => useSessionStore.getState().walletId

/** The DAO API's entry for `dacId`, or null (no wallet, no result or a failed request). */
export const fetchDaoInfo = async (dacId: string): Promise<DacInfo | null> => {
  if (!walletId() || !dacId) return null

  try {
    const response = await fetch(`${config.DaoApiUrl}/dacs?dacId=${toLower(dacId)}`)
    const json = await response.json()
    return json?.results?.[0] ?? null
  } catch (error) {
    console.error(error)
    return null
  }
}

/** The connected wallet's verification status per union. Throws on an error response. */
export const fetchWhitelistStatus = async (): Promise<WhitelistStatusResponse | null> => {
  const account = walletId()
  if (!account || !config.WhitelistApiUrl) return null

  const response = await fetch(`${config.WhitelistApiUrl}/whitelist-status/${account}`, {
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`Whitelist status request failed: ${response.status}`)

  return response.json()
}

/** Asks for a verification for `union` (a union dacId or 'all'). Throws on an error response. */
export const verifyWhitelist = async (purpose: WhitelistPurpose, union: string) => {
  const account = walletId()
  if (!account || !config.WhitelistApiUrl) return null

  const response = await fetch(`${config.WhitelistApiUrl}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ account, purpose, union }),
  })
  if (!response.ok) throw new Error(`Whitelist verify request failed: ${response.status}`)

  return response.json()
}

/** The connected wallet's row in the DAO's on-chain whitelist, or null. */
export const fetchWhitelistRow = async (dacId: string) => {
  const account = walletId()
  if (!account || dacId === null) return null

  const rows = await getTableRows<unknown>({
    table: Constants.CONTRACT_TABLE_WHITELIST,
    code: Constants.CONTRACT_DAO_WORLDS,
    scope: dacId,
    lower_bound: account,
    upper_bound: account,
  })
  return rows?.[0] ?? null
}
