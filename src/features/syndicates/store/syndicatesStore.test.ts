import { buildDaoDetails } from 'features/syndicates/testUtils/fixtures'
import { useSessionStore } from 'shared/store/sessionStore'
import { RequestState } from 'store/wax/types'

import { getInitialSyndicatesState, useSyndicatesStore } from './syndicatesStore'

// What each syndicates store action returns, toasts and writes. The transaction payloads are
// asserted in syndicatesTransactions.test.ts.

const mockTransact = jest.fn()
jest.mock('shared/wax/transact', () => ({
  transact: (actions: unknown) => mockTransact(actions),
}))

const mockToastMessage = jest.fn()
const mockToastErrorMessage = jest.fn()
jest.mock('shared/util/toast', () => ({
  toastMessage: (message: string) => mockToastMessage(message),
  toastErrorMessage: (message: string) => mockToastErrorMessage(message),
}))

const mockFetchDaoInfo = jest.fn()
const mockFetchWhitelistStatus = jest.fn()
const mockFetchWhitelistRow = jest.fn()
const mockVerifyWhitelist = jest.fn()
jest.mock('../utils/syndicatesApi', () => ({
  fetchDaoInfo: (...args: unknown[]) => mockFetchDaoInfo(...args),
  fetchWhitelistStatus: (...args: unknown[]) => mockFetchWhitelistStatus(...args),
  fetchWhitelistRow: (...args: unknown[]) => mockFetchWhitelistRow(...args),
  verifyWhitelist: (...args: unknown[]) => mockVerifyWhitelist(...args),
}))

// The msig proposals serialise their inner action with a WaxJS client.
jest.mock('@waxio/waxjs/dist', () => ({
  WaxJS: function WaxJS() {
    return { api: { serializeActions: async (actions: unknown[]) => actions } }
  },
}))

const store = () => useSyndicatesStore.getState()
const kavianDao: any = buildDaoDetails()

