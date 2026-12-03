import { useSessionStore } from 'shared/store/sessionStore'

import {
  fetchDaoInfo,
  fetchWhitelistRow,
  fetchWhitelistStatus,
  verifyWhitelist,
} from './syndicatesApi'

// The DAO API and whitelist reads, as Overmind's wax effects made them: nothing without a wallet.

const mockGetTableRows = jest.fn()
jest.mock('shared/wax/tables', () => ({
  getTableRows: (query: unknown) => mockGetTableRows(query),
}))
jest.mock('shared/util/config', () => ({
  config: {
    ...jest.requireActual('shared/util/config').config,
    DaoApiUrl: 'https://dao.test',
    WhitelistApiUrl: 'https://whitelist.test',
  },
}))

const mockFetch = jest.fn()
const respond = (body: unknown, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 503, json: async () => body } as Response)

beforeEach(() => {
  global.fetch = mockFetch
  useSessionStore.setState({ walletId: 'voter.wam' })
})

describe('fetchDaoInfo', () => {
  it('reads the DAO from the DAO API, lower-cased', async () => {
    mockFetch.mockReturnValue(respond({ results: [{ dacId: 'kavian' }] }))

    await expect(fetchDaoInfo('Kavian')).resolves.toEqual({ dacId: 'kavian' })
    expect(mockFetch).toHaveBeenCalledWith('https://dao.test/dacs?dacId=kavian')
  })

  it('returns null for no results or a failed request', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockFetch.mockReturnValueOnce(respond({ results: [] }))
    await expect(fetchDaoInfo('kavian')).resolves.toBeNull()

    mockFetch.mockRejectedValueOnce(new Error('offline'))
    await expect(fetchDaoInfo('kavian')).resolves.toBeNull()
  })

  it('returns null without a DAO or a wallet', async () => {
    await expect(fetchDaoInfo(undefined)).resolves.toBeNull()
    useSessionStore.setState({ walletId: null })
    await expect(fetchDaoInfo('kavian')).resolves.toBeNull()

    expect(mockFetch).not.toHaveBeenCalled()
  })
})

describe('whitelist', () => {
  it('fetchWhitelistStatus reads the status for the connected wallet', async () => {
    const status = { unions: { kavianunn: { status: 'custodian' } } }
    mockFetch.mockReturnValue(respond(status))

    await expect(fetchWhitelistStatus()).resolves.toEqual(status)
    expect(mockFetch).toHaveBeenCalledWith('https://whitelist.test/whitelist-status/voter.wam', {
      headers: { accept: 'application/json' },
    })
  })

  it('fetchWhitelistStatus throws on an error response, and reads nothing without a wallet', async () => {
    mockFetch.mockReturnValue(respond({}, false))
    await expect(fetchWhitelistStatus()).rejects.toThrow('Whitelist status request failed: 503')

    mockFetch.mockClear()
    useSessionStore.setState({ walletId: null })
    await expect(fetchWhitelistStatus()).resolves.toBeNull()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('verifyWhitelist posts the account, purpose and union', async () => {
    mockFetch.mockReturnValue(respond({ ok: true }))

    await expect(verifyWhitelist('CUSTODIAN', 'kavianunn')).resolves.toEqual({ ok: true })
    expect(mockFetch).toHaveBeenCalledWith('https://whitelist.test/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ account: 'voter.wam', purpose: 'CUSTODIAN', union: 'kavianunn' }),
    })

    mockFetch.mockReturnValue(respond({}, false))
    await expect(verifyWhitelist('CUSTODIAN', 'kavianunn')).rejects.toThrow(
      'Whitelist verify request failed: 503'
    )
  })

  it("fetchWhitelistRow reads the wallet's row of the DAO whitelist table", async () => {
    mockGetTableRows.mockResolvedValue([{ account: 'voter.wam' }])

    await expect(fetchWhitelistRow('kavianunn')).resolves.toEqual({ account: 'voter.wam' })
    expect(mockGetTableRows).toHaveBeenCalledWith({
      table: 'whitelist',
      code: 'dao.worlds',
      scope: 'kavianunn',
      lower_bound: 'voter.wam',
      upper_bound: 'voter.wam',
    })

    mockGetTableRows.mockResolvedValue([])
    await expect(fetchWhitelistRow('kavianunn')).resolves.toBeNull()
    await expect(fetchWhitelistRow(null)).resolves.toBeNull()
  })
})
