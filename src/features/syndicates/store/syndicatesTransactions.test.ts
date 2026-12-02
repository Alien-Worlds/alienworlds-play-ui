import { buildDaoDetails } from 'features/syndicates/testUtils/fixtures'
import { useSessionStore } from 'shared/store/sessionStore'

import { getInitialSyndicatesState, useSyndicatesStore } from './syndicatesStore'

// The exact actions each syndicates transaction sends to the chain. They were asserted against
// Overmind's wax effects before the move (through a stub Wharf session), so the move sends the
// same payloads.

const mockTransact = jest.fn()
jest.mock('shared/wax/transact', () => ({
  transact: (actions: unknown) => mockTransact(actions),
}))
jest.mock('shared/util/toast', () => ({ toastMessage: jest.fn(), toastErrorMessage: jest.fn() }))

// The msig proposals serialise their inner action with a WaxJS client on the demo account.
const mockWaxJs = jest.fn()
jest.mock('@waxio/waxjs/dist', () => ({
  WaxJS: function WaxJS(options: unknown) {
    mockWaxJs(options)
    return {
      api: {
        serializeActions: async (actions: any[]) =>
          actions.map((action) => ({ ...action, data: `hex(${action.name})` })),
      },
    }
  },
}))

jest.mock('shared/util/config', () => ({
  config: {
    ...jest.requireActual('shared/util/config').config,
    WaxApiUrl: 'https://wax.test',
    DemoUserWaxAccount: 'demo.wam',
    DemoUserPublicKey: 'PUB_DEMO',
  },
}))

const wallet = 'voter.wam'
const active = (actor: string) => [{ actor, permission: 'active' }]
const store = () => useSyndicatesStore.getState()

// 2026-11-20T12:00:00Z: proposal expirations are computed from now.
const NOW = Date.UTC(2026, 10, 20, 12, 0, 0)

beforeEach(() => {
  useSyndicatesStore.setState(getInitialSyndicatesState())
  useSessionStore.setState({ walletId: wallet })
  mockTransact.mockResolvedValue({ transaction_id: 'tx1' })
  jest.spyOn(Date, 'now').mockReturnValue(NOW)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  jest.restoreAllMocks()
})

// The actions sent in the (only) transaction.
const sentActions = () => {
  expect(mockTransact).toHaveBeenCalledTimes(1)
  return mockTransact.mock.calls[0][0]
}

describe('without a wallet', () => {
  it('sends nothing', async () => {
    useSessionStore.setState({ walletId: null })
    const dao: any = buildDaoDetails()
    const proposal: any = { wallet: 'cand.wam', dacName: 'kavian', candidate: '{}' }

    await store().tryStake(1)
    await store().tryUnstake({ dac: dao, amount: 1 })
    await store().tryStakeVotePower({
      planet: dao,
      amount: 1,
      releaseTime: 10,
      currentVotingDelay: 2,
    })
    await store().tryVotingCandidates({ dacId: 'kavian', newVotes: ['a.wam'] })
    await store().tryUnstakeVotePower('1.0000 KAV')
    await store().tryCancelUnstake({ id: 1, symbol: '4,KAV' })
    await store().signPlanetMemberTerms('kavian')
    await store().registerNewCandidate(proposal)
    await store().activateNewCandidate(proposal)
    await store().withdrawCandidate(proposal)
    await store().updateCandidate(proposal)
    await store().tryCreateNewProposal({} as any)
    await store().trySetDtapConfigs({} as any)
    await store().tryChangeDaoConfigs({} as any)
    await store().tryChangeElectionDuration({} as any)
    await store().tryClaimBudget({} as any)
    await store().tryCancelProposal({} as any)
    await store().tryApproveProposal({} as any)
    await store().tryExecuteProposal({} as any)

    expect(mockTransact).not.toHaveBeenCalled()
  })
})