beforeEach(() => {
  useSyndicatesStore.setState(getInitialSyndicatesState())
  useSessionStore.setState({ walletId: 'voter.wam' })
  mockTransact.mockResolvedValue({})
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe('initial state', () => {
  it('starts on Naron with the syndicates sidebar open and nothing in progress', () => {
    expect(store()).toMatchObject({
      selectedDacId: 'naron',
      isSyndicatesSidebarOpen: true,
      actionProgressState: null,
      votedCandidatesList: [],
      selectedDacInfo: null,
      userWhitelistStatus: null,
      isSigningDACTerms: false,
      selectedDacCandidateWalletId: null,
    })
  })
})

describe('UI state setters', () => {
  it('selects a DAO, ignoring an empty id', () => {
    store().setSelectedDacId('kavian')
    expect(store().selectedDacId).toBe('kavian')

    store().setSelectedDacId('')
    store().setSelectedDacId(null)
    expect(store().selectedDacId).toBe('kavian')
  })

  it('opens and closes the sidebar, and keeps the candidate from the URL', () => {
    store().setIsSyndicatesSidebarOpen(false)
    expect(store().isSyndicatesSidebarOpen).toBe(false)
    store().setIsSyndicatesSidebarOpen(true)
    expect(store().isSyndicatesSidebarOpen).toBe(true)

    store().setSelectedDacCandidateWalletId('cand.wam')
    expect(store().selectedDacCandidateWalletId).toBe('cand.wam')
    store().setSelectedDacCandidateWalletId(undefined)
    expect(store().selectedDacCandidateWalletId).toBeNull()
  })

  it('keeps the candidacy and custodian proposal payloads for the modals', () => {
    const candidacy: any = { wallet: 'voter.wam', dacName: 'kavian' }
    const proposal: any = { proposalTitle: 'abc', uniqueID: 4 }

    store().setDacCandidacyProposalPayload(candidacy)
    store().setDacCustodianProposalPayload(proposal)
    store().updateCandidancyProposal(candidacy)

    expect(store().dacCandidacyProposalPayload).toEqual(candidacy)
    expect(store().dacCustodianProposalPayload).toEqual(proposal)
    expect(store().generatedCandidancyProposal).toEqual(candidacy)

    store().setDacCandidacyProposalPayload(null)
    expect(store().dacCandidacyProposalPayload).toBeNull()
  })

  it('replaces the voted candidates only when the list changes', () => {
    const voted: any = [{ candidate_name: 'a.wam', isVoteAdded: true }]
    store().updateVotedCandidates(voted)
    const first = store().votedCandidatesList
    expect(first).toEqual(voted)

    store().updateVotedCandidates([{ ...voted[0] }] as any)
    expect(store().votedCandidatesList).toBe(first)

    store().updateVotedCandidates([])
    expect(store().votedCandidatesList).toEqual([])
  })

  it('resets the action progress', () => {
    useSyndicatesStore.setState({ actionProgressState: RequestState.Succeeded })

    store().resetActionProgressState()

    expect(store().actionProgressState).toBeNull()
  })
})

describe('getDAOInfo', () => {
  it("stores the DAO API's election globals, processed", async () => {
    mockFetchDaoInfo.mockResolvedValue({
      dacId: 'kavian',
      symbol: { precision: 4, code: 'KAV' },
      dacTreasury: { balance: '200000.0000 TLM' },
      electionGlobals: {
        periodLength: 604800,
        lastPeriodTime: '2026-11-01T00:00:00',
        budgetPercentage: 150,
        totalVotesOnCandidates: '1234',
        numberActiveCandidates: '12',
        lockupAsset: { quantity: '50000.0000 TLM', contract: 'token.worlds' },
      },
    })

    await store().getDAOInfo('kavian')

    expect(mockFetchDaoInfo).toHaveBeenCalledTimes(1)
    expect(mockFetchDaoInfo).toHaveBeenCalledWith('kavian')
    expect(store().selectedDacInfo).toMatchObject({
      dac_id: 'kavian',
      dac_state: 0,
      lockupAsset: '50000.0000 TLM',
      totalVotesCandidates: '1234',
      totalActiveCandidates: '12',
      totalBudgetPercentage: 150,
      // trunc(150 * 200000 / 100 / 100)
      custodianBudget: 3000,
      symbol: { sym: '4,KAV' },
    })
  })

  it('stores an empty object when the DAO API has nothing', async () => {
    mockFetchDaoInfo.mockResolvedValue(null)

    await store().getDAOInfo('kavian')

    expect(store().selectedDacInfo).toEqual({})
  })
})

describe('TLM staking', () => {
  it('tryStake resolves true and toasts', async () => {
    await expect(store().tryStake(12.5)).resolves.toBe(true)

    expect(mockToastMessage).toHaveBeenCalledWith('TLM staked successfully.')
  })

  it('tryStake shows the transaction error and resolves false', async () => {
    mockTransact.mockRejectedValue(new Error('overdrawn balance'))

    await expect(store().tryStake(1)).resolves.toBe(false)

    expect(mockToastErrorMessage).toHaveBeenCalledWith('overdrawn balance')
    expect(mockToastMessage).not.toHaveBeenCalled()
  })

  it('tryStake toasts a default message for an error without one', async () => {
    mockTransact.mockRejectedValue({ toString: () => '' })

    await store().tryStake(1)

    expect(mockToastErrorMessage).toHaveBeenCalledWith('Staking has failed')
  })

  it('sends nothing without a wallet', async () => {
    useSessionStore.setState({ walletId: null })

    await expect(store().tryStake(1)).resolves.toBe(false)

    expect(mockTransact).not.toHaveBeenCalled()
    expect(mockToastErrorMessage).not.toHaveBeenCalled()
  })

  it('tryUnstake, tryCancelUnstake toast their results, or a default', async () => {
    await expect(store().tryUnstake({ dac: kavianDao, amount: 1 })).resolves.toBe(true)
    expect(mockToastMessage).toHaveBeenLastCalledWith('TLM unstaked successfully.')

    await expect(store().tryCancelUnstake({ id: 7, symbol: '4,KAV' })).resolves.toBe(true)
    expect(mockToastMessage).toHaveBeenLastCalledWith('Unstaking on Release cancelled.')

    mockTransact.mockRejectedValue({ toString: () => '' })
    await expect(store().tryUnstake({ dac: kavianDao, amount: 1 })).resolves.toBe(false)
    expect(mockToastErrorMessage).toHaveBeenLastCalledWith('Unstaking has failed')
    await expect(store().tryCancelUnstake({ id: 7, symbol: '4,KAV' })).resolves.toBe(false)
    expect(mockToastErrorMessage).toHaveBeenLastCalledWith('Staking has failed')
  })
})

describe('vote power', () => {
  const stakeInput = { planet: kavianDao, amount: 100, releaseTime: 10, currentVotingDelay: 2 }

  it('tryStakeVotePower is in progress, then succeeded', async () => {
    const result = store().tryStakeVotePower(stakeInput)
    expect(store().actionProgressState).toBe(RequestState.InProgress)

    await expect(result).resolves.toBe(true)
    expect(store().actionProgressState).toBe(RequestState.Succeeded)
    expect(mockToastMessage).toHaveBeenCalledWith('Staking Vote Power successfully.')
  })

  it('tryStakeVotePower marks a failure as failed', async () => {
    mockTransact.mockRejectedValue(new Error('expired'))

    await expect(store().tryStakeVotePower(stakeInput)).resolves.toBe(false)

    expect(mockToastErrorMessage).toHaveBeenCalledWith('expired')
    expect(store().actionProgressState).toBe(RequestState.Failed)
  })

  it('tryStakeVotePower toasts a default message for an error without one', async () => {
    mockTransact.mockRejectedValue({ toString: () => '' })

    await store().tryStakeVotePower(stakeInput)

    expect(mockToastErrorMessage).toHaveBeenCalledWith('Staking Vote Power Failed.')
  })

  it('tryStakeVotePower leaves the progress alone without a wallet', async () => {
    useSessionStore.setState({ walletId: null })

    await expect(store().tryStakeVotePower(stakeInput)).resolves.toBe(false)

    expect(store().actionProgressState).toBeNull()
  })

  it('tryUnstakeVotePower reports success and clears the progress', async () => {
    const result = store().tryUnstakeVotePower('5.0000 KAV')
    expect(store().actionProgressState).toBe(RequestState.InProgress)

    await expect(result).resolves.toBe(true)
    expect(mockToastMessage).toHaveBeenCalledWith('Unstaking Vote Power successfully.')
    // Not Succeeded: the unstaking modal has closed, and SignVoteModal closes on it.
    expect(store().actionProgressState).toBeNull()
  })

  it('tryUnstakeVotePower marks a failure as failed and toasts the error', async () => {
    mockTransact.mockRejectedValue(new Error('locked'))

    await expect(store().tryUnstakeVotePower('5.0000 KAV')).resolves.toBe(false)

    expect(mockToastErrorMessage).toHaveBeenCalledWith('locked')
    expect(mockToastMessage).not.toHaveBeenCalled()
    expect(store().actionProgressState).toBe(RequestState.Failed)
  })

  it('tryVotingCandidates is in progress, then succeeded', async () => {
    const result = store().tryVotingCandidates({ dacId: 'kavian', newVotes: ['a.wam'] })
    expect(store().actionProgressState).toBe(RequestState.InProgress)

    await expect(result).resolves.toBe(true)
    expect(store().actionProgressState).toBe(RequestState.Succeeded)
    expect(mockToastMessage).toHaveBeenCalledWith('Candidates voted successfully.')
  })

  it('tryVotingCandidates marks a failure as failed', async () => {
    mockTransact.mockRejectedValue(new Error('max votes'))

    await expect(
      store().tryVotingCandidates({ dacId: 'kavian', newVotes: ['a.wam'] })
    ).resolves.toBe(false)

    expect(mockToastErrorMessage).toHaveBeenCalledWith('max votes')
    expect(store().actionProgressState).toBe(RequestState.Failed)
  })
})

describe('verification for union candidacy', () => {
  const statusFor = (dacId: string, status: string) => ({ unions: { [dacId]: { status } } })

  it('checkWhitelist accepts a custodian verification for that union', async () => {
    mockFetchWhitelistStatus.mockResolvedValue(statusFor('kavianunn', 'custodian'))

    await expect(store().checkWhitelist('KavianUnn')).resolves.toBe(true)

    expect(store().userWhitelistStatus).toBe('custodian')
    expect(mockFetchWhitelistRow).not.toHaveBeenCalled()
  })

  it('checkWhitelist rejects an arbiter without checking the chain', async () => {
    mockFetchWhitelistStatus.mockResolvedValue(statusFor('kavianunn', 'arbiter'))

    await expect(store().checkWhitelist('kavianunn')).resolves.toBe(false)

    expect(store().userWhitelistStatus).toBe('arbiter')
    expect(mockFetchWhitelistRow).not.toHaveBeenCalled()
  })

  it('checkWhitelist falls back to the on-chain whitelist without a status for the union', async () => {
    mockFetchWhitelistStatus.mockResolvedValue(statusFor('magorunn', 'custodian'))
    mockFetchWhitelistRow.mockResolvedValue({ account: 'voter.wam' })

    await expect(store().checkWhitelist('kavianunn')).resolves.toBe(true)

    expect(mockFetchWhitelistRow).toHaveBeenCalledWith('kavianunn')
    expect(store().userWhitelistStatus).toBeNull()
  })

  it('checkWhitelist falls back to the chain when the status API fails', async () => {
    mockFetchWhitelistStatus.mockRejectedValue(new Error('503'))
    mockFetchWhitelistRow.mockResolvedValue(null)

    await expect(store().checkWhitelist('kavianunn')).resolves.toBe(false)

    expect(mockToastErrorMessage).not.toHaveBeenCalled()
  })

  it('checkWhitelist toasts and resolves null when the chain read fails', async () => {
    mockFetchWhitelistStatus.mockResolvedValue(null)
    mockFetchWhitelistRow.mockRejectedValue(new Error('rpc down'))

    await expect(store().checkWhitelist('kavianunn')).resolves.toBeNull()

    expect(mockToastErrorMessage).toHaveBeenCalledWith('rpc down')
  })

  it('switchWhitelistToCustodian only switches an arbiter', async () => {
    await expect(store().switchWhitelistToCustodian('kavianunn')).resolves.toBe(false)

    expect(mockVerifyWhitelist).not.toHaveBeenCalled()
  })

  it('switchWhitelistToCustodian switches an arbiter to custodian on that union', async () => {
    useSyndicatesStore.setState({ userWhitelistStatus: 'arbiter' })
    mockVerifyWhitelist.mockResolvedValue({ ok: true })

    await expect(store().switchWhitelistToCustodian('KavianUnn')).resolves.toBe(true)

    expect(mockVerifyWhitelist).toHaveBeenCalledWith('CUSTODIAN', 'kavianunn')
    expect(store().userWhitelistStatus).toBe('custodian')
  })

  it('switchWhitelistToCustodian resolves false on an empty or failed response', async () => {
    useSyndicatesStore.setState({ userWhitelistStatus: 'arbiter' })
    mockVerifyWhitelist.mockResolvedValueOnce(null)
    await expect(store().switchWhitelistToCustodian('kavianunn')).resolves.toBe(false)
    expect(store().userWhitelistStatus).toBe('arbiter')

    mockVerifyWhitelist.mockRejectedValueOnce(new Error('500'))
    await expect(store().switchWhitelistToCustodian('kavianunn')).resolves.toBe(false)
    expect(mockToastErrorMessage).not.toHaveBeenCalled()
  })
})

describe('signPlanetMemberTerms', () => {
  it('flags the signing while it runs, and toasts the result', async () => {
    const result = store().signPlanetMemberTerms('kavian')
    expect(store().isSigningDACTerms).toBe(true)

    await expect(result).resolves.toBe(true)
    expect(store().isSigningDACTerms).toBe(false)
    expect(mockToastMessage).toHaveBeenCalledWith('Planet Member Terms signed successfully.')
  })

  it('clears the flag and toasts the error when it fails', async () => {
    mockTransact.mockRejectedValue({ toString: () => '' })

    await expect(store().signPlanetMemberTerms('kavian')).resolves.toBe(false)

    expect(store().isSigningDACTerms).toBe(false)
    expect(mockToastErrorMessage).toHaveBeenCalledWith('Signing failed')
  })
})

describe('candidacy', () => {
  const proposal: any = {
    candidate: '{"givenName":"Voter"}',
    hash: 'NA',
    wallet: 'voter.wam',
    reqpay: '0.0000 TLM',
    dacName: 'kavian',
    isCandidateActive: false,
  }

  it.each([
    [
      'registerNewCandidate',
      'New Candidate registered successfully. Redirecting shortly, please wait...',
      'Register new Candidate has failed',
    ],
    ['activateNewCandidate', 'Candidate activated successfully.', 'Activate Candidate has failed'],
    [
      'withdrawCandidate',
      'Candidate withdrawn successfully. Redirecting shortly, please wait...',
      'Withdraw Candidate has failed',
    ],
  ])(
    '%s toasts its result and clears the candidacy payload, even when it fails',
    async (action, success, failure) => {
      useSyndicatesStore.setState({ dacCandidacyProposalPayload: proposal })
      await expect(store()[action](proposal)).resolves.toBe(true)
      expect(mockToastMessage).toHaveBeenCalledWith(success)
      expect(store().dacCandidacyProposalPayload).toBeNull()

      useSyndicatesStore.setState({ dacCandidacyProposalPayload: proposal })
      mockTransact.mockRejectedValue({ toString: () => '' })
      await expect(store()[action](proposal)).resolves.toBe(false)
      expect(mockToastErrorMessage).toHaveBeenCalledWith(failure)
      expect(store().dacCandidacyProposalPayload).toBeNull()
    }
  )

  it('updateCandidate toasts its result, or an error', async () => {
    await expect(store().updateCandidate(proposal)).resolves.toBe(true)
    expect(mockToastMessage).toHaveBeenCalledWith(
      'Executing transaction on the chain. This process may take a few seconds to complete..'
    )

    mockTransact.mockRejectedValue(new Error('no stake'))
    await expect(store().updateCandidate(proposal)).resolves.toBe(false)
    expect(mockToastErrorMessage).toHaveBeenCalledWith('no stake')
  })
})

describe('custodian proposals', () => {
  const base = {
    dac_id: 'kavian',
    proposer: 'kavian.dac',
    proposal_name: 'abcdefghijkl',
    proposalName: 'abcdefghijkl',
    proposalTitle: 'A title',
    proposalDescription: 'A description',
    expirationDays: 7,
    metadata: [],
    proposal_to: 'worker.wam',
    proposal_memo: 'memo',
    proposal_quantity: '1',
    canceler: 'voter.wam',
    approver: 'voter.wam',
    executer: 'voter.wam',
    auththreshold: 3,
    numelected: 5,
    maxvotes: 2,
    electionDuration: 30,
    planet_name: 'kavian.world',
    claim_rate_perc_x100: 500,
    destination: 'dest.wam',
  } as any

  it.each([
    [
      'tryCreateNewProposal',
      'New Proposal created successfully.',
      'Create new Proposal has failed',
    ],
    ['tryChangeDaoConfigs', 'Dao Configs Changed Successfully.', 'Change configs has failed'],
    [
      'tryChangeElectionDuration',
      'Election Config Changed Successfully.',
      'Change configs has failed',
    ],
    ['trySetDtapConfigs', 'DTAP Proposal Created Successfully.', 'Proposal creation has failed'],
    ['tryClaimBudget', 'Budget claimed successfully.', 'Create new Proposal has failed'],
    ['tryCancelProposal', 'Proposal cancelled successfully.', 'Cancel Proposal has failed'],
    ['tryApproveProposal', 'Proposal approved successfully.', 'Approve Proposal has failed'],
    ['tryExecuteProposal', 'Proposal executed successfully.', 'Execute Proposal has failed'],
  ])('%s toasts its result, or an error', async (action, success, failure) => {
    await expect(store()[action](base)).resolves.toBe(true)
    expect(mockToastMessage).toHaveBeenCalledWith(success)

    mockTransact.mockRejectedValue(new Error('unauthorized'))
    await expect(store()[action](base)).resolves.toBe(false)
    expect(mockToastErrorMessage).toHaveBeenLastCalledWith('unauthorized')

    mockTransact.mockRejectedValue({ toString: () => '' })
    await store()[action](base)
    expect(mockToastErrorMessage).toHaveBeenLastCalledWith(failure)
  })
})
