import { AnyAction } from '@wharfkit/session'
import {
  CandidacyProposalType,
  ClaimBudgetProposal,
  DaoChangeConfigs,
  DaoDTAPPayload,
  DaoElectionPeriodPayload,
  ProposalApprovalPayload,
  ProposalCancel,
  ProposalExecutionPayload,
  ProposalSubmission,
  ProposalType,
} from 'features/syndicates/types/governanceTypes'
import { Candidate, DaoDetailsResponse } from 'graphql/types'
import { get as getPath, toLower } from 'lodash'
import { useSessionStore } from 'shared/store/sessionStore'
import {
  dacIdToDacTreasuryAccountList,
  isObjectEqual,
  PrepareTlmAmountWithPrecision,
  processElectionGlobals,
} from 'shared/util/helpers'
import { toastErrorMessage, toastMessage } from 'shared/util/toast'
import { transact } from 'shared/wax/transact'
import { RequestState, WhitelistStatus } from 'store/wax/types'
import { create } from 'zustand'

import {
  buildActivateCandidateActions,
  buildApproveProposalActions,
  buildCancelProposalActions,
  buildCancelUnstakeActions,
  buildExecuteProposalActions,
  buildMemberTermsActions,
  buildProposeActions,
  buildRegisterCandidateActions,
  buildStakeTlmActions,
  buildStakeVotePowerActions,
  buildUnstakeTlmActions,
  buildUnstakeVotePowerActions,
  buildUpdateCandidateActions,
  buildVoteActions,
  buildWithdrawCandidateActions,
  claimBudgetInner,
  daoConfigsInner,
  dtapInner,
  electionPeriodInner,
  titleAndDescription,
  toDaoTokenQuantity,
  transferInner,
} from '../utils/syndicatesActions'
import {
  fetchDaoInfo,
  fetchWhitelistRow,
  fetchWhitelistStatus,
  verifyWhitelist,
} from '../utils/syndicatesApi'

// Syndicates state and transactions, formerly in Overmind's `wax` namespace. Transactions resolve
// `true` on success; failures are toasted and resolve `false`. Without a wallet nothing is sent.

export type SyndicatesState = {
  /** The DAO the syndicates pages, the sidebar and the main drawer show. */
  selectedDacId: string
  /** The DAO API's election globals for a DAO, processed (custodian budget, lockup…). */
  selectedDacInfo: any
  /** The wallet's verification for the union last checked. */
  userWhitelistStatus: WhitelistStatus | null
  /** Progress of the last vote power or vote transaction; the staking modals close on success. */
  actionProgressState: RequestState | null
  /** Candidates the wallet votes for (signed and newly added), shown in SignVoteModal. */
  votedCandidatesList: Candidate[]
  /** The candidacy LockCandidancyModal registers. */
  dacCandidacyProposalPayload: CandidacyProposalType | null
  /** The candidacy WithDrawCandidancyModal withdraws. */
  generatedCandidancyProposal: CandidacyProposalType | null
  /** The proposal CancelProposalModal cancels. */
  dacCustodianProposalPayload: ProposalType | null
  /** The candidate from the URL on the candidates page. */
  selectedDacCandidateWalletId: string | null
  isSyndicatesSidebarOpen: boolean
  isSigningDACTerms: boolean
}