describe('TLM and vote power', () => {
  it('tryStake transfers TLM to stake.worlds and stakes it on the selected planet', async () => {
    useSyndicatesStore.setState({ selectedDacId: 'kavian' })

    await store().tryStake(12.5)

    expect(sentActions()).toEqual([
      {
        account: 'alien.worlds',
        name: 'transfer',
        authorization: active(wallet),
        data: { from: wallet, to: 'stake.worlds', quantity: '12.5000 TLM', memo: 'staking' },
      },
      {
        account: 'stake.worlds',
        name: 'stake',
        authorization: active(wallet),
        data: { account: wallet, planet_name: 'kavian.world', quantity: '12.5000 TLM' },
      },
    ])
  })

  it('tryStake uses the Neri treasury name for nerix', async () => {
    useSyndicatesStore.setState({ selectedDacId: 'nerix' })

    await store().tryStake(1)

    expect(sentActions()[1].data).toMatchObject({ planet_name: 'neri.world' })
  })

  it('tryUnstake transfers the amount of DAO token back to stake.worlds', async () => {
    await store().tryUnstake({ dac: buildDaoDetails() as any, amount: 12.5 })

    expect(sentActions()).toEqual([
      {
        account: 'token.worlds',
        name: 'transfer',
        authorization: active(wallet),
        data: { from: wallet, to: 'stake.worlds', quantity: '12.5000 KAV', memo: 'Unstaking' },
      },
    ])
  })

  it("tryUnstake uses the token's precision", async () => {
    await store().tryUnstake({
      dac: buildDaoDetails({ symbol: { sym: '2,KAV' } }) as any,
      amount: 3,
    })

    expect(sentActions()[0].data.quantity).toBe('3.00 KAV')
  })

  const kavian: any = buildDaoDetails()
  const stakeTime = (days: number) => ({
    account: 'token.worlds',
    name: 'staketime',
    authorization: active(wallet),
    data: { account: wallet, unstake_time: days * 86400, token_symbol: '4,KAV' },
  })
  const stake = (quantity: string) => ({
    account: 'token.worlds',
    name: 'stake',
    authorization: active(wallet),
    data: { account: wallet, quantity },
  })
  const stakeVotePower = (amount: number, releaseTime: number, currentVotingDelay: number) =>
    store().tryStakeVotePower({ planet: kavian, amount, releaseTime, currentVotingDelay })

  it('tryStakeVotePower sets a longer release time, then stakes', async () => {
    await stakeVotePower(100, 10, 2)

    expect(sentActions()).toEqual([stakeTime(10), stake('100.0000 KAV')])
  })

  it('tryStakeVotePower only stakes when the release time is 2 days or not longer than now', async () => {
    await stakeVotePower(3.5, 2, 0)
    await stakeVotePower(3.5, 10, 10)

    expect(mockTransact.mock.calls.map((call) => call[0])).toEqual([
      [stake('3.5000 KAV')],
      [stake('3.5000 KAV')],
    ])
  })

  it('tryStakeVotePower only sets the release time when there is no amount', async () => {
    await stakeVotePower(0, 30, 2)

    expect(sentActions()).toEqual([stakeTime(30)])
  })

  it('tryStakeVotePower sends an empty transaction when there is nothing to change', async () => {
    await stakeVotePower(0, 2, 2)

    expect(sentActions()).toEqual([])
  })

  it('tryUnstakeVotePower unstakes the quantity', async () => {
    await store().tryUnstakeVotePower('5.0000 KAV')

    expect(sentActions()).toEqual([
      {
        account: 'token.worlds',
        name: 'unstake',
        authorization: active(wallet),
        data: { account: wallet, quantity: '5.0000 KAV' },
      },
    ])
  })

  it('tryCancelUnstake cancels the unstake by id', async () => {
    await store().tryCancelUnstake({ id: 7, symbol: '4,KAV' })

    expect(sentActions()).toEqual([
      {
        account: 'token.worlds',
        name: 'cancel',
        authorization: active(wallet),
        data: { unstake_id: 7, token_symbol: '4,KAV' },
      },
    ])
  })

  it('tryVotingCandidates replaces the votes on the DAO', async () => {
    await store().tryVotingCandidates({ dacId: 'kavian', newVotes: ['a.wam', 'b.wam'] })

    expect(sentActions()).toEqual([
      {
        account: 'dao.worlds',
        name: 'votecust',
        authorization: active(wallet),
        data: { voter: wallet, newvotes: ['a.wam', 'b.wam'], dac_id: 'kavian' },
      },
    ])
  })

  it('signPlanetMemberTerms registers as a member', async () => {
    await store().signPlanetMemberTerms('kavian')

    expect(sentActions()).toEqual([
      {
        account: 'token.worlds',
        name: 'memberreg',
        authorization: active(wallet),
        data: { sender: wallet, agreedterms: 'NA', dac_id: 'kavian' },
      },
    ])
  })
})

