import React from 'react'

import { renderHook } from '@testing-library/react'
import {
  getInitialSyndicatesState,
  useSyndicatesStore,
} from 'features/syndicates/store/syndicatesStore'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { useModalStore } from 'shared/store/modalStore'
import { collectEvent } from 'shared/util/analytics'
import { PagePath } from 'store/main/types'

import { useGovernancePageVisit } from './useGovernancePageVisit'

// What visiting a syndicates page does. It replaces Overmind's main.showGovernance* actions, whose
// behaviour was pinned by tests before the move.

jest.mock('shared/util/analytics', () => ({ collectEvent: jest.fn() }))
jest.mock('shared/util/config', () => ({
  config: {
    ...jest.requireActual('shared/util/config').config,
    ActiveDacIds: 'eyeke,kavian,magor,naron,nerix,veles,eyekeunn,kavianunn',
  },
}))

const mockCollectEvent = collectEvent as jest.Mock

const visit = (location: string, planet: string) => ({
  name: 'page_visit',
  fields: { location, planet },
})

const render = (initial: { location: PagePath; planetId?: string; candidateWalletId?: string }) => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MemoryRouter initialEntries={['/syndicates/kavian']}>{children}</MemoryRouter>
  )
  return renderHook(
    (props: typeof initial) => {
      useGovernancePageVisit(props.location, props.planetId, {
        candidateWalletId: props.candidateWalletId,
      })
      return useLocation().pathname
    },
    { wrapper, initialProps: initial }
  )
}

beforeEach(() => {
  useSyndicatesStore.setState(getInitialSyndicatesState())
  useModalStore.setState({ isMainDrawerOpen: true })
})

describe('useGovernancePageVisit', () => {
  it('on planet select, closes the main drawer and reports the selected planet', () => {
    useSyndicatesStore.setState({ selectedDacId: 'kavian' })

    render({ location: PagePath.GovernanceSelect })

    expect(useModalStore.getState().isMainDrawerOpen).toBe(false)
    expect(mockCollectEvent).toHaveBeenCalledWith(visit('/syndicates', 'kavian'))
  })

  it.each([
    [PagePath.GovernanceDetails, '/syndicates/:planetId'],
    [PagePath.GovernanceBecomeCandidate, '/syndicates/:planetId/register'],
    [PagePath.GovernanceManageCandidacy, '/syndicates/:planetId/manage'],
    [PagePath.GovernanceMemberTerms, '/syndicates/:planetId/memberterms'],
    [PagePath.GovernanceCustodianDashboard, '/syndicates/:planetId/dashboard'],
  ])('on %s, selects the planet in the URL and reports %s', (location, reported) => {
    render({ location, planetId: 'magor' })

    expect(useSyndicatesStore.getState().selectedDacId).toBe('magor')
    expect(useModalStore.getState().isMainDrawerOpen).toBe(false)
    expect(mockCollectEvent).toHaveBeenCalledWith(visit(reported, 'magor'))
  })

  it('accepts union ids', () => {
    render({ location: PagePath.GovernanceDetails, planetId: 'kavianunn' })

    expect(useSyndicatesStore.getState().selectedDacId).toBe('kavianunn')
  })

  it('sends an unknown planet back to planet select, without reporting a visit', () => {
    const { result } = render({ location: PagePath.GovernanceDetails, planetId: 'pluto' })

    expect(result.current).toBe('/syndicates')
    expect(useSyndicatesStore.getState().selectedDacId).toBe('naron')
    expect(useModalStore.getState().isMainDrawerOpen).toBe(false)
    expect(mockCollectEvent).not.toHaveBeenCalled()
  })

  it('selects the candidate in the URL on the candidates page', () => {
    render({
      location: PagePath.GovernanceSignCandidateVote,
      planetId: 'kavian',
      candidateWalletId: 'cand.wam',
    })

    expect(useSyndicatesStore.getState().selectedDacCandidateWalletId).toBe('cand.wam')
    expect(mockCollectEvent).toHaveBeenCalledWith(
      visit('/syndicates/:planetId/signcandidatevote', 'kavian')
    )
  })

  it('clears the candidate on the list URL, and keeps it for an unknown planet', () => {
    useSyndicatesStore.setState({ selectedDacCandidateWalletId: 'old.wam' })
    render({ location: PagePath.GovernanceSignCandidateVote, planetId: 'kavian' })
    expect(useSyndicatesStore.getState().selectedDacCandidateWalletId).toBeNull()

    useSyndicatesStore.setState({ selectedDacCandidateWalletId: 'old.wam' })
    render({
      location: PagePath.GovernanceSignCandidateVote,
      planetId: 'pluto',
      candidateWalletId: 'cand.wam',
    })
    expect(useSyndicatesStore.getState().selectedDacCandidateWalletId).toBe('old.wam')
  })

  it('reports again when the planet or the page changes, not on every render', () => {
    const { rerender } = render({ location: PagePath.GovernanceDetails, planetId: 'kavian' })
    expect(mockCollectEvent).toHaveBeenCalledTimes(1)

    rerender({ location: PagePath.GovernanceDetails, planetId: 'kavian' })
    expect(mockCollectEvent).toHaveBeenCalledTimes(1)

    rerender({ location: PagePath.GovernanceDetails, planetId: 'magor' })
    expect(mockCollectEvent).toHaveBeenCalledTimes(2)
    expect(mockCollectEvent).toHaveBeenLastCalledWith(visit('/syndicates/:planetId', 'magor'))

    rerender({ location: PagePath.GovernanceMemberTerms, planetId: 'magor' })
    expect(mockCollectEvent).toHaveBeenCalledTimes(3)
  })
})
