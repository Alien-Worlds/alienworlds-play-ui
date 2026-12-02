import { WaxJS } from '@waxio/waxjs/dist'
import { AnyAction } from '@wharfkit/session'
import {
  BasicProposal,
  CandidacyProposalType,
  ProposalPairStringString,
} from 'features/syndicates/types/governanceTypes'
import { DaoDetailsResponse } from 'graphql/types'
import { DateTime } from 'luxon'
import { config } from 'shared/util/config'
import { Constants } from 'shared/util/constants'
import { getDacTokenPrecision, PrepareDacTokenAmountWithPrecision } from 'shared/util/helpers'

/**
 * Builders for the syndicates transaction actions. Ported from Overmind's `wax.api` effects; the
 * payloads are asserted field-for-field in `syndicatesActions.test.ts`.
 */

type Authorization = { actor: string; permission: string }[]

const auth = (actor: string): Authorization => [{ actor, permission: 'active' }]

// ---- TLM staking in a planet ----

/** Moves TLM into the planet's DAO token through stake.worlds. */
export const buildStakeTlmActions = (
  walletId: string,
  dacTreasuryAccount: string,
  quantity: string
): AnyAction[] => [
  {
    account: Constants.CONTRACT_ALIEN_WORLDS,
    name: Constants.CONTRACT_TABLE_TRANSFER,
    authorization: auth(walletId),
    data: { from: walletId, to: Constants.CONTRACT_STAKE_WORLDS, quantity, memo: 'staking' },
  },
  {
    account: Constants.CONTRACT_STAKE_WORLDS,
    name: Constants.CONTRACT_TABLE_STAKE,
    authorization: auth(walletId),
    data: { account: walletId, planet_name: dacTreasuryAccount, quantity },
  },
]

/** Sends the DAO token back to stake.worlds, which releases the TLM. */
export const buildUnstakeTlmActions = (walletId: string, quantity: string): AnyAction[] => [
  {
    account: Constants.CONTRACT_TOKEN_WORLDS,
    name: Constants.CONTRACT_TABLE_TRANSFER,
    authorization: auth(walletId),
    data: { from: walletId, to: Constants.CONTRACT_STAKE_WORLDS, quantity, memo: 'Unstaking' },
  },
]

export const buildCancelUnstakeActions = (
  walletId: string,
  unstakeId: number,
  tokenSymbol: string
): AnyAction[] => [
  {
    account: Constants.CONTRACT_TOKEN_WORLDS,
    name: Constants.CONTRACT_MSIG_WORLDS_ACTION_CANCEL,
    authorization: auth(walletId),
    data: { unstake_id: unstakeId, token_symbol: tokenSymbol },
  },
]

// ---- Vote power and votes ----

/** The DAO token quantity, e.g. 12.5 on Kavian → "12.5000 KAV". */
export const toDaoTokenQuantity = (amount: number, dac: DaoDetailsResponse) =>
  `${
    PrepareDacTokenAmountWithPrecision(amount, dac.dac_id, getDacTokenPrecision(dac))?.split(
      ' TLM'
    )?.[0]
  } ${dac.symbol.sym?.split(',')?.[1]}`

/**
 * Sets a longer release time (in days) when it is above 2 and the current one, then stakes the
 * amount when there is one. With neither, the transaction is empty (as before).
 */
export const buildStakeVotePowerActions = (
  walletId: string,
  planet: DaoDetailsResponse,
  amount: number,
  releaseTime: number,
  currentReleaseTime: number
): AnyAction[] => {
  const actions: AnyAction[] = []
  if (releaseTime > 2 && releaseTime > currentReleaseTime) {
    actions.push({
      account: Constants.CONTRACT_TOKEN_WORLDS,
      name: Constants.CONTRACT_TABLE_STAKETIME,
      authorization: auth(walletId),
      data: {
        account: walletId,
        unstake_time: releaseTime * 86400,
        token_symbol: planet.symbol.sym,
      },
    })
  }
  if (amount > 0) {
    actions.push({
      account: Constants.CONTRACT_TOKEN_WORLDS,
      name: Constants.CONTRACT_TABLE_STAKE,
      authorization: auth(walletId),
      data: { account: walletId, quantity: toDaoTokenQuantity(amount, planet) },
    })
  }
  return actions
}