describe('candidacy', () => {
  const proposal: any = {
    candidate: '{"image":"img","givenName":"Voter","description":"Hi"}',
    hash: 'NA',
    wallet: 'cand.wam',
    reqpay: '0.0000 TLM',
    dacName: 'kavian',
    isCandidateActive: false,
  }
  const setProfile = (actor: string) => ({
    account: 'dao.worlds',
    name: 'stprofile',
    authorization: [{ permission: 'active', actor }],
    data: { cand: 'cand.wam', dac_id: 'kavian', profile: proposal.candidate },
  })
  const nominate = {
    account: 'dao.worlds',
    name: 'nominatecane',
    authorization: [{ permission: 'active', actor: 'cand.wam' }],
    data: { requestedpay: '0.0000 TLM', cand: 'cand.wam', dac_id: 'kavian' },
  }

  it('registerNewCandidate sets the profile and nominates, signed by the candidate', async () => {
    await store().registerNewCandidate(proposal)

    expect(sentActions()).toEqual([setProfile('cand.wam'), nominate])
  })

  it('activateNewCandidate only nominates', async () => {
    await store().activateNewCandidate(proposal)

    expect(sentActions()).toEqual([nominate])
  })

  it('withdrawCandidate withdraws the nomination', async () => {
    await store().withdrawCandidate(proposal)

    expect(sentActions()).toEqual([
      {
        account: 'dao.worlds',
        name: 'withdrawcane',
        authorization: [{ permission: 'active', actor: 'cand.wam' }],
        data: { cand: 'cand.wam', dac_id: 'kavian' },
      },
    ])
  })

  it('updateCandidate sets the profile, signed by the connected wallet', async () => {
    await store().updateCandidate(proposal)

    expect(sentActions()).toEqual([setProfile(wallet)])
  })
})