type SyndicatesActions = {
  setSelectedDacId: (dacId: string) => void
  setSelectedDacCandidateWalletId: (walletId: string | null) => void
  setIsSyndicatesSidebarOpen: (isOpen: boolean) => void
  resetActionProgressState: () => void
  updateVotedCandidates: (candidates: Candidate[]) => void
  setDacCandidacyProposalPayload: (payload: CandidacyProposalType | null) => void
  updateCandidancyProposal: (proposal: CandidacyProposalType) => void
  setDacCustodianProposalPayload: (payload: ProposalType | null) => void

  getDAOInfo: (dacId: string) => Promise<void>
  /** Whether the wallet may stand for the union: a custodian verification, or the chain's list. */
  checkWhitelist: (dacId: string) => Promise<boolean | null>
  /** Switches an arbiter's verification on the union to custodian. */
  switchWhitelistToCustodian: (dacId: string) => Promise<boolean>

  tryStake: (amount: number) => Promise<boolean>
  tryUnstake: (input: { dac: DaoDetailsResponse; amount: number }) => Promise<boolean>
  tryCancelUnstake: (input: { id: number; symbol: string }) => Promise<boolean>
  tryStakeVotePower: (input: {
    planet: DaoDetailsResponse
    amount: number
    releaseTime: number
    currentVotingDelay: number
  }) => Promise<boolean>
  tryUnstakeVotePower: (quantity: string) => Promise<boolean>
  tryVotingCandidates: (input: { dacId: string; newVotes: string[] }) => Promise<boolean>
  signPlanetMemberTerms: (dacId: string) => Promise<boolean>

  registerNewCandidate: (proposal: CandidacyProposalType) => Promise<boolean>
  activateNewCandidate: (proposal: CandidacyProposalType) => Promise<boolean>
  withdrawCandidate: (proposal: CandidacyProposalType) => Promise<boolean>
  updateCandidate: (proposal: CandidacyProposalType) => Promise<boolean>

  tryCreateNewProposal: (proposal: ProposalSubmission) => Promise<boolean>
  tryClaimBudget: (proposal: ClaimBudgetProposal) => Promise<boolean>
  tryChangeDaoConfigs: (configs: DaoChangeConfigs) => Promise<boolean>
  tryChangeElectionDuration: (configs: DaoElectionPeriodPayload) => Promise<boolean>
  trySetDtapConfigs: (configs: DaoDTAPPayload) => Promise<boolean>
  tryCancelProposal: (proposal: ProposalCancel) => Promise<boolean>
  tryApproveProposal: (proposal: ProposalApprovalPayload) => Promise<boolean>
  tryExecuteProposal: (proposal: ProposalExecutionPayload) => Promise<boolean>
}

export type SyndicatesStore = SyndicatesState & SyndicatesActions

export const getInitialSyndicatesState = (): SyndicatesState => ({
  selectedDacId: 'naron',
  selectedDacInfo: null,
  userWhitelistStatus: null,
  actionProgressState: null,
  votedCandidatesList: [],
  dacCandidacyProposalPayload: null,
  generatedCandidancyProposal: null,
  dacCustodianProposalPayload: null,
  selectedDacCandidateWalletId: null,
  isSyndicatesSidebarOpen: true,
  isSigningDACTerms: false,
})

const errorMessage = (error: any, fallback: string) =>
  error?.message || error?.toString() || fallback

/**
 * Signs the actions built for the connected wallet. Resolves `true` on success; a failure is
 * toasted and resolves `false`. Without a wallet nothing is sent.
 */
const runTransaction = async ({
  buildActions,
  successMessage,
  failureMessage,
}: {
  buildActions: (walletId: string) => AnyAction[] | Promise<AnyAction[]>
  successMessage: string
  failureMessage: string
}) => {
  const walletId = useSessionStore.getState().walletId
  if (!walletId) return false

  try {
    await transact(await buildActions(walletId))
    toastMessage(successMessage)
    return true
  } catch (error) {
    toastErrorMessage(errorMessage(error, failureMessage))
    console.error(error)
    return false
  }
}