export const buildUnstakeVotePowerActions = (walletId: string, quantity: string): AnyAction[] => [
  {
    account: Constants.CONTRACT_TOKEN_WORLDS,
    name: Constants.CONTRACT_TABLE_UNSTAKE,
    authorization: auth(walletId),
    data: { account: walletId, quantity },
  },
]

/** Replaces the wallet's votes on the DAO. */
export const buildVoteActions = (
  walletId: string,
  dacId: string,
  newVotes: string[]
): AnyAction[] => [
  {
    account: Constants.CONTRACT_DAO_WORLDS,
    name: Constants.CONTRACT_DAO_WORLDS_ACTION_VOTECUST,
    authorization: auth(walletId),
    data: { voter: walletId, newvotes: newVotes, dac_id: dacId },
  },
]

export const buildMemberTermsActions = (walletId: string, dacId: string): AnyAction[] => [
  {
    account: Constants.CONTRACT_TOKEN_WORLDS,
    name: Constants.CONTRACT_TOKEN_WORLDS_ACTION_MEMBERREG,
    authorization: auth(walletId),
    data: { sender: walletId, agreedterms: 'NA', dac_id: dacId },
  },
]

// ---- Candidacy ----

const setProfile = (actor: string, proposal: CandidacyProposalType): AnyAction => ({
  account: Constants.CONTRACT_DAO_WORLDS,
  name: Constants.CONTRACT_DAO_WORLDS_ACTION_STPROFILE,
  authorization: [{ permission: 'active', actor }],
  data: { cand: proposal.wallet, dac_id: proposal.dacName, profile: proposal.candidate },
})

const nominate = (proposal: CandidacyProposalType): AnyAction => ({
  account: Constants.CONTRACT_DAO_WORLDS,
  name: Constants.CONTRACT_DAO_WORLDS_ACTION_NOMINATECANE,
  authorization: [{ permission: 'active', actor: proposal.wallet }],
  data: { requestedpay: '0.0000 TLM', cand: proposal.wallet, dac_id: proposal.dacName },
})

/** Sets the profile and nominates, both signed by the candidate. */
export const buildRegisterCandidateActions = (proposal: CandidacyProposalType): AnyAction[] => [
  setProfile(proposal.wallet, proposal),
  nominate(proposal),
]

export const buildActivateCandidateActions = (proposal: CandidacyProposalType): AnyAction[] => [
  nominate(proposal),
]

export const buildWithdrawCandidateActions = (proposal: CandidacyProposalType): AnyAction[] => [
  {
    account: Constants.CONTRACT_DAO_WORLDS,
    name: Constants.CONTRACT_DAO_WORLDS_ACTION_WITHDRAWCANE,
    authorization: [{ permission: 'active', actor: proposal.wallet }],
    data: { cand: proposal.wallet, dac_id: proposal.dacName },
  },
]

/** Sets the profile, signed by the connected wallet. */
export const buildUpdateCandidateActions = (
  walletId: string,
  proposal: CandidacyProposalType
): AnyAction[] => [setProfile(walletId, proposal)]

// ---- Custodian proposals (msig.worlds) ----

type ProposalAction = { dac_id: string; proposal_name: string }

export const buildCancelProposalActions = ({
  dac_id,
  canceler,
  proposal_name,
}: ProposalAction & { canceler: string }): AnyAction[] => [
  {
    data: { dac_id, canceler, proposal_name },
    account: Constants.CONTRACT_MSIG_WORLDS,
    name: Constants.CONTRACT_MSIG_WORLDS_ACTION_CANCEL,
    authorization: auth(canceler),
  },
]

export const buildApproveProposalActions = ({
  dac_id,
  approver,
  proposal_name,
}: ProposalAction & { approver: string }): AnyAction[] => [
  {
    data: {
      dac_id,
      proposal_name,
      proposal_hash: null,
      level: { actor: approver, permission: 'active' },
    },
    account: Constants.CONTRACT_MSIG_WORLDS,
    name: Constants.CONTRACT_MSIG_WORLDS_ACTION_APPROVE,
    authorization: auth(approver),
  },
]

export const buildExecuteProposalActions = ({
  dac_id,
  executer,
  proposal_name,
}: ProposalAction & { executer: string }): AnyAction[] => [
  {
    data: { dac_id, executer, proposal_name },
    account: Constants.CONTRACT_MSIG_WORLDS,
    name: Constants.CONTRACT_MSIG_WORLDS_ACTION_EXECUTE,
    authorization: auth(executer),
  },
]