describe('custodian msig proposals', () => {
  const owner = 'kavian.dac'
  // The proposal wrapper every msig proposal shares; `inner` is the serialised inner action.
  const propose = ({
    proposalName,
    dacId,
    metadata,
    expiration,
    inner,
  }: {
    proposalName: string
    dacId: string
    metadata: unknown
    expiration: string
    inner: Record<string, unknown>
  }) => [
    {
      account: 'msig.worlds',
      name: 'propose',
      authorization: active(wallet),
      data: {
        proposer: wallet,
        proposal_name: proposalName,
        requested: active(owner),
        dac_id: dacId,
        metadata,
        trx: {
          expiration,
          context_free_actions: [],
          delay_sec: '0',
          max_cpu_usage_ms: 0,
          max_net_usage_words: '0',
          ref_block_num: 0,
          ref_block_prefix: 0,
          actions: [{ authorization: active(owner), ...inner, data: `hex(${inner.name})` }],
          transaction_extensions: [],
        },
      },
    },
  ]
  const titled = [
    { key: 'title', value: 'A title' },
    { key: 'description', value: 'A description' },
  ]
  const inSevenDays = '2026-11-27T12:00:00.000'

  it('serialises the inner action with a WaxJS client on the demo account', async () => {
    await store().tryClaimBudget({
      dac_id: 'kavian',
      proposer: owner,
      proposal_name: 'p',
      expirationDays: 7,
      metadata: [],
    })

    expect(mockWaxJs).toHaveBeenCalledWith({
      pubKeys: ['PUB_DEMO'],
      rpcEndpoint: 'https://wax.test',
      userAccount: 'demo.wam',
    })
  })

  it('tryCreateNewProposal proposes a TLM transfer from the DAO owner', async () => {
    await store().tryCreateNewProposal({
      dac_id: 'kavian',
      proposer: owner,
      proposal_to: 'worker.wam',
      proposal_name: 'abcdefghijkl',
      proposal_memo: 'For work',
      expirationDays: 3,
      proposal_quantity: '12.5',
      metadata: titled,
      tx_actions: [],
    })

    expect(sentActions()).toEqual(
      propose({
        proposalName: 'abcdefghijkl',
        dacId: 'kavian',
        metadata: titled,
        expiration: '2026-11-23T12:00:00.000',
        inner: {
          name: 'transfer',
          account: 'alien.worlds',
          data: { from: owner, to: 'worker.wam', memo: 'For work', quantity: '12.5000 TLM' },
        },
      })
    )
  })

  it('tryClaimBudget proposes a budget claim', async () => {
    await store().tryClaimBudget({
      dac_id: 'kavian',
      proposer: owner,
      proposal_name: 'budget',
      expirationDays: 7,
      metadata: [],
    })

    expect(sentActions()).toEqual(
      propose({
        proposalName: 'budget',
        dacId: 'kavian',
        metadata: [],
        expiration: inSevenDays,
        inner: { account: 'dao.worlds', name: 'claimbudget', data: { dac_id: 'kavian' } },
      })
    )
  })

  it('tryChangeDaoConfigs proposes new governance settings, expiring in 7 days', async () => {
    await store().tryChangeDaoConfigs({
      dac_id: 'kavian',
      auththreshold: 3,
      numelected: 5,
      maxvotes: 2,
      proposer: owner,
      proposalName: 'configs',
      proposalTitle: 'A title',
      proposalDescription: 'A description',
    })

    expect(sentActions()).toEqual(
      propose({
        proposalName: 'configs',
        dacId: 'kavian',
        metadata: titled,
        expiration: inSevenDays,
        inner: {
          account: 'dao.worlds',
          name: 'setdaogov',
          data: { dac_id: 'kavian', auththreshold: 3, numelected: 5, maxvotes: 2 },
        },
      })
    )
  })

  it('tryChangeElectionDuration proposes a period length in seconds', async () => {
    await store().tryChangeElectionDuration({
      dac_id: 'kavian',
      electionDuration: 30,
      proposer: owner,
      proposalName: 'period',
      proposalTitle: 'A title',
      proposalDescription: 'A description',
    })

    expect(sentActions()).toEqual(
      propose({
        proposalName: 'period',
        dacId: 'kavian',
        metadata: titled,
        expiration: inSevenDays,
        inner: {
          account: 'dao.worlds',
          name: 'setperiodlen',
          data: { dac_id: 'kavian', periodlength: 30 * 86400 },
        },
      })
    )
  })

  it('trySetDtapConfigs proposes a planet DTAP rate on m.federation', async () => {
    await store().trySetDtapConfigs({
      dac_id: 'kavianunn',
      planet_name: 'kavian.world',
      claim_rate_perc_x100: 500,
      destination: 'dest.wam',
      proposer: owner,
      proposalName: 'dtap',
      proposalTitle: 'A title',
      proposalDescription: 'A description',
    })

    expect(sentActions()).toEqual(
      propose({
        proposalName: 'dtap',
        dacId: 'kavianunn',
        metadata: titled,
        expiration: inSevenDays,
        inner: {
          account: 'm.federation',
          name: 'pltdtapset',
          data: { planet_name: 'kavian.world', claim_rate_perc_x100: 500, destination: 'dest.wam' },
        },
      })
    )
  })

  it('tryCancelProposal cancels, signed by the canceler', async () => {
    await store().tryCancelProposal({ dac_id: 'kavian', canceler: wallet, proposal_name: 'p1' })

    expect(sentActions()).toEqual([
      {
        account: 'msig.worlds',
        name: 'cancel',
        authorization: active(wallet),
        data: { dac_id: 'kavian', canceler: wallet, proposal_name: 'p1' },
      },
    ])
  })

  it('tryApproveProposal approves at the active level with no hash', async () => {
    await store().tryApproveProposal({ dac_id: 'kavian', approver: wallet, proposal_name: 'p1' })

    expect(sentActions()).toEqual([
      {
        account: 'msig.worlds',
        name: 'approve',
        authorization: active(wallet),
        data: {
          dac_id: 'kavian',
          proposal_name: 'p1',
          proposal_hash: null,
          level: { actor: wallet, permission: 'active' },
        },
      },
    ])
  })

  it('tryExecuteProposal executes, signed by the executer', async () => {
    await store().tryExecuteProposal({ dac_id: 'kavian', executer: wallet, proposal_name: 'p1' })

    expect(sentActions()).toEqual([
      {
        account: 'msig.worlds',
        name: 'exec',
        authorization: active(wallet),
        data: { dac_id: 'kavian', executer: wallet, proposal_name: 'p1' },
      },
    ])
  })
})