export const useSyndicatesStore = create<SyndicatesStore>((set, get) => {
  /** A vote power or vote transaction, tracked in `actionProgressState`. */
  const runTrackedTransaction = async (
    transaction: Parameters<typeof runTransaction>[0],
    progressOnSuccess: RequestState | null
  ) => {
    if (!useSessionStore.getState().walletId) return false

    set({ actionProgressState: RequestState.InProgress })
    const succeeded = await runTransaction(transaction)
    set({ actionProgressState: succeeded ? progressOnSuccess : RequestState.Failed })
    return succeeded
  }

  /** An msig.worlds proposal of one action of the DAO's owner account. */
  const propose = (
    input: {
      proposer: string
      dacId: string
      proposalName: string
      metadata: { key: string; value: string }[]
      expirationDays: number
      inner: Omit<AnyAction, 'authorization'>
    },
    successMessage: string,
    failureMessage: string
  ) =>
    runTransaction({
      buildActions: (walletId) => buildProposeActions({ walletId, ...input }),
      successMessage,
      failureMessage,
    })

  return {
    ...getInitialSyndicatesState(),

    setSelectedDacId: (dacId) => {
      if (dacId) set({ selectedDacId: dacId })
    },
    setSelectedDacCandidateWalletId: (walletId) =>
      set({ selectedDacCandidateWalletId: walletId ?? null }),
    setIsSyndicatesSidebarOpen: (isOpen) => set({ isSyndicatesSidebarOpen: isOpen }),
    resetActionProgressState: () => set({ actionProgressState: null }),
    updateVotedCandidates: (candidates) => {
      if (!isObjectEqual(get().votedCandidatesList, candidates)) {
        set({ votedCandidatesList: candidates })
      }
    },
    setDacCandidacyProposalPayload: (payload) => set({ dacCandidacyProposalPayload: payload }),
    updateCandidancyProposal: (proposal) => set({ generatedCandidancyProposal: proposal }),
    setDacCustodianProposalPayload: (payload) => set({ dacCustodianProposalPayload: payload }),

    getDAOInfo: async (dacId) => {
      try {
        set({ selectedDacInfo: processElectionGlobals(await fetchDaoInfo(dacId)) })
      } catch (error) {
        toastErrorMessage(errorMessage(error, 'Load DAO Info failed.'))
        console.error(error)
      }
    },

    checkWhitelist: async (dacId) => {
      try {
        let status: WhitelistStatus | null = null
        try {
          const response = await fetchWhitelistStatus()
          status = getPath(response, ['unions', toLower(dacId), 'status'], null)
        } catch (error) {
          console.error(error)
        }

        // Only a custodian verification qualifies; without a status, fall back to the chain.
        const isWhiteListed = status
          ? status === 'custodian'
          : Boolean(await fetchWhitelistRow(dacId))

        set({ userWhitelistStatus: status })
        return isWhiteListed
      } catch (error) {
        toastErrorMessage(errorMessage(error, 'Whitelist check failed'))
        console.error(error)
        return null
      }
    },

    switchWhitelistToCustodian: async (dacId) => {
      if (get().userWhitelistStatus !== 'arbiter') return false
      try {
        // The API switches the role straight away; a failed request throws.
        const result = await verifyWhitelist('CUSTODIAN', toLower(dacId))
        if (!result) return false
        set({ userWhitelistStatus: 'custodian' })
        return true
      } catch (error) {
        console.error(error)
        return false
      }
    },

    tryStake: (amount) =>
      runTransaction({
        buildActions: (walletId) =>
          buildStakeTlmActions(
            walletId,
            dacIdToDacTreasuryAccountList[get().selectedDacId],
            PrepareTlmAmountWithPrecision(amount)
          ),
        successMessage: 'TLM staked successfully.',
        failureMessage: 'Staking has failed',
      }),

    tryUnstake: ({ dac, amount }) =>
      runTransaction({
        buildActions: (walletId) =>
          buildUnstakeTlmActions(walletId, toDaoTokenQuantity(amount, dac)),
        successMessage: 'TLM unstaked successfully.',
        failureMessage: 'Unstaking has failed',
      }),

    tryCancelUnstake: ({ id, symbol }) =>
      runTransaction({
        buildActions: (walletId) => buildCancelUnstakeActions(walletId, id, symbol),
        successMessage: 'Unstaking on Release cancelled.',
        failureMessage: 'Staking has failed',
      }),

    tryStakeVotePower: ({ planet, amount, releaseTime, currentVotingDelay }) =>
      runTrackedTransaction(
        {
          buildActions: (walletId) =>
            buildStakeVotePowerActions(walletId, planet, amount, releaseTime, currentVotingDelay),
          successMessage: 'Staking Vote Power successfully.',
          failureMessage: 'Staking Vote Power Failed.',
        },
        // The staking modal closes on it, and resets it.
        RequestState.Succeeded
      ),

    // UnstakingVotePower closes as soon as it sends, so nothing is left to reset a success (and
    // SignVoteModal would close on it): clear the progress instead.
    tryUnstakeVotePower: (quantity) =>
      runTrackedTransaction(
        {
          buildActions: (walletId) => buildUnstakeVotePowerActions(walletId, quantity),
          successMessage: 'Unstaking Vote Power successfully.',
          failureMessage: 'Unstaking Vote Power Failed.',
        },
        null
      ),

    tryVotingCandidates: ({ dacId, newVotes }) =>
      runTrackedTransaction(
        {
          buildActions: (walletId) => buildVoteActions(walletId, dacId, newVotes),
          successMessage: 'Candidates voted successfully.',
          failureMessage: 'Voting Candidates Failed.',
        },
        // SignVoteModal closes on it, and resets it.
        RequestState.Succeeded
      ),

    signPlanetMemberTerms: async (dacId) => {
      set({ isSigningDACTerms: true })
      try {
        return await runTransaction({
          buildActions: (walletId) => buildMemberTermsActions(walletId, dacId),
          successMessage: 'Planet Member Terms signed successfully.',
          failureMessage: 'Signing failed',
        })
      } finally {
        set({ isSigningDACTerms: false })
      }
    },

    registerNewCandidate: async (proposal) => {
      const registered = await runTransaction({
        buildActions: () => buildRegisterCandidateActions(proposal),
        successMessage:
          'New Candidate registered successfully. Redirecting shortly, please wait...',
        failureMessage: 'Register new Candidate has failed',
      })
      set({ dacCandidacyProposalPayload: null })
      return registered
    },

    activateNewCandidate: async (proposal) => {
      const activated = await runTransaction({
        buildActions: () => buildActivateCandidateActions(proposal),
        successMessage: 'Candidate activated successfully.',
        failureMessage: 'Activate Candidate has failed',
      })
      set({ dacCandidacyProposalPayload: null })
      return activated
    },

    withdrawCandidate: async (proposal) => {
      const withdrawn = await runTransaction({
        buildActions: () => buildWithdrawCandidateActions(proposal),
        successMessage: 'Candidate withdrawn successfully. Redirecting shortly, please wait...',
        failureMessage: 'Withdraw Candidate has failed',
      })
      set({ dacCandidacyProposalPayload: null })
      return withdrawn
    },

    updateCandidate: (proposal) =>
      runTransaction({
        buildActions: (walletId) => buildUpdateCandidateActions(walletId, proposal),
        successMessage:
          'Executing transaction on the chain. This process may take a few seconds to complete..',
        failureMessage: 'Update Candidate has failed',
      }),

    tryCreateNewProposal: (proposal) =>
      propose(
        {
          proposer: proposal.proposer,
          dacId: proposal.dac_id,
          proposalName: proposal.proposal_name,
          metadata: proposal.metadata,
          expirationDays: proposal.expirationDays,
          inner: transferInner({
            from: proposal.proposer,
            to: proposal.proposal_to,
            memo: proposal.proposal_memo,
            quantity: proposal.proposal_quantity,
          }),
        },
        'New Proposal created successfully.',
        'Create new Proposal has failed'
      ),

    tryClaimBudget: (proposal) =>
      propose(
        {
          proposer: proposal.proposer,
          dacId: proposal.dac_id,
          proposalName: proposal.proposal_name,
          metadata: proposal.metadata,
          expirationDays: proposal.expirationDays,
          inner: claimBudgetInner(proposal.dac_id),
        },
        'Budget claimed successfully.',
        'Create new Proposal has failed'
      ),

    tryChangeDaoConfigs: (configs) =>
      propose(
        {
          proposer: configs.proposer,
          dacId: configs.dac_id,
          proposalName: configs.proposalName,
          metadata: titleAndDescription(configs.proposalTitle, configs.proposalDescription),
          expirationDays: 7,
          inner: daoConfigsInner(configs),
        },
        'Dao Configs Changed Successfully.',
        'Change configs has failed'
      ),

    tryChangeElectionDuration: (configs) =>
      propose(
        {
          proposer: configs.proposer,
          dacId: configs.dac_id,
          proposalName: configs.proposalName,
          metadata: titleAndDescription(configs.proposalTitle, configs.proposalDescription),
          expirationDays: 7,
          inner: electionPeriodInner(configs.dac_id, configs.electionDuration),
        },
        'Election Config Changed Successfully.',
        'Change configs has failed'
      ),

    trySetDtapConfigs: (configs) =>
      propose(
        {
          proposer: configs.proposer,
          dacId: configs.dac_id,
          proposalName: configs.proposalName,
          metadata: titleAndDescription(configs.proposalTitle, configs.proposalDescription),
          expirationDays: 7,
          inner: dtapInner(configs),
        },
        'DTAP Proposal Created Successfully.',
        'Proposal creation has failed'
      ),

    tryCancelProposal: (proposal) =>
      runTransaction({
        buildActions: () => buildCancelProposalActions(proposal),
        successMessage: 'Proposal cancelled successfully.',
        failureMessage: 'Cancel Proposal has failed',
      }),

    tryApproveProposal: (proposal) =>
      runTransaction({
        buildActions: () => buildApproveProposalActions(proposal),
        successMessage: 'Proposal approved successfully.',
        failureMessage: 'Approve Proposal has failed',
      }),

    tryExecuteProposal: (proposal) =>
      runTransaction({
        buildActions: () => buildExecuteProposalActions(proposal),
        successMessage: 'Proposal executed successfully.',
        failureMessage: 'Execute Proposal has failed',
      }),
  }
})