/**
 * Serialises a proposal's inner actions. Like Overmind's effects, it uses a WaxJS client on the
 * demo account: it only reads the contracts' ABIs, nothing is signed.
 */
export const serializeActions = async (actions: AnyAction[]) => {
  const waxClient = new WaxJS({
    pubKeys: [config.DemoUserPublicKey],
    rpcEndpoint: config.WaxApiUrl,
    userAccount: config.DemoUserWaxAccount,
  })
  return waxClient.api.serializeActions(actions as any)
}

const expiresIn = (days: number) =>
  DateTime.now().plus({ days }).toBSON().toISOString().replace('Z', '')

type ProposeInput = {
  /** The connected wallet, which proposes. */
  walletId: string
  /** The DAO's owner account, which the inner action runs as. */
  proposer: string
  dacId: string
  proposalName: string
  metadata: ProposalPairStringString[]
  expirationDays: number
  inner: Omit<AnyAction, 'authorization'>
}

/** Wraps one action of the DAO's owner account in an msig.worlds proposal. */
export const buildProposeActions = async ({
  walletId,
  proposer,
  dacId,
  proposalName,
  metadata,
  expirationDays,
  inner,
}: ProposeInput): Promise<AnyAction[]> => {
  const requested = auth(proposer)
  const serialisedActions = await serializeActions([{ authorization: requested, ...inner }])
  const data: BasicProposal = {
    proposer: walletId,
    proposal_name: proposalName,
    requested,
    dac_id: dacId,
    metadata,
    trx: {
      expiration: expiresIn(expirationDays),
      context_free_actions: [],
      delay_sec: '0',
      max_cpu_usage_ms: 0,
      max_net_usage_words: '0',
      ref_block_num: 0,
      ref_block_prefix: 0,
      actions: serialisedActions as any,
      transaction_extensions: [],
    },
  }
  return [
    {
      data,
      authorization: auth(walletId),
      account: Constants.CONTRACT_MSIG_WORLDS,
      name: Constants.CONTRACT_MSIG_WORLDS_ACTION_PROPOSE,
    },
  ]
}

export const titleAndDescription = (title: string, description: string) => [
  { key: 'title', value: title },
  { key: 'description', value: description },
]

/** Inner action: a TLM transfer from the DAO's owner. */
export const transferInner = ({
  from,
  to,
  memo,
  quantity,
}: {
  from: string
  to: string
  memo: string
  quantity: string
}) => ({
  name: Constants.CONTRACT_TABLE_TRANSFER,
  account: Constants.CONTRACT_ALIEN_WORLDS,
  data: { from, to, memo, quantity: `${parseFloat(quantity).toFixed(4)} TLM` },
})

export const claimBudgetInner = (dacId: string) => ({
  account: Constants.CONTRACT_DAO_WORLDS,
  name: Constants.CONTRACT_DAO_WORLDS_ACTIONS_CLAIMBUDGET,
  data: { dac_id: dacId },
})

export const daoConfigsInner = ({
  dac_id,
  auththreshold,
  numelected,
  maxvotes,
}: {
  dac_id: string
  auththreshold: number
  numelected: number
  maxvotes: number
}) => ({
  account: Constants.CONTRACT_DAO_WORLDS,
  name: Constants.CONTRACT_DAO_WORLDS_ACTION_SETDAOGOV,
  data: { dac_id, auththreshold, numelected, maxvotes },
})

/** `electionDuration` in days; the contract takes seconds. */
export const electionPeriodInner = (dacId: string, electionDuration: number) => ({
  account: Constants.CONTRACT_DAO_WORLDS,
  name: Constants.CONTRACT_DAO_WORLDS_ACTION_SETPERIODLEN,
  data: { dac_id: dacId, periodlength: electionDuration * 86400 },
})

export const dtapInner = ({
  planet_name,
  claim_rate_perc_x100,
  destination,
}: {
  planet_name: string
  claim_rate_perc_x100: number
  destination: string
}) => ({
  account: Constants.CONTRACT_M_FEDERATION,
  name: Constants.CONTRACT_FEDERATION_ACTION_PLTDTAPSET,
  data: { planet_name, claim_rate_perc_x100, destination },
})
